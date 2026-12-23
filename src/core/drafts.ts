import { randomBytes } from "node:crypto";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { draft, user } from "@/db/schema";
import { getGame } from "@/games";
import { type Cards, settingsFor } from "./deck-rules";
import { createDeck, getDeck, loadDeckCards, writeDeckList } from "./decks";
import {
  announceRule, cubeParts, DEFAULTS, DraftSettings, expire, isDone, nextDue, pick, type DraftState, type Player, resettle, select, setClock, setPaused, shuffle, startDraft, turnSize, whyNotStart,
} from "./draft-rules";
import { UserError } from "./errors";
import { friendIds } from "./friends";

type Row = typeof draft.$inferSelect;
export interface Viewer { userId: string | null; name: string | null; guestId: string | null }

const Turn = { turn: z.number().int(), chosen: z.array(z.number().int().min(0)).max(100) };
export const DraftAction = z.discriminatedUnion("type", [
  z.object({ type: z.literal("join"), name: z.string().trim().min(1, "Type a name first.").max(30, "That name is too long.").optional() }),
  z.object({ type: z.literal("leave") }),
  /** Only what changed, so two quick changes can't undo each other. */
  z.object({ type: z.literal("settings"), settings: DraftSettings.partial() }),
  z.object({ type: z.literal("invite"), userId: z.string() }),
  z.object({ type: z.literal("remove"), player: z.string() }),
  z.object({ type: z.literal("start") }),
  z.object({ type: z.literal("pick"), ...Turn }),
  z.object({ type: z.literal("select"), ...Turn }),
  z.object({ type: z.literal("pause"), paused: z.boolean() }),
  z.object({ type: z.literal("auto"), player: z.string(), auto: z.boolean() }),
  z.object({ type: z.literal("clock"), on: z.boolean() }),
  z.object({ type: z.literal("announce") }),
  z.object({ type: z.literal("close") }),
]);
export type DraftAction = z.infer<typeof DraftAction>;

const gone = () => new UserError("That draft doesn't exist any more.");
const viewerIds = (v: Viewer) => [v.userId, v.guestId].filter((id) => id !== null);
const seatOf = (row: Row, v: Viewer) => row.players.findIndex((p) => viewerIds(v).includes(p.id));
const withBots = (row: Row): Player[] =>
  [...row.players, ...Array.from({ length: row.settings.bots }, (_, i) => ({ id: `bot-${i + 1}`, name: `Bot ${i + 1}`, bot: true }))];
const plays = (id: string) => sql`${draft.players} @> ${JSON.stringify([{ id }])}::jsonb`;

/** Opens a waiting room for a cube you own or a friend shares. */
export async function createDraft(db: Db, userId: string, cubeId: number) {
  const cube = await getDeck(db, userId, cubeId);
  if (cube?.kind !== "cube") throw new UserError("That cube doesn't exist any more.");
  const [me] = await db.select({ name: user.name }).from(user).where(eq(user.id, userId));
  const token = randomBytes(12).toString("base64url");
  const settings = cubeParts(cube.doc, getGame(cube.game).deck).extra.length ? DEFAULTS : { ...DEFAULTS, extraPacks: 0 };
  await db.insert(draft).values({
    token, hostId: userId, cubeId, game: cube.game, name: cube.name, rules: cube.notes, cube: cube.doc, settings, players: [{ id: userId, name: me.name }],
  });
  return token;
}

/** Until it starts, a draft follows its cube, so the host can still fix it. */
async function withCube(db: Db, old: Row): Promise<Row> {
  const row = { ...old, settings: { ...DEFAULTS, ...old.settings } }; // older drafts lack newer settings
  const cube = row.status === "waiting" && row.cubeId ? await getDeck(db, row.hostId, row.cubeId) : null;
  return cube ? { ...row, cube: cube.doc, name: cube.name, rules: cube.notes } : row;
}

export async function getDraft(db: Db, token: string): Promise<Row | null> {
  const [row] = await db.select().from(draft).where(eq(draft.token, token));
  return row ? withCube(db, row) : null;
}

/** Changes a draft while no one else can. */
const change = <T>(db: Db, token: string, work: (tx: Db, row: Row) => Promise<T>) => db.transaction(async (tx) => {
  const [row] = await tx.select().from(draft).where(eq(draft.token, token)).for("update");
  if (!row) throw gone();
  return work(tx, await withCube(tx, row));
});
const save = (db: Db, row: Row, values: Partial<Row>) =>
  db.update(draft).set({
    ...values, ...(values.state && { status: isDone(values.state) ? "done" : "drafting", due: dueDate(values.state) }),
    version: sql`${draft.version} + 1`, updatedAt: new Date(),
  }).where(eq(draft.token, row.token));
const dueDate = (state: DraftState) => { const due = nextDue(state); return due === null ? null : new Date(due); };

const announcerOf = (row: Row) => (row.settings.announcer ? getGame(row.game).announcer : undefined);

export const act = (db: Db, viewer: Viewer, token: string, action: DraftAction, now = Date.now()) => change(db, token, async (tx, row) => {
  const seat = seatOf(row, viewer);
  const me = row.players[seat] as Player | undefined;
  const isHost = viewer.userId === row.hostId;
  const hostOnly = () => { if (!isHost) throw new UserError("Only the host can do that."); };
  const waitingOnly = () => { if (row.status !== "waiting") throw new UserError("This draft has already started."); };
  const running = () => { if (row.status !== "drafting" || !row.state) throw new UserError("This draft isn't running."); return row.state; };

  switch (action.type) {
    case "join": {
      if (me) return;
      waitingOnly();
      const guest = viewer.userId === null;
      const id = viewer.userId ?? viewer.guestId;
      const name = guest ? action.name : viewer.name;
      if (!id || !name) throw new UserError("Type a name first.");
      if (withBots(row).length >= row.settings.maxPlayers) throw new UserError("This draft is full.");
      await save(tx, row, { players: [...row.players, { id, name, ...(guest && { guest }) }], invited: row.invited.filter((i) => i !== id) });
      return;
    }
    case "leave":
      waitingOnly();
      if (isHost) throw new UserError("You're the host. Close the draft instead.");
      await save(tx, row, { players: row.players.filter((p) => p !== me), invited: row.invited.filter((i) => i !== viewer.userId) });
      return;
    case "settings":
      hostOnly(); waitingOnly();
      await save(tx, row, { settings: { ...row.settings, ...action.settings } });
      return;
    case "invite": {
      hostOnly(); waitingOnly();
      const [friend] = await tx.select({ id: user.id }).from(user).where(and(eq(user.id, action.userId), inArray(user.id, friendIds(tx, row.hostId))));
      if (!friend) throw new UserError("You can only invite friends. Send others the link.");
      if (row.players.some((p) => p.id === friend.id) || row.invited.includes(friend.id)) return;
      await save(tx, row, { invited: [...row.invited, friend.id] });
      return;
    }
    case "remove":
      hostOnly(); waitingOnly();
      if (action.player === row.hostId) throw new UserError("You're the host. Close the draft instead.");
      await save(tx, row, { players: row.players.filter((p) => p.id !== action.player) });
      return;
    case "start": {
      hostOnly(); waitingOnly();
      const cube = cubeParts(row.cube, getGame(row.game).deck);
      const all = withBots(row);
      const no = whyNotStart(row.settings, all.length, { main: cube.main.length, extra: cube.extra.length });
      if (no) throw new UserError(no);
      const players = row.settings.randomSeats ? shuffle(all) : all;
      await save(tx, row, { cube: row.cube, name: row.name, rules: row.rules, players, invited: [], state: startDraft(row.settings, players, cube, now) });
      return;
    }
    case "pick": {
      if (!me) throw new UserError("You aren't in this draft.");
      const state = pick(running(), row.settings, row.players, seat, action.turn, action.chosen, now);
      if (typeof state === "string") throw new UserError(state);
      await save(tx, row, { state });
      return;
    }
    case "select":
      if (me && row.status === "drafting") await save(tx, row, { state: select(running(), row.settings, seat, action.turn, action.chosen) });
      return;
    case "pause":
      hostOnly();
      await save(tx, row, { state: setPaused(running(), row.settings, row.players, action.paused, now) });
      return;
    case "auto": {
      if (action.player !== me?.id) hostOnly();
      const state = running();
      const players = row.players.map((p) => (p.id === action.player && !p.bot ? { ...p, auto: action.auto } : p));
      await save(tx, row, { players, state: resettle(state, row.settings, players, now) });
      return;
    }
    case "clock":
    case "announce": {
      hostOnly();
      const rules = announcerOf(row)?.rules.length;
      if (!rules || row.status !== "done" || !row.state) throw new UserError("Rules are only announced after a draft that has them switched on.");
      await save(tx, row, { state: action.type === "clock" ? setClock(row.state, row.settings, action.on, now) : announceRule(row.state, row.settings, rules, now) });
      return;
    }
    case "close":
      hostOnly();
      if (row.status === "done") throw new UserError("This draft is finished. The others may still need their cards.");
      await tx.delete(draft).where(eq(draft.token, token));
  }
});

/** Does what is due: picks for everyone whose time is up, or announces the next rule. */
export const tick = (db: Db, token: string, now = Date.now()) => change(db, token, async (tx, row) => {
  if (!row.state) return;
  const rules = announcerOf(row)?.rules.length;
  const { next } = row.state.announced ?? { next: null };
  const state = row.status === "drafting" ? expire(row.state, row.settings, row.players, now)
    : rules && next !== null && next <= now ? announceRule(row.state, row.settings, rules, now) : row.state;
  if (state !== row.state) await save(tx, row, { state });
  else await tx.update(draft).set({ due: dueDate(state) }).where(eq(draft.token, token)); // or every request would look again
}).catch((error) => { if (!(error instanceof UserError)) throw error; }); // closed meanwhile

/** Time for a pick sent in the last moment to arrive. */
const GRACE_MS = 500;
const SEEN_EVERY_MS = 5000;
const AWAY_MS = 15_000;

/**
 * What someone's browser asks every second: anything new? This also notes that they are there, and does what is
 * due. All of it lives in the database, so it works the same for one server and for many short-lived ones.
 */
export async function pollDraft(db: Db, viewer: Viewer, token: string, known: string | null, now = Date.now()) {
  const look = () => db.select({ version: draft.version, due: draft.due, seen: draft.seen, players: draft.players }).from(draft).where(eq(draft.token, token));
  let [head] = await look();
  if (head?.due && head.due.getTime() + GRACE_MS <= now) {
    await tick(db, token, now);
    [head] = await look();
  }
  if (!head) return "gone";
  const me = head.players.find((p) => viewerIds(viewer).includes(p.id))?.id;
  if (me && now - (head.seen[me] ?? 0) >= SEEN_EVERY_MS) {
    head.seen[me] = now;
    await db.update(draft).set({ seen: sql`${draft.seen} || ${JSON.stringify({ [me]: now })}::jsonb` }).where(eq(draft.token, token));
  }
  const online = new Set(head.players.filter((p) => now - (head.seen[p.id] ?? 0) < AWAY_MS).map((p) => p.id));
  const key = `${head.version}.${head.players.map((p) => Number(online.has(p.id))).join("")}`;
  if (key === known) return "same";
  const row = await getDraft(db, token);
  return row ? { key, view: await draftView(db, row, viewer, online, now) } : "gone";
}

/** What one person may know about a draft. Other people's picks never leave the server, not even afterwards. */
export async function draftView(db: Db, row: Row, viewer: Viewer, online: Set<string>, now = Date.now()) {
  const seat = seatOf(row, viewer);
  const isHost = viewer.userId === row.hostId;
  const { state, settings } = row;
  const mine = state && seat >= 0 ? state.seats[seat] : null;
  const pack = mine?.packs[0];
  const announcer = announcerOf(row);
  const announced = state?.announced ?? { past: [], next: null };
  const cube = cubeParts(row.cube, getGame(row.game).deck);
  const invited = isHost && row.invited.length ? await db.select({ id: user.id, name: user.name }).from(user).where(inArray(user.id, row.invited)) : [];
  return {
    status: row.status, name: row.name, rules: row.rules, cubeId: isHost ? row.cubeId : null, isHost, settings, invited,
    me: seat < 0 ? null : row.players[seat].id,
    cube: { main: cube.main.length, extra: cube.extra.length, free: cube.free.length },
    players: (row.status === "waiting" ? withBots(row) : row.players).map((p, i) => ({
      id: p.id, name: p.name, bot: Boolean(p.bot), guest: Boolean(p.guest), auto: Boolean(p.auto), host: p.id === row.hostId,
      online: Boolean(p.bot) || online.has(p.id), packs: state?.seats[i].packs.length ?? 0,
    })),
    paused: state ? state.pausedAt !== null : false,
    round: state?.round ?? null,
    turn: mine && pack ? {
      n: mine.turn, pack, ...turnSize(settings, pack), selected: mine.selected,
      msLeft: mine.deadline === null ? null : Math.max(0, mine.deadline - (state!.pausedAt ?? now)),
    } : null,
    picked: mine?.picked ?? [],
    /** Who announces rules in this game, if anyone, for the settings. */
    announcer: getGame(row.game).announcer?.name ?? null,
    announcements: announcer && row.status === "done" ? {
      name: announcer.name, minutes: settings.announceEvery, count: announced.past.length,
      msLeft: announced.next === null ? null : Math.max(0, announced.next - now),
      rules: announced.past.slice(-20).reverse().map((i) => announcer.rules[i]),
    } : null,
  };
}
export type DraftView = Awaited<ReturnType<typeof draftView>>;
/** `cards` holds only cards the browser doesn't have yet. */
export interface DraftUpdate { key: string; view: DraftView; cards: Cards }

/** Your drafts and invitations, newest first. */
export const listDrafts = async (db: Db, userId: string) =>
  (await db.select({ token: draft.token, name: draft.name, status: draft.status, hostId: draft.hostId, hostName: user.name, players: draft.players, createdAt: draft.createdAt, invited: sql<boolean>`${userId} = any(${draft.invited})` })
    .from(draft).innerJoin(user, eq(user.id, draft.hostId)).where(or(plays(userId), eq(draft.hostId, userId), invitedTo(userId))).orderBy(desc(draft.createdAt)).limit(30))
    .map(({ players, ...d }) => ({ ...d, players: players.length }));

const invitedTo = (userId: string) => and(eq(draft.status, "waiting"), sql`${draft.invited} @> array[${userId}]::text[]`);
export const listInvites = (db: Db, userId: string) =>
  db.select({ token: draft.token, name: draft.name, hostName: user.name }).from(draft).innerJoin(user, eq(user.id, draft.hostId)).where(invitedTo(userId)).orderBy(desc(draft.createdAt));

/** A finished draft's cards for one player, each in its own zone. */
async function pickedZones(db: Db, token: string, viewer: Viewer) {
  const row = await getDraft(db, token);
  const seat = row ? seatOf(row, viewer) : -1;
  if (!row || seat < 0) throw gone();
  if (row.status !== "done" || !row.state) throw new UserError("Finish the draft first.");
  const cards = await loadDeckCards(db, row.state.seats[seat].picked);
  const byZone = Map.groupBy(row.state.seats[seat].picked.filter((id) => cards[id]?.zone), (id) => cards[id].zone!);
  return { row, zones: Object.fromEntries(getGame(row.game).deck.zones.map((z) => [z.id, byZone.get(z.id) ?? []])) };
}

/** Saves your picks as a deck. What doesn't fit starts under "Not used". */
export async function saveDraftedDeck(db: Db, viewer: Viewer & { userId: string }, token: string) {
  const { row, zones } = await pickedZones(db, token, viewer);
  const doc = { format: row.cube.format, pointCap: 0, zones, flags: {}, mainMin: row.settings.mainMin };
  const all = settingsFor("drafted", getGame(row.game).deck, doc).zones;
  const spare = all.find((z) => z.any);
  if (spare) for (const z of all) if (z !== spare) zones[spare.id].push(...zones[z.id].splice(z.max));
  return createDeck(db, viewer.userId, row.game, `${row.name} draft`.slice(0, 100), "drafted", doc);
}

export async function writeDraftedList(db: Db, viewer: Viewer, token: string, format: string) {
  const { row, zones } = await pickedZones(db, token, viewer);
  return writeDeckList(db, row.game, format, zones);
}

/** Guests may only load pictures of cards in a cube they are drafting. */
export const isCardInDraft = async (db: Db, guestId: string, cardId: number) =>
  await db.$count(draft, and(plays(guestId),
    sql`jsonb_path_exists(${draft.cube}, '$.zones.*[*] ? (@ == $id)', jsonb_build_object('id', ${cardId}::int))`)) > 0;
