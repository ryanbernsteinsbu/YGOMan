import { randomBytes } from "node:crypto";
import { and, arrayContains, desc, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { card, duel, user } from "@/db/schema";
import { getGame } from "@/games";
import type { DuelBoard, RuledGame } from "@/games/types";
import { allIds, type Cards, findProblems, MAX_ZONE, switchFormat } from "./deck-rules";
import { cardsForFormat, getDeck, loadDeckCards } from "./decks";
import { cubeParts } from "./draft-rules";
import { type AskAnswer, boardFor, DuelMove, type DuelState, duelView, isOver, keyOf, other, playDuel, RESPOND, type Respond, type Seat, startDuel, type TableView } from "./duel-rules";
import { UserError } from "./errors";
import { friendIds, markOnline } from "./friends";
import type { Step } from "./replay-rules";
import { addSteps, endReplay, startReplay } from "./replays";
import { latestRelease, libraryOf } from "./rule-files";

type Zones = Record<string, number[]>;
export interface Duelist {
  id: string;
  name: string;
  /** Their own copy, so changing the deck later, or siding here, doesn't touch the other. */
  deck: { name: string; format: string; zones: Zones } | null;
  ready: boolean;
  wins: number;
  /** Lost the last game, so they choose who starts the next. */
  lost?: boolean;
  /** In automatic duels: when to ask if they want to respond. */
  respond?: Respond;
  /** Only when testing alone: every game starts with the first cards of the deck in hand. */
  stacked?: boolean;
}
type Row = typeof duel.$inferSelect;
/** What people see never needs the engine's part, which grows with every answer. */
type Shown = Omit<Row, "ruled">;
export interface DuelViewer { id: string; name: string }

export const DuelAction = z.discriminatedUnion("type", [
  z.object({ type: z.literal("join") }),
  /** Leaves the waiting room, or declines an invitation. */
  z.object({ type: z.literal("leave") }),
  z.object({ type: z.literal("invite"), userId: z.string() }),
  z.object({ type: z.literal("deck"), deck: z.number().int().positive() }),
  /** Swaps cards of the side deck for as many of the main and extra deck, so no part of the deck changes size. */
  z.object({ type: z.literal("side"), into: z.array(z.number().int().positive()).min(1).max(100), out: z.array(z.number().int().positive()).min(1).max(100) }),
  z.object({ type: z.literal("ready"), ready: z.boolean() }),
  z.object({ type: z.literal("move"), as: z.union([z.literal(0), z.literal(1)]), move: DuelMove }),
  /** The answer to what an automatic duel asked. */
  z.object({ type: z.literal("answer"), as: z.union([z.literal(0), z.literal(1)]), n: z.number().int(), picks: z.array(z.number().int().min(0)).max(200), name: z.number().int().positive().optional(), quiet: z.literal(true).optional() }),
  /** Also ends not being asked for the rest of a turn. */
  z.object({ type: z.literal("respond"), respond: z.enum(RESPOND) }),
  z.object({ type: z.literal("again") }),
  z.object({ type: z.literal("close") }),
]);
export type DuelAction = z.infer<typeof DuelAction>;

const gone = () => new UserError("That duel doesn't exist any more.");
const seatsOf = (players: Duelist[], id: string) => ([0, 1] as const).filter((seat) => players[seat]?.id === id);
const isSolo = (players: Duelist[]) => players[0].id === players[1]?.id;
const formatsOf = (players: Duelist[]) => players.flatMap((p) => p.deck?.format ?? []);
const boardOf = (row: { game: string; players?: Duelist[] }): DuelBoard => {
  const { duel: board, name } = getGame(row.game);
  if (!board) throw new UserError(`${name} can't be played here yet.`);
  return boardFor(board, formatsOf(row.players ?? []));
};
const partsOf = (game: string, zones: Zones) => cubeParts({ format: "", pointCap: 0, flags: {}, zones }, getGame(game).deck);

const TOLD = 3;
/** A deck to play with. With a format, it gets that format's version of each card and has to follow its banlist and points. */
async function readDeck(db: Db, userId: string, id: number, format: string | null) {
  const deck = await getDeck(db, userId, id);
  if (!deck || deck.kind === "cube") throw new UserError("That deck doesn't exist any more.");
  if (!partsOf(deck.game, deck.doc.zones).main.length) throw new UserError(`${deck.name} has no cards in its main deck.`);
  if (format === null) return { game: deck.game, deck: { name: deck.name, format: deck.doc.format, zones: deck.doc.zones } };
  const settings = getGame(deck.game).deck;
  const chosen = settings.formats.find((f) => f.id === format);
  if (!chosen) throw new UserError("That format doesn't exist.");
  const { swaps, cards } = await cardsForFormat(db, deck.game, allIds(deck.doc), format);
  const doc = switchFormat(deck.doc, settings, format, swaps);
  // Only the banlist and points count here. Decks that are too small or too big can still be tried out.
  const { messages } = findProblems(doc, cards, { ...settings, zones: settings.zones.map((z) => ({ ...z, min: 0, max: MAX_ZONE })) });
  if (messages.length) {
    const more = messages.length - TOLD;
    throw new UserError(`${deck.name} can't be played in ${chosen.name}. ${messages.slice(0, TOLD).join(" ")}${more > 0 ? ` And ${more} more.` : ""}`);
  }
  return { game: deck.game, deck: { name: deck.name, format, zones: doc.zones } };
}

/** What someone without a seat may see. */
const openCards = (state: DuelState) => [...new Set(cardsIn({ table: duelView(state, [], 0) }))];

const refereeOf = async (game: string) => {
  const { referee, name } = getGame(game);
  if (!referee) throw new UserError(`${name} can't be played automatically yet.`);
  return referee();
};
const externalIds = async (db: Db, ids: number[]) => new Map((await db.select({ id: card.id, externalId: card.externalId }).from(card).where(inArray(card.id, [...new Set(ids)]))).map((c) => [c.id, c.externalId]));

/** Refuses decks with cards the rules don't cover, and says which. */
async function checkRules(db: Db, game: string, deck: NonNullable<Duelist["deck"]>) {
  const release = await latestRelease(db, game);
  if (release === null) throw new UserError("The rules for automatic duels haven't been loaded yet. Run the import first.");
  const { main, extra } = partsOf(game, deck.zones);
  const names = await externalIds(db, [...main, ...extra]);
  const unknown = await (await refereeOf(game)).unknown([...names.values()], libraryOf(db, game, release));
  if (!unknown.length) return;
  const cards = await db.select({ name: card.name }).from(card).where(and(eq(card.game, game), inArray(card.externalId, unknown))).orderBy(card.name);
  throw new UserError(`${deck.name} can't be played automatically, because the rules don't have ${cards.slice(0, TOLD).map((c) => c.name).join(", ")}${cards.length > TOLD ? ` and ${cards.length - TOLD} more` : ""} yet. You can still play it by hand from the Duel page.`);
}

/** A new game, and the recording of it. */
const begin = async (tx: Db, row: Pick<Row, "game" | "automatic">, players: Duelist[]) => {
  const parts = players.map((p) => (p.deck ? partsOf(row.game, p.deck.zones) : { main: [], extra: [] }));
  if (row.automatic && !players[1].deck) {
    // Someone testing alone still needs an opponent the rules can work with.
    const { nobody } = await refereeOf(row.game);
    const ids = await libraryOf(tx, row.game, 0).cardIds(nobody);
    parts[1].main = nobody.flatMap((id) => ids.get(id) ?? []);
  }
  const chooser: Seat | null = isSolo(players) ? 0 : players[0].lost ? 0 : players[1].lost ? 1 : null;
  const state = startDuel(boardOf(row), [{ ...parts[0], stacked: players[0].stacked }, parts[1]], chooser, Date.now());
  if (row.automatic) {
    state.ruled = true;
    // The scripts of these cards do what today's text says. Only their player is told that they have them.
    for (const seat of [0, 1] as const) {
      const format = players[seat].deck?.format;
      const cards = format ? await loadDeckCards(tx, [...parts[seat].main, ...parts[seat].extra]) : {};
      const ids = Object.values(cards).filter((c) => c.formats[format!]?.note).map((c) => c.id);
      if (ids.length) state.log.push({ n: ++state.logged, by: seat, text: "plays with today's text of cards that worked differently in this format: %", ids, only: seat });
    }
  }
  return { ruled: null, status: "playing" as const, state, open: openCards(state), replay: await startReplay(tx, row.game, players, state) };
};

/** Opens a table with your deck: to test alone, against a second deck if you like, or to wait for a friend. */
export async function createDuel(db: Db, me: DuelViewer, input: { deck: number; format: string | null; solo: boolean; against: number | null; friend: string | null; automatic?: boolean; stacked?: boolean }) {
  const { format, automatic = false } = input;
  const { game, deck } = await readDeck(db, me.id, input.deck, format);
  if (automatic) await checkRules(db, game, deck);
  const token = randomBytes(12).toString("base64url");
  const player = { id: me.id, name: me.name, deck, ready: false, wins: 0 };
  if (input.solo) {
    const second = input.against === null ? null : await readDeck(db, me.id, input.against, format);
    if (second && second.game !== game) throw new UserError("Both decks have to be for the same game.");
    if (automatic && second) await checkRules(db, game, second.deck);
    const players: Duelist[] = [{ ...player, stacked: input.stacked }, { ...player, name: second ? "Opponent" : "Nobody", deck: second?.deck ?? null }];
    await db.transaction(async (tx) => { await tx.insert(duel).values({ token, hostId: me.id, game, format, automatic, players, ...await begin(tx, { game, automatic }, players) }); });
    return token;
  }
  boardOf({ game });
  if (input.friend) await checkFriend(db, me.id, input.friend);
  await db.insert(duel).values({ token, hostId: me.id, game, format, automatic, players: [player], invited: input.friend ? [input.friend] : [] });
  return token;
}

async function checkFriend(db: Db, userId: string, friend: string) {
  if (!await db.$count(user, and(eq(user.id, friend), inArray(user.id, friendIds(db, userId))))) throw new UserError("You can only invite friends. Send others the link.");
}

/** Who opens a watch link, with or without an account. Even a player only sees there what everyone may see. */
const WATCHER: DuelViewer = { id: "", name: "" };
/** Without a person, the token is the one for watching. */
const at = (token: string, me: DuelViewer | null) => eq(me ? duel.token : duel.watch, token);

const { ruled, ...shown } = getTableColumns(duel);
void ruled;
export async function getDuel(db: Db, token: string, me: DuelViewer | null): Promise<Shown | null> {
  return (await db.select(shown).from(duel).where(at(token, me)))[0] ?? null;
}

/** People without an account may load pictures of the open cards in a duel, but not find out this way what is in a hand. */
export const isCardInDuel = async (db: Db, cardId: number) => await db.$count(duel, arrayContains(duel.open, [cardId])) > 0;

/** Does it and returns the duel as it is then, or null if it was closed. */
export async function actInDuel(db: Db, me: DuelViewer, token: string, action: DuelAction): Promise<Shown | null> {
  let now: Shown | null = null;
  await db.transaction(async (tx) => { await perform(tx, me, token, action, (row) => { now = row; }); });
  return now;
}

async function perform(tx: Db, me: DuelViewer, token: string, action: DuelAction, saved: (row: Shown | null) => void) {
  const [row] = await tx.select().from(duel).where(eq(duel.token, token)).for("update");
  if (!row) throw gone();
  saved(row);
  const save = async (values: Partial<Row>) => {
    const change = { ...values, version: row.version + 1, updatedAt: new Date() };
    await tx.update(duel).set(change).where(eq(duel.token, token));
    saved({ ...row, ...change });
  };
  const seats = seatsOf(row.players, me.id);
  const mine = row.players[seats[0]] as Duelist | undefined;
  const withMine = (change: Partial<Duelist>) => row.players.map((p) => (p.id === me.id ? { ...p, ...change } : p));
  const waitingOnly = () => { if (row.status !== "waiting") throw new UserError("This game has already started."); };
  const playersOnly = () => { if (!mine) throw new UserError("You're only watching this duel."); return mine; };

  switch (action.type) {
    case "join":
      if (mine) return;
      waitingOnly();
      if (row.players.length > 1) throw new UserError("This duel already has two players.");
      await save({ players: [...row.players, { id: me.id, name: me.name, deck: null, ready: false, wins: 0 }], invited: [] });
      return;
    case "leave":
      if (!mine) { await save({ invited: row.invited.filter((id) => id !== me.id) }); return; }
      waitingOnly();
      if (row.hostId === me.id) throw new UserError("You opened this duel. Close it instead.");
      // The score belongs to these two players.
      await save({ players: row.players.filter((p) => p !== mine).map((p) => ({ ...p, ready: false, wins: 0, lost: false })) });
      return;
    case "invite":
      playersOnly(); waitingOnly();
      if (row.hostId !== me.id) throw new UserError("Only the host can do that.");
      await checkFriend(tx, me.id, action.userId);
      if (row.players.length < 2 && !row.invited.includes(action.userId)) await save({ invited: [...row.invited, action.userId] });
      return;
    case "deck": {
      playersOnly(); waitingOnly();
      const { game, deck } = await readDeck(tx, me.id, action.deck, row.format);
      if (game !== row.game) throw new UserError("Both decks have to be for the same game.");
      if (row.automatic) await checkRules(tx, game, deck);
      await save({ players: withMine({ deck, ready: false }) });
      return;
    }
    case "side": {
      const { deck } = playersOnly(); waitingOnly();
      const side = getGame(row.game).deck.zones.find((z) => z.any)?.id ?? "";
      const cards = await loadDeckCards(tx, [...action.into, ...action.out]);
      const homeOf = (id: number) => cards[id]?.zone ?? "";
      const leaving = Map.groupBy(action.out, homeOf);
      const zones = { ...deck?.zones };
      for (const id of action.into) {
        const home = homeOf(id);
        const out = leaving.get(home)?.shift() ?? -1;
        const at = { side: zones[side]?.indexOf(id) ?? -1, home: zones[home]?.indexOf(out) ?? -1 };
        if (at.side < 0 || at.home < 0) throw new UserError("Swap side deck cards for ones that they can take the place of.");
        zones[side] = zones[side].with(at.side, out);
        zones[home] = zones[home].with(at.home, id);
      }
      if (!deck || action.into.length !== action.out.length) throw new UserError("Choose as many side deck cards as cards they take the place of.");
      await save({ players: withMine({ deck: { ...deck, zones }, ready: false }) });
      return;
    }
    case "ready": {
      const { deck } = playersOnly(); waitingOnly();
      if (action.ready && !(deck && partsOf(row.game, deck.zones).main.length)) throw new UserError("Choose a deck first.");
      const players = withMine({ ready: action.ready });
      const start = players.length === 2 && players.every((p) => p.ready);
      await save({ players, ...(start && await begin(tx, row, players)) });
      return;
    }
    case "move": {
      playersOnly();
      if (!seats.includes(action.as)) throw new UserError("That's your opponent's to do.");
      if (row.status === "waiting" || !row.state) throw new UserError("This game hasn't started yet.");
      const { move } = action;
      if (move.do === "token" && !await tx.$count(card, and(eq(card.id, move.id), isToken(row.game)))) throw new UserError("That isn't a token.");
      const state = playDuel(row.state, boardOf(row), action.as, move);
      if (state.ruled && move.do === "first") {
        const release = await latestRelease(tx, row.game);
        if (release === null) throw new UserError("The rules for automatic duels haven't been loaded yet.");
        await goOn(state, { seed: randomBytes(32).toString("hex").match(/.{16}/g)!.join("-"), release, first: state.active, classic: Boolean(boardOf(row).drawsFirst), decks: await decksOf(state), answers: [] }, null);
      } else await finish([row.state, state]);
      return;
    }
    case "answer": {
      playersOnly();
      if (!seats.includes(action.as)) throw new UserError("That's your opponent's to do.");
      const { state, ruled } = row;
      if (!state?.ask || !ruled || state.ask.by !== action.as || state.ask.n !== action.n) throw new UserError("The duel has moved on. Look again.");
      await goOn(action.quiet ? { ...state, quiet: ([0, 1] as const).map((seat) => (seat === action.as ? state.turn : state.quiet?.[seat] ?? 0)) as [number, number] } : state, ruled, action);
      return;
    }
    case "respond":
      playersOnly();
      await save({ players: withMine({ respond: action.respond }), ...(row.state && { state: { ...row.state, quiet: ([0, 1] as const).map((seat) => (seats.includes(seat) ? 0 : row.state!.quiet?.[seat] ?? 0)) as [number, number] } }) });
      return;
    case "again":
      playersOnly();
      if (isSolo(row.players)) { await endReplay(tx, row.replay, row.state); await save(await begin(tx, row, row.players)); return; }
      if (row.status !== "over") throw new UserError("Finish this game first.");
      await save({ status: "waiting", state: null, ruled: null, replay: null });
      return;
    case "close":
      playersOnly();
      await endReplay(tx, row.replay, row.state);
      await tx.delete(duel).where(eq(duel.token, token));
      saved(null);
  }

  /** The decks as they lie, from the bottom up. */
  async function decksOf(state: DuelState): Promise<RuledGame["decks"]> {
    const pile = (seat: Seat, name: "deck" | "extra") => state.zones[keyOf(seat, name)].map((c) => c.id).reverse();
    const names = await externalIds(tx, ([0, 1] as const).flatMap((seat) => [...pile(seat, "deck"), ...pile(seat, "extra")]));
    const deck = (seat: Seat) => ({ main: pile(seat, "deck").map((id) => names.get(id)!), extra: pile(seat, "extra").map((id) => names.get(id)!) });
    return [deck(0), deck(1)];
  }
  /** Lets the referee play until someone has to decide something. */
  async function goOn(state: DuelState, ruled: RuledGame, answer: AskAnswer | null) {
    const respond = row.players.map((p) => (p.deck ? (isSolo(row.players) ? row.players[0] : p).respond ?? "auto" : "nobody"));
    const { states, answers } = await (await refereeOf(row.game)).play(ruled, state, answer, [respond[0], respond[1]], libraryOf(tx, row.game, ruled.release));
    await finish([row.state!, ...states], { ...ruled, answers: [...ruled.answers, ...answers] });
  }
  /** Saves and records the last of these states. The first is the one from before. */
  async function finish(states: DuelState[], ruled?: RuledGame) {
    const [before, state] = [states[0], states.at(-1)!];
    const ended = !isOver(before) && isOver(state);
    if (row.replay && !isOver(before)) await addSteps(tx, row.replay, states);
    if (ended) await endReplay(tx, row.replay, state);
    await save({
      state, open: openCards(state), ...(ruled && { ruled }), ...(ended && { status: "over", replay: state.turn ? row.replay : null, players: row.players.map((p, seat) => ({ ...p, ready: false, wins: p.wins + Number(seat === state.winner), lost: state.winner === other(seat as Seat) })) }),
    });
  }
}

const SEEN_EVERY_MS = 10_000;
/** Longer than SEEN_EVERY_MS and the slowest browser together. */
const AWAY_MS = 25_000;
const onlineIn = (seen: Row["seen"], ids: string[], now: number) => ids.map((id) => now - (seen[id] ?? 0) < AWAY_MS);

/**
 * What a browser asks again and again: anything new? `known` is the key of what it has, and `after` the last line of the log.
 * `me` is null on the link for watching. The table itself is only read from the database if it changed.
 */
export async function pollDuel(db: Db, me: DuelViewer | null, token: string, known: string | null, after: number, now = Date.now()) {
  const changed = sql`${duel.version}::text is distinct from ${known?.split(".")[0] ?? null}`;
  const [found] = await db.select({
    ...shown, ids: sql<string[]>`jsonb_path_query_array(${duel.players}, '$[*].id')`,
    players: sql<Duelist[] | null>`case when ${changed} then ${duel.players} end`, state: sql<DuelState | null>`case when ${changed} then ${duel.state} end`,
  }).from(duel).where(at(token, me));
  if (!found) return "gone";
  const { ids, players, ...row } = found;
  if (me && ids.includes(me.id) && now - (row.seen[me.id] ?? 0) >= SEEN_EVERY_MS) {
    row.seen[me.id] = now;
    await Promise.all([db.update(duel).set({ seen: sql`${duel.seen} || ${JSON.stringify({ [me.id]: now })}::jsonb` }).where(eq(duel.token, token)), markOnline(db, me.id)]);
  }
  const online = onlineIn(row.seen, ids, now);
  if (keyOfRoom(row.version, online) === known) return "same";
  // Without players only who is here changed.
  const whole = players ? { ...row, players } : await getDuel(db, token, me);
  return whole ? roomView(db, whole, me ?? WATCHER, online, after) : "gone";
}

/** The duel for whoever just did something in it. */
export const viewAfter = (db: Db, row: Shown, me: DuelViewer, after: number, now = Date.now()) =>
  roomView(db, row, me, onlineIn({ ...row.seen, [me.id]: now }, row.players.map((p) => p.id), now), after);

const keyOfRoom = (version: number, online: boolean[]) => `${version}.${online.map(Number).join("")}`;

/** What one person may know about a duel. Decks, hands and face-down cards of others never leave the server. */
async function roomView(db: Db, row: Shown, me: DuelViewer, online: boolean[], after: number) {
  const seats = seatsOf(row.players, me.id);
  const mine = row.players[seats[0]] as Duelist | undefined;
  const invited = row.hostId === me.id && row.invited.length ? await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, row.invited)) : [];
  return {
    key: keyOfRoom(row.version, online), version: row.version, status: row.status, seats, invited,
    automatic: row.automatic, respond: mine?.respond ?? "auto" as Respond,
    isHost: row.hostId === me.id, solo: isSolo(row.players), format: row.format, formats: formatsOf(row.players),
    players: row.players.map((p, seat) => ({ name: p.name, wins: p.wins, ready: p.ready, hasDeck: p.deck !== null, online: online[seat] ?? false })),
    deck: row.status === "waiting" ? mine?.deck ?? null : null,
    /** For its players to pass on. */
    watch: mine ? row.watch : null,
    /** Once a game is over, its players can watch it again. */
    replay: row.status === "over" && mine ? row.replay : null,
    table: row.status !== "waiting" && row.state ? duelView(row.state, seats, after) : null,
  };
}
export type RoomView = Awaited<ReturnType<typeof roomView>>;
/** `cards` holds only cards the browser doesn't have yet. */
export interface DuelUpdate { view: RoomView; cards: Cards }

/** Every card the browser needs to show this. */
export const cardsIn = ({ table, deck }: { table: TableView | Step | null; deck?: RoomView["deck"] }) => [
  ...Object.values(deck?.zones ?? {}).flat(),
  ...Object.values(table?.zones ?? {}).flatMap((zone) => zone?.cards.flatMap((c) => c.id ?? []) ?? []),
  ...table?.log?.flatMap((entry) => entry.ids ?? []) ?? [], ...table?.shown?.ids ?? [], ...table?.chain?.map((link) => link.id) ?? [],
  ...table?.ask ? [...table.ask.picks.flatMap((p) => p.id ?? []), table.ask.source ?? 0].filter(Boolean) : [],
];

const plays = (userId: string) => sql`${duel.players} @> ${JSON.stringify([{ id: userId }])}::jsonb`;
const invitedTo = (userId: string) => and(eq(duel.status, "waiting"), sql`${duel.invited} @> array[${userId}]::text[]`)!;

/** Your duels and invitations, newest first. */
export const listDuels = async (db: Db, userId: string) =>
  (await db.select({ token: duel.token, status: duel.status, hostId: duel.hostId, players: duel.players, turn: sql<number | null>`(${duel.state}->>'turn')::int`, updatedAt: duel.updatedAt })
    .from(duel).where(plays(userId)).orderBy(desc(duel.updatedAt)).limit(30))
    .map(({ players, ...d }) => ({ ...d, solo: isSolo(players), names: players.map((p) => p.name), decks: players.filter((p) => p.id === userId).map((p) => p.deck?.name ?? null) }));

export const listDuelInvites = (db: Db, userId: string) =>
  db.select({ token: duel.token, hostName: user.name }).from(duel).innerJoin(user, eq(user.id, duel.hostId)).where(invitedTo(userId)).orderBy(desc(duel.createdAt));

const isToken = (gameId: string) => {
  const { field, value } = boardOf({ game: gameId }).tokens;
  return and(eq(card.game, gameId), sql`${card.attributes}->>${field} = ${value}`)!;
};
/** Every token there is, to put into play. */
export const listTokens = (db: Db, gameId: string) =>
  db.select({ id: card.id, name: card.name }).from(card).where(isToken(gameId)).orderBy(card.name);
