import { z } from "zod";
import type { DuelBoard } from "../games/types";
import { shuffle } from "./draft-rules";
import { UserError } from "./errors";

// A table for playing cards by hand. It moves cards, keeps secrets and writes a log, but knows no rules of any game.
// Runs in the browser and on the server, so this file must not import the database.

export type Seat = 0 | 1;
export const other = (seat: Seat): Seat => (seat ? 0 : 1);
export const PILES = ["hand", "deck", "extra", "grave", "banished"] as const;
export type Pile = (typeof PILES)[number];
const isPile = (id: string): id is Pile => (PILES as readonly string[]).includes(id);

/** Every place has a key: "0:grave" is player 0's graveyard, "1:m3" a zone on player 1's side, "e1" a shared zone. */
export const keyOf = (seat: Seat, id: string) => `${seat}:${id}`;
export function readKey(key: string): { seat: Seat | null; id: string; pile: Pile | null } {
  const [side, id] = key.includes(":") ? key.split(":") : [null, key];
  return { seat: side === null ? null : side === "1" ? 1 : 0, id, pile: side !== null && isPile(id) ? id : null };
}
/** Every zone for single cards, as one player finds them: their own and the shared ones, or the other side's too. */
export const slotKeys = (board: DuelBoard, seat: Seat, both = false) => [
  ...board.slots.map((slot) => ({ key: slot.shared ? slot.id : keyOf(seat, slot.id), slot })),
  ...(both ? board.slots.filter((slot) => !slot.shared).map((slot) => ({ key: keyOf(other(seat), slot.id), slot })) : []),
];

/** The board for a game between decks of these formats. */
export const boardFor = (board: DuelBoard, formats: string[]): DuelBoard =>
  (formats.length && formats.every((f) => board.classic.includes(f)) ? { ...board, slots: board.slots.filter((slot) => !slot.shared), drawsFirst: true } : board);

/** The format whose card texts everyone reads: the decks' own, if it is the same one. */
export const eraOf = (formats: string[]) => (formats.length && formats.every((f) => f === formats[0]) ? formats[0] : null);

export interface DuelCard {
  /** Which physical card this is. Shuffling gives new numbers, so nobody can follow a card through a shuffle. */
  uid: number;
  id: number;
  owner: Seat;
  /** Whose side it is on. */
  by: Seat;
  home: "deck" | "extra";
  token?: boolean;
  up: boolean;
  turned: boolean;
  counters: number;
  /** Changed stats, in the board's order. null is what the card says. */
  stats?: (number | null)[];
  /** Its effects are negated. */
  off?: true;
}
/** Something to see or hear once, when its line arrives. `at` and `to` are places. */
export type Effect = { do: "target"; at: string; uids: number[] } | { do: "effect" | "shuffle" | "negated"; at: string } | { do: "attack"; at: string; to: string | null } | { do: "draw" | "activate" | "show" | "resolve" | "thinking" | "ok" };

export interface LogEntry {
  n: number;
  by: Seat;
  /** % stands for the cards, @0 and @1 for the players. */
  text: string;
  chat?: boolean;
  ids?: number[];
  /** How many cards, where the ids were taken out for someone who may not know them. */
  count?: number;
  /** Only this player may know the cards, or only the two who play. */
  only?: Seat | "players";
  effect?: Effect;
}

/** One thing someone can pick. What it leaves out can't be told from the table. */
export interface AskPick {
  label?: string;
  /** The card to show. */
  id?: number;
  /** Which card on the table it is about. */
  uid?: number;
  /** The place to choose, or where the card is. */
  zone?: string;
  /** For the buttons of a turn: enters this phase, or ends the turn. */
  phase?: number;
  end?: true;
  /** Set if it activates an effect: the number that effect has on its card, or null if it has none. */
  nth?: number | null;
  /** Is part of the choice already. Picking it takes it out again. */
  chosen?: true;
}
/** What a game that plays by its rules wants to know before it goes on. */
export interface Ask {
  by: Seat;
  /** The number of this question, so an answer that comes late isn't taken for the next one. */
  n: number;
  /** turn: do one thing. cards, zones, options: pick from the list. name: any card there is. */
  kind: "turn" | "cards" | "zones" | "options" | "name";
  text: string;
  picks: AskPick[];
  min: number;
  max: number;
  /** The order they are picked in counts. */
  ordered?: true;
  /** What it is called to pick nothing, if that is allowed. */
  none?: string;
  /** It asks for an effect: to respond with, of those that trigger now, or one that has to be activated. */
  when?: "respond" | "trigger" | "must";
  /** What is picked has to add up to something, such as Levels. */
  total?: Total;
  /** The card this is for: whose effect asks, or what is being summoned. */
  source?: number;
}
/** `values` holds what each pick can count as, and `must` the same for cards that are part of it anyway. */
export interface Total { of: number; atLeast: boolean; must: number[][]; values: number[][] }
/** Every total these picks can have. */
export const totalsOf = ({ must, values }: Total, picks: number[]) => [...must, ...picks.map((p) => values[p])].reduce((totals, some) => [...new Set(totals.flatMap((t) => some.map((v) => t + v)))], [0]);
/** An exact total, or at least that much without a card that isn't needed. */
export function addsUp(total: Total, picks: number[]): boolean {
  if (!total.atLeast) return totalsOf(total, picks).includes(total.of);
  const cards = [...total.must, ...picks.map((p) => total.values[p])];
  const low = cards.map((some) => Math.min(...some));
  return Math.max(...totalsOf(total, picks)) >= total.of && low.reduce((a, b) => a + b, 0) - Math.min(...low) < total.of;
}
/**
 * For each pick, the first one that is just like it, so equal cards in one pile can be shown once. On the field each card
 * counts, and so does each copy if several can be chosen.
 * shortcut: copies in a pile that differ, like face-up and face-down in the Extra Deck, count as equal. Compare more if that matters.
 */
export function firstAlike({ picks, max }: Pick<Ask, "picks" | "max">): number[] {
  const same = (a: AskPick, b: AskPick) => a.id === b.id && a.zone === b.zone && a.label === b.label && a.nth === b.nth && a.chosen === b.chosen;
  return picks.map((p, i) => (max > 1 || !p.id || !p.zone || !readKey(p.zone).pile ? i : picks.findIndex((q) => same(p, q))));
}
/** An activated effect that waits to resolve. The last one resolves first. */
export interface ChainLink {
  by: Seat; id: number; at: string; text?: string; nth?: number | null;
  /** The cards it targets. Only their numbers on the table, so a set card stays a secret. */
  on?: number[];
  off?: true;
}
/** Which picks, in order, or the id of the named card. */
export interface AskAnswer { n: number; picks: number[]; name?: number }
/** When someone is asked if they want to respond: when it matters, whenever they could, or only if they must. */
export const RESPOND = ["auto", "on", "off"] as const;
export type Respond = (typeof RESPOND)[number];

export interface DuelState {
  /** Cards by place. In a pile the first card is the top one. In a zone it is the card itself, with its materials after it. */
  zones: Record<string, DuelCard[]>;
  life: [number, number];
  /** 0 until someone has chosen who goes first. */
  turn: number;
  chooser: Seat;
  /** The dice that decided who chooses, both players at a time until one is higher. Left out if nobody had to roll. */
  rolls?: [number, number][];
  active: Seat;
  /** The active player has begun their turn. The first turn begins by itself. */
  started: boolean;
  phase: number;
  /** Testing against nobody: all turns are the same player's. */
  alone: boolean;
  /** Who is looking through their deck, and at which cards. null is all of it. */
  looking: [{ uids: number[] | null } | null, { uids: number[] | null } | null];
  shown: { n: number; by: Seat; ids: number[]; only?: LogEntry["only"]; uids?: number[] } | null;
  thinking: [boolean, boolean];
  log: LogEntry[];
  logged: number;
  /** The number before the first line. It only goes up from game to game, so a browser can tell old lines from new. */
  start: number;
  nextUid: number;
  winner: Seat | null;
  /** The game is over and nobody won. */
  draw?: true;
  /** The app plays this game by its rules, so nothing is moved by hand. */
  ruled?: true;
  ask?: Ask | null;
  chain?: ChainLink[];
  /** The chain began to resolve. */
  solving?: true;
  /** The turn in which each player doesn't want to be asked for responses any more. */
  quiet?: [number, number];
  /** The turn in which the active player wants to be asked in the End Phase, whatever they set. */
  halt?: number;
  /** The card its player chose to do something with, until that is done. */
  doing?: number | null;
  /** Cards that already lie under one that isn't in play yet, by its uid. */
  under?: Record<number, DuelCard[]>;
}
export const isOver = (s: Pick<DuelState, "winner" | "draw">) => s.winner !== null || Boolean(s.draw);

const Uid = z.number().int().positive();
const Side = z.union([z.literal(0), z.literal(1)]);
const Many = z.number().int().min(1).max(60);
const Place = z.string().max(20);
const Stats = z.array(z.number().int().min(-1).max(99_999).nullable()).max(4);
export const DuelMove = z.discriminatedUnion("do", [
  /** Whoever may choose says if they go first. */
  z.object({ do: z.literal("first"), first: z.boolean() }),
  z.object({ do: z.literal("draw"), n: Many }),
  /**
   * `to` is a pile's name, which means the owner's, or the key of a zone. `at` is where in the pile, or in an occupied zone.
   * `show` also holds the cards up for the opponent. Cards taken from the deck to the hand are named in the log unless it is false.
   */
  z.object({
    do: z.literal("move"), uids: z.array(Uid).min(1).max(200), to: Place, at: z.enum(["top", "bottom", "shuffle", "over", "under"]).optional(),
    up: z.boolean().optional(), turned: z.boolean().optional(), show: z.boolean().optional(),
  }),
  z.object({ do: z.literal("play"), uid: Uid, play: z.number().int().min(0), to: Place, at: z.enum(["over", "under"]).optional() }),
  /** The top cards of your own deck. */
  z.object({ do: z.literal("top"), n: Many, to: z.enum(["grave", "banished"]), up: z.boolean() }),
  /** Random cards from a hand or extra deck: sent somewhere, or only pointed out. */
  z.object({ do: z.literal("random"), seat: Side, pile: z.enum(["hand", "extra"]), n: Many, to: z.enum(["grave", "banished", "deck"]).optional(), up: z.boolean().optional() }),
  z.object({ do: z.literal("pose"), uid: Uid, up: z.boolean().optional(), turned: z.boolean().optional() }),
  z.object({ do: z.literal("shuffle"), pile: z.enum(["hand", "deck", "extra"]) }),
  z.object({ do: z.literal("look"), n: Many.nullable() }),
  z.object({ do: z.literal("unlook"), shuffle: z.boolean() }),
  z.object({ do: z.literal("show"), uids: z.array(Uid).min(1).max(100) }),
  z.object({ do: z.literal("showTop"), n: Many }),
  /** Points at one of the cards someone is showing. */
  z.object({ do: z.literal("point"), shown: z.number().int(), index: z.number().int().min(0) }),
  z.object({ do: z.literal("counter"), uid: Uid, by: z.number().int().min(-99).max(99) }),
  z.object({ do: z.literal("stats"), uid: Uid, stats: Stats }),
  z.object({ do: z.literal("target"), uid: Uid }),
  z.object({ do: z.literal("effect"), uid: Uid }),
  z.object({ do: z.literal("attack"), uid: Uid, target: Uid.nullable() }),
  z.object({ do: z.literal("life"), seat: Side, by: z.number().int().min(-999_999).max(999_999) }),
  z.object({ do: z.literal("phase"), phase: z.number().int().min(0) }),
  /** Begins your turn and draws for it. */
  z.object({ do: z.literal("start") }),
  z.object({ do: z.literal("end") }),
  z.object({ do: z.literal("token"), id: z.number().int().positive(), to: Place, turned: z.boolean(), stats: Stats }),
  z.object({ do: z.literal("roll"), what: z.enum(["die", "coin"]) }),
  z.object({ do: z.literal("say"), text: z.string().trim().min(1).max(300) }),
  z.object({ do: z.literal("thinking"), on: z.boolean() }),
  z.object({ do: z.literal("ok") }),
  z.object({ do: z.literal("concede") }),
]);
export type DuelMove = z.infer<typeof DuelMove>;
type MoveOf<K extends DuelMove["do"]> = Extract<DuelMove, { do: K }>;

const MAX_LOG = 300;

export interface DuelDeck {
  main: number[];
  extra: number[];
  /** The first hand is the first cards of `main`, in place of random ones. */
  stacked?: boolean;
}

/** Shuffles both decks. Nobody has a hand yet, because whoever goes first is chosen without seeing one. If `known` is null, dice decide who chooses. */
export function startDuel(board: DuelBoard, decks: [DuelDeck, DuelDeck], known: Seat | null, start = 0, random = Math.random): DuelState {
  const rolls: [number, number][] = [];
  const equal = () => rolls.every(([a, b]) => a === b);
  if (known === null) while (equal()) rolls.push([die(random), die(random)]);
  const chooser = known ?? (rolls.at(-1)![0] > rolls.at(-1)![1] ? 0 : 1);
  const s: DuelState = {
    zones: {}, life: [board.life, board.life], turn: 0, chooser, rolls: rolls.length ? rolls : undefined, active: chooser, started: false, phase: 0, alone: decks[1].main.length === 0,
    looking: [null, null], shown: null, thinking: [false, false], log: [], logged: start, start, nextUid: 1, winner: null,
  };
  for (const seat of [0, 1] as const) {
    const pile = (ids: number[], home: DuelCard["home"]) => ids.map((id): DuelCard => ({ uid: 0, id, owner: seat, by: seat, home, up: false, turned: false, counters: 0 }));
    for (const name of PILES) s.zones[keyOf(seat, name)] = [];
    const main = pile(decks[seat].main, "deck");
    const top = main.splice(0, decks[seat].stacked ? board.hand : 0).map((card) => ({ ...card, uid: s.nextUid++ }));
    s.zones[keyOf(seat, "deck")] = [...top, ...mix(s, main, random)];
    s.zones[keyOf(seat, "extra")] = pile(decks[seat].extra, "extra").map((card) => ({ ...card, uid: s.nextUid++ }));
  }
  for (const roll of rolls) for (const by of [0, 1] as const) s.log.push({ n: ++s.logged, by, text: `rolls a die: ${roll[by]}` });
  return s;
}

const die = (random: () => number) => 1 + Math.floor(random() * 6);
const mix = (s: DuelState, cards: DuelCard[], random: () => number) => shuffle(cards, random).map((card) => ({ ...card, uid: s.nextUid++ }));

/** May this player see the card's face? null asks for what everyone may see. */
export function canSee(s: DuelState, key: string, index: number, viewer: Seat | null): boolean {
  const { seat, pile } = readKey(key);
  const card = s.zones[key][index];
  switch (pile) {
    case "hand": return viewer !== null && viewer === seat;
    case "deck": {
      const look = viewer !== null && viewer === seat ? s.looking[viewer] : null;
      return look !== null && (look.uids === null || look.uids.includes(card.uid));
    }
    case "grave": return true;
    case "extra":
    case "banished": return card.up || (viewer !== null && viewer === seat);
    default: return index > 0 || card.up || (viewer !== null && (viewer === card.by || viewer === card.owner));
  }
}

function find(s: DuelState, uid: number) {
  for (const [key, cards] of Object.entries(s.zones)) {
    const index = cards.findIndex((card) => card.uid === uid);
    if (index >= 0) return { key, index, card: cards[index], ...readKey(key) };
  }
  throw new UserError("That card isn't there any more.");
}
/** A card this player may move: on their side, or their own. */
function findMine(s: DuelState, uid: number, seat: Seat) {
  const found = find(s, uid);
  if (found.card.by !== seat && found.card.owner !== seat) throw new UserError("That card is your opponent's.");
  if (found.pile === "deck" && !canSee(s, found.key, found.index, seat)) throw new UserError("Look through your deck first.");
  return found;
}

const TALK: DuelMove["do"][] = ["say", "thinking", "ok"];

/** Does one thing. Throws a UserError if it can't be done, and never changes the state it is given. */
export function playDuel(old: DuelState, board: DuelBoard, seat: Seat, move: DuelMove, random = Math.random): DuelState {
  const s = structuredClone(old);
  s.thinking ??= [false, false]; // both are missing in games saved by an older version
  s.started ??= true;
  if (isOver(s) && !TALK.includes(move.do)) throw new UserError("This game is over.");
  if (s.ruled && s.turn > 0 && !["concede", ...TALK].includes(move.do)) throw new UserError("This duel follows the rules, so cards can't be moved by hand.");
  if (s.turn === 0 && !["first", "concede", ...TALK].includes(move.do)) throw new UserError("First choose who goes first.");

  const slotOf = (key: string) => {
    const { seat: side, id, pile } = readKey(key);
    const slot = board.slots.find((x) => x.id === id && Boolean(x.shared) === (side === null));
    if (pile || !slot) throw new UserError("That zone doesn't exist.");
    return { slot, side: side ?? seat };
  };
  const nameOf = (key: string) => { const { id, pile } = readKey(key); return pile === "hand" ? "hand" : pile ? board.piles[pile].name : board.slots.find((x) => x.id === id)!.name; };
  const log = (text: string, more: Omit<LogEntry, "n" | "by" | "text"> = {}) => { s.log.push({ n: ++s.logged, by: seat, text, ...more }); };
  const seenByAll = (uid: number) => { const { key, index } = find(s, uid); return canSee(s, key, index, null); };
  const known = (ids: number[], isPublic: boolean) => (isPublic ? { ids } : { ids, only: seat });
  const reveal = (ids: number[]) => { s.shown = { n: s.logged, by: seat, ids }; };
  const deckOf = (n: number) => {
    const pile = s.zones[keyOf(seat, "deck")];
    if (pile.length < n) throw new UserError(pile.length ? `Your deck has only ${pile.length} left.` : "Your deck is empty.");
    return pile.slice(0, n).map((card) => card.uid);
  };

  /** Takes a card from where it is, with its materials if it has any. */
  function take(uid: number) {
    const { key, index, card, pile } = find(s, uid);
    const from = s.zones[key];
    if (pile || index > 0) { from.splice(index, 1); return { card, materials: [] as DuelCard[], from: key }; }
    delete s.zones[key];
    return { card, materials: from.slice(1), from: key };
  }

  function toPile(card: DuelCard, wanted: Pile, at: MoveOf<"move">["at"], up?: boolean) {
    if (card.token) return; // tokens only exist in play
    // Cards of the extra deck can't be in a hand or the deck, so they go back where they came from.
    const pile = card.home === "extra" && (wanted === "hand" || wanted === "deck") ? "extra" : wanted;
    const { uid, id, owner, home } = card;
    const place = keyOf(owner, pile);
    const landed: DuelCard = { uid, id, owner, by: owner, home, up: pile === "grave" || (pile === "banished" ? up ?? true : pile === "extra" && (up ?? false)), turned: false, counters: 0 };
    if (pile === "hand" || at === "bottom") s.zones[place].push(landed); else s.zones[place].unshift(landed);
    if (at === "shuffle") s.zones[place] = mix(s, s.zones[place], random);
  }

  function toSlot(uid: number, key: string, at: MoveOf<"move">["at"], up?: boolean, turned?: boolean) {
    const { slot, side } = slotOf(key);
    if (find(s, uid).key === key && find(s, uid).index === 0) throw new UserError("That card is already there.");
    const there = s.zones[key] ?? [];
    if (there.length && ((at !== "over" && at !== "under") || there[0].by !== seat)) throw new UserError("That zone is taken.");
    const { card, materials, from } = take(uid);
    const inPlay = readKey(from).pile === null;
    const landed: DuelCard = {
      ...card, by: side, up: up ?? (inPlay ? card.up : true),
      turned: board.turns.includes(slot.kind) && (turned ?? (inPlay && card.turned)),
    };
    const flat = (cards: DuelCard[]) => cards.map((x) => ({ ...x, by: side, up: true, turned: false }));
    const rest = s.zones[key] ?? []; // without the card, if it was a material here
    s.zones[key] = !rest.length ? [landed, ...flat(materials)]
      : at === "over" ? [landed, ...flat([...materials, ...rest])] : [...rest, ...flat([{ ...card, counters: 0, stats: undefined }, ...materials])];
  }

  /** Moves cards to a pile or zone and tells who may know about it. */
  function moveCards(uids: number[], to: string, how: Pick<MoveOf<"move">, "at" | "up" | "turned" | "show">, text?: string, effect?: Effect) {
    const cards = uids.map((uid) => find(s, uid));
    const from = [...new Set(cards.map((c) => nameOf(c.key)))].join(" and ");
    const before = uids.every(seenByAll);
    const pile = isPile(to) ? to : null;
    if (!pile && uids.length > 1) throw new UserError("Only one card fits there.");
    for (const uid of uids) {
      if (!pile) { toSlot(uid, to, how.at, how.up, how.turned); continue; }
      const { card, materials } = take(uid);
      for (const m of materials) toPile(m, "grave", "top");
      toPile(card, pile, how.at === "shuffle" ? "top" : how.at, how.up);
    }
    // Shuffled once at the end: before that, the cards still have the numbers they were asked for by.
    const after = uids.every((uid) => !Object.values(s.zones).some((z) => z.some((x) => x.uid === uid)) || seenByAll(uid));
    if (pile && how.at === "shuffle") for (const owner of new Set(cards.map((c) => c.card.owner))) s.zones[keyOf(owner, pile)] = mix(s, s.zones[keyOf(owner, pile)], random);
    const ids = cards.map((c) => c.card.id);
    const allFrom = (name: Pile) => cards.every((c) => c.pile === name);
    const what = pile === "banished" ? `banishes % from the ${from}${how.up === false ? ", face-down" : ""}`
      : pile === "hand" ? `adds % from the ${from} to the hand`
        : pile === "grave" ? `${allFrom("banished") ? "returns" : "sends"} % from the ${from} to the ${board.piles.grave.name}`
          : pile === "deck" ? `${allFrom("deck") ? "moves" : "returns"} % from the ${from} to ${{ top: "the top of the ", bottom: "the bottom of the ", shuffle: "the " }[(how.at ?? "top") as string]}${board.piles.deck.name}${how.at === "shuffle" ? " and shuffles" : ""}`
            : pile === "extra" ? `${allFrom("extra") ? "moves" : "returns"} % from the ${from} to the ${board.piles.extra.name}${how.up ? ", face-up" : ""}` : `moves % from the ${from} to the ${nameOf(to)}`;
    const searched = text === undefined && pile === "hand" && allFrom("deck") && how.show !== false;
    log(text ?? what, {
      ...known(ids, before || after || searched || Boolean(how.show)),
      effect: effect ?? (pile === "hand" ? { do: "draw" } : pile && how.at === "shuffle" ? { do: "shuffle", at: keyOf(cards[0].card.owner, pile) } : undefined),
    });
    if (how.show) reveal(ids);
  }

  switch (move.do) {
    case "first":
      if (s.turn !== 0) throw new UserError("The game has already started.");
      if (seat !== s.chooser) throw new UserError("Your opponent chooses who goes first.");
      s.active = move.first || s.alone ? seat : other(seat);
      if (!s.ruled) { s.turn = 1; s.started = true; }
      if (!s.ruled) for (const side of [0, 1] as const) s.zones[keyOf(side, "hand")] = s.zones[keyOf(side, "deck")].splice(0, board.hand + Number(Boolean(board.drawsFirst) && side === s.active));
      log(`${move.first ? "goes" : "chooses to go"} ${move.first ? "first" : "second"}`, s.ruled ? {} : { effect: { do: "draw" } });
      break;
    case "draw":
      moveCards(deckOf(move.n), "hand", {}, "draws %");
      break;
    case "move":
      for (const uid of move.uids) findMine(s, uid, seat);
      moveCards([...new Set(move.uids)], move.to, move);
      break;
    case "play": {
      const play = board.plays[move.play];
      const { slot, side } = slotOf(move.to);
      if (!play?.slots.includes(slot.kind)) throw new UserError("That card can't go there this way. Use Move.");
      if (side !== seat) throw new UserError("Put it on your own side.");
      const { key, pile } = findMine(s, move.uid, seat);
      moveCards([move.uid], move.to, { at: move.at, up: play.up, turned: play.turned }, `${play.log}${pile && pile !== "hand" ? ` from the ${nameOf(key)}` : ""}`, play.activates ? { do: "activate" } : undefined);
      break;
    }
    case "top":
      moveCards(deckOf(move.n), move.to, { up: move.up }, `sends % from the top of the ${board.piles.deck.name} to the ${board.piles[move.to].name}${move.up ? "" : ", face-down"}`);
      break;
    case "random": {
      const pile = s.zones[keyOf(move.seat, move.pile)].filter((card) => move.pile === "hand" || !card.up);
      if (pile.length < move.n) throw new UserError(`There are only ${pile.length} cards to choose from.`);
      const uids = shuffle(pile, random).slice(0, move.n).map((card) => card.uid);
      const what = `at random from ${move.seat === seat ? "their own" : `@${move.seat}'s`} ${nameOf(keyOf(move.seat, move.pile))}`;
      if (move.to) {
        if (move.seat !== seat) throw new UserError("Only its owner can move those cards.");
        moveCards(uids, move.to, { up: move.up, at: move.to === "deck" ? "shuffle" : undefined }, `moves % ${what} to the ${board.piles[move.to].name}${move.up === false ? ", face-down" : ""}`);
      } else {
        log(`picks % ${what}`, { ids: uids.map((uid) => find(s, uid).card.id), only: move.seat, effect: { do: "target", at: keyOf(move.seat, move.pile), uids } });
      }
      break;
    }
    case "pose": {
      const { key, index, card, pile } = findMine(s, move.uid, seat);
      if (pile || index > 0) throw new UserError("Only cards in play can be turned.");
      const { slot } = slotOf(key);
      const before = card.up;
      if (move.up !== undefined) card.up = move.up;
      if (move.turned !== undefined && board.turns.includes(slot.kind)) card.turned = move.turned;
      const position = board.turns.includes(slot.kind) ? board.positions[Number(card.turned)] : null;
      const activated = !position && !before && card.up;
      log(before && !card.up ? "Sets %" : before === card.up ? `changes % to ${position}` : `flips % face-up${position ? ` in ${position}` : " and activates it"}`, { ...known([card.id], before || card.up), effect: activated ? { do: "activate" } : undefined });
      break;
    }
    case "shuffle": {
      const key = keyOf(seat, move.pile);
      s.zones[key] = mix(s, s.zones[key], random);
      const text = `shuffles their ${nameOf(key)}`;
      const last = s.log.at(-1);
      if (last?.text === text && last.by === seat) s.log.pop(); // people do this while they think, so the log keeps one line of it
      log(text, { effect: { do: "shuffle", at: key } });
      break;
    }
    case "look":
      s.looking[seat] = { uids: move.n === null ? null : deckOf(move.n) };
      log(move.n === null ? `looks through their ${board.piles.deck.name}` : `looks at the top ${move.n === 1 ? "card" : `${move.n} cards`} of their ${board.piles.deck.name}`);
      break;
    case "unlook": {
      if (!s.looking[seat]) break;
      s.looking[seat] = null;
      const key = keyOf(seat, "deck");
      if (move.shuffle) s.zones[key] = mix(s, s.zones[key], random);
      log(`closes their ${board.piles.deck.name}${move.shuffle ? " and shuffles it" : " without shuffling"}`, { effect: move.shuffle ? { do: "shuffle", at: key } : undefined });
      break;
    }
    case "show": {
      const ids = move.uids.map((uid) => findMine(s, uid, seat).card.id);
      log("shows %", { ids });
      reveal(ids);
      break;
    }
    case "showTop": {
      const ids = deckOf(move.n).map((uid) => find(s, uid).card.id);
      log(`shows the top of their ${board.piles.deck.name}: %`, { ids });
      reveal(ids);
      break;
    }
    case "point": {
      const id = s.shown?.n === move.shown ? s.shown.ids[move.index] : undefined;
      if (id === undefined) throw new UserError("Those cards aren't being shown any more.");
      log("points at %", { ids: [id] });
      break;
    }
    case "counter": {
      const { card, pile } = findMine(s, move.uid, seat);
      if (pile) throw new UserError("Only cards in play can have counters.");
      card.counters = Math.max(0, card.counters + move.by);
      log(`changes the counters on % to ${card.counters}`, known([card.id], seenByAll(card.uid)));
      break;
    }
    case "stats": {
      const { card, pile } = findMine(s, move.uid, seat);
      if (pile) throw new UserError("Only cards in play have stats to change.");
      card.stats = move.stats.some((x) => x !== null) ? move.stats : undefined;
      log(card.stats ? `changes % to ${board.stats.flatMap((x, i) => (card.stats![i] == null ? [] : [`${card.stats![i]} ${x.name}`])).join(", ")}` : "resets the stats of %", known([card.id], seenByAll(card.uid)));
      break;
    }
    case "target": {
      const { key, card, pile } = find(s, move.uid);
      if (pile === "deck") throw new UserError("Cards in a deck can't be targeted.");
      // Someone else's hidden card stays hidden from whoever points at it.
      log("targets %", { ...(seenByAll(card.uid) ? { ids: [card.id] } : { ids: [card.id], only: card.by }), effect: { do: "target", at: key, uids: [card.uid] } });
      break;
    }
    case "effect": {
      const { key, card, pile } = findMine(s, move.uid, seat);
      if (pile === "deck") throw new UserError("Cards in a deck have no effect to declare.");
      if (!card.up && pile !== "hand") throw new UserError("Turn that card face-up first.");
      log("declares the effect of %", { ids: [card.id], effect: { do: "effect", at: key } }); // everyone may see it now, a hand trap for example
      break;
    }
    case "attack": {
      const attacker = findMine(s, move.uid, seat);
      const target = move.target === null ? null : find(s, move.target);
      if (attacker.pile || target?.pile) throw new UserError("Only cards in play can fight.");
      if (target && !board.turns.includes(slotOf(target.key).slot.kind)) throw new UserError("Only monsters can be attacked.");
      log(target === null ? "attacks directly with %" : seenByAll(target.card.uid) ? "attacks with %, target: %" : "attacks a face-down card with %",
        { ids: [attacker.card.id, ...(target && seenByAll(target.card.uid) ? [target.card.id] : [])], effect: { do: "attack", at: attacker.key, to: target?.key ?? null } });
      break;
    }
    case "life": {
      const before = s.life[move.seat];
      s.life[move.seat] = Math.max(0, before + move.by);
      log(`changes @${move.seat}'s ${board.lifeName}: ${before} → ${s.life[move.seat]}`);
      break;
    }
    case "phase":
      if (seat !== s.active) throw new UserError("It isn't your turn.");
      if (!board.phases[move.phase]) throw new UserError("That phase doesn't exist.");
      s.phase = move.phase;
      s.shown = null;
      log(`enters the ${board.phases[move.phase].name}`);
      break;
    case "start": {
      if (seat !== s.active) throw new UserError("It isn't your turn.");
      if (s.started) throw new UserError("Your turn has already started.");
      s.started = true;
      const text = `starts turn ${s.turn}`;
      if (!s.zones[keyOf(seat, "deck")].length) log(`${text}, but has no card to draw`);
      else moveCards(deckOf(1), "hand", {}, `${text} and draws %`);
      break;
    }
    case "end":
      if (seat !== s.active) throw new UserError("It isn't your turn.");
      log(`ends turn ${s.turn}`);
      s.turn++; s.started = false; s.phase = 0; s.active = s.alone ? seat : other(seat);
      s.shown = null; s.thinking = [false, false];
      break;
    case "token": {
      const { slot, side } = slotOf(move.to);
      if (s.zones[move.to]?.length) throw new UserError("That zone is taken.");
      s.zones[move.to] = [{
        uid: s.nextUid++, id: move.id, owner: seat, by: side, home: "deck", token: true, up: true, turned: move.turned && board.turns.includes(slot.kind), counters: 0, stats: move.stats,
      }];
      log(`puts % on ${side === seat ? "their own" : `@${side}'s`} side`, { ids: [move.id] });
      break;
    }
    case "roll":
      log(move.what === "die" ? `rolls a die: ${die(random)}` : `flips a coin: ${random() < 0.5 ? "heads" : "tails"}`);
      break;
    case "say":
      log(move.text, { chat: true });
      break;
    case "thinking":
      s.thinking[seat] = move.on;
      if (move.on) log("is thinking", { effect: { do: "thinking" } });
      break;
    case "ok":
      s.thinking[seat] = false;
      log("says OK", { effect: { do: "ok" } });
      break;
    case "concede":
      s.winner = other(seat);
      s.ask = null;
      log("gives up");
  }
  s.log = s.log.slice(-MAX_LOG);
  return s;
}

export type SeenCard = Omit<DuelCard, "id" | "home" | "owner"> & { id: number | null };
export type SeenEntry = Omit<LogEntry, "only">;
const mayKnow = (only: LogEntry["only"], seats: Seat[]) => only === undefined || (only === "players" ? seats.length > 0 : seats.includes(only));

/** The table as one player may see it. Someone testing alone holds both seats, and someone watching holds none. */
export function duelView(s: DuelState, seats: Seat[], after: number) {
  const zones = Object.fromEntries(Object.entries(s.zones).map(([key, cards]) => {
    const { pile } = readKey(key);
    const seen = cards.flatMap(({ uid, id, by, up, turned, counters, stats, token, off }, index): SeenCard[] => {
      const visible = canSee(s, key, index, null) || seats.some((seat) => canSee(s, key, index, seat));
      // Of cards hidden in these piles, only the number is known.
      return !visible && (pile === "deck" || pile === "extra") ? [] : [{ uid, id: visible ? id : null, by, up, turned, counters, stats, token, off }];
    });
    return [key, { count: cards.length, cards: seen }];
  }));
  const { start, life, turn, chooser, rolls, active, started, phase, alone, shown, thinking, winner, draw, ruled, ask, chain, quiet } = s;
  return {
    zones, start, life, turn, chooser, rolls, active, phase, alone, shown: shown && mayKnow(shown.only, seats) ? { n: shown.n, by: shown.by, ids: shown.ids } : null, winner, draw, ruled, chain: chain && isOver(s) ? [] : chain, quiet: seats.some((seat) => quiet?.[seat] === turn) || undefined, started: started ?? true, thinking: thinking ?? [false, false],
    looking: s.looking.map((look) => look && { some: look.uids !== null }),
    /** Others only learn who is being asked. */
    asked: ask?.by ?? null,
    ask: ask && seats.includes(ask.by) ? ask : null,
    log: s.log.filter((entry) => entry.n > after).map((entry) => seenBy(entry, seats)),
  };
}
/** A line of the log without what these players may not know. */
export function seenBy<T extends Omit<LogEntry, "n">>({ only, ...entry }: T, seats: Seat[]): Omit<T, "only"> {
  if (mayKnow(only, seats)) return entry;
  return { ...entry, ids: undefined, count: entry.ids?.length };
}
export type TableView = ReturnType<typeof duelView>;
