import { z } from "zod";
import type { DeckSettings } from "../games/types";
import type { DeckDoc } from "./deck-rules";

// Runs in the browser and on the server, so this file must not import the database.

const whole = (name: string, min: number, max: number) =>
  z.number(`${name} must be a number.`).int(`${name} must be a whole number.`).min(min, `${name} must be at least ${min}.`).max(max, `${name} can be at most ${max}.`);

export const DraftSettings = z.object({
  packs: whole("Main packs", 1, 20),
  packSize: whole("Cards in a main pack", 1, 60),
  /** Extra deck cards come in packs of their own before the rest, or shuffled into the main packs. */
  extra: z.enum(["first", "mixed"]),
  extraPacks: whole("Extra deck packs", 0, 10),
  extraPackSize: whole("Cards in an extra deck pack", 1, 60),
  take: whole("Cards picked per turn", 1, 10),
  burn: whole("Cards thrown away per turn", 0, 10),
  /** Seconds, or 0 for no limit. */
  timer: whole("The pick timer", 0, 3600),
  passing: z.enum(["free", "together"]),
  timeout: z.enum(["random", "selected"]),
  mainMin: whole("The smallest main deck", 1, 60),
  maxPlayers: whole("Players", 2, 8),
  randomSeats: z.boolean(),
  bots: whole("Bots", 0, 7),
  /** Sudden events that change the draft, for games that have them. */
  events: z.boolean(),
  eventEvery: whole("Picks between events", 1, 30),
  /** Seconds. There is always a limit, because everyone waits for the slowest. */
  eventTimer: whole("The time to choose in an event", 1, 600),
});
export type DraftSettings = z.infer<typeof DraftSettings>;

export const DEFAULTS: DraftSettings = {
  packs: 3, packSize: 15, extra: "first", extraPacks: 1, extraPackSize: 10, take: 1, burn: 0, timer: 60,
  passing: "free", timeout: "random", mainMin: 40, maxPlayers: 8, randomSeats: true, bots: 0,
  events: false, eventEvery: 5, eventTimer: 30,
};

export interface Player {
  /** A user id, or "bot-1" and so on. */
  id: string;
  name: string;
  bot?: boolean;
  /** Joined by link with only a name. */
  guest?: boolean;
  /** Picks at random without waiting, for someone who had to leave. */
  auto?: boolean;
}

interface Seat {
  /** Packs waiting for this seat. The first is the one in hand. */
  packs: number[][];
  picked: number[];
  /** Goes up with every pick, so a late or repeated click can't touch the next pack. */
  turn: number;
  /** When the pack in hand must be passed on, in ms since 1970. */
  deadline: number | null;
  /** Places in the pack in hand. Only used if time runs out. */
  selected: number[];
  /** Picks since the last event. */
  since?: number;
  /** Cards events added, minus those they took. */
  net?: number;
}
/** The event going on, or the last one. */
export interface EventState {
  id: string;
  n: number;
  phase: "choose" | "show" | "over";
  deadline: number;
  roll: number;
  /** Cards already shown to someone, so two people don't get the same offer. */
  shown: number[];
  seats: {
    /** One list per step already done: cards, or a seat. */
    answers: number[][];
    options: number[];
    ask: string | null;
    /** Their time ran out, so choices were made for them. */
    late: boolean;
    seen: boolean;
    target?: number;
    /** What it did to this player. `who` is the other seat. */
    log: { how: "got" | "copy" | "from" | "pack" | "inPack" | "lost" | "lostBy" | "lostTo" | "hit"; ids: number[]; who?: number }[];
  }[];
}
export interface DraftState {
  /** Rounds not opened yet. Each has one pack per seat. */
  unopened: { extra: boolean; packs: number[][] }[];
  round: { n: number; of: number; extra: boolean; size: number };
  seats: Seat[];
  /** Packs held back until everyone has picked, by the seat they go to. */
  held: number[][];
  /** Set while paused. */
  pausedAt: number | null;
  event?: EventState;
  pastEvents?: string[];
  /** Cube cards in no pack, and cards thrown away or destroyed. Only kept if there are events. */
  reserve?: number[];
  grave?: number[];
  /** Cards each seat got at the end because events left their deck too small. */
  refill?: number[][];
}

/** Splits a cube into what goes in main packs, in extra deck packs, and to every player. */
export function cubeParts(doc: DeckDoc, game: DeckSettings) {
  const [main, ...others] = game.zones.filter((zone) => !zone.any);
  const ids = (zones: DeckSettings["zones"]) => zones.flatMap((zone) => doc.zones[zone.id] ?? []);
  return { main: ids([main]), extra: ids(others), free: ids(game.zones.filter((zone) => zone.any)) };
}

/** Why this draft can't start, or null if it can. */
export function whyNotStart(s: DraftSettings, players: number, cube: { main: number; extra: number }): string | null {
  if (players < 2) return "A draft needs at least 2 players. Bots count.";
  if (players > s.maxPlayers) return `That's ${players} players with the bots, and the most is ${s.maxPlayers}.`;
  const mixed = s.extra === "mixed";
  const main = players * s.packs * s.packSize;
  const extra = mixed ? 0 : players * s.extraPacks * s.extraPackSize;
  const have = cube.main + (mixed ? cube.extra : 0);
  if (main > have) return `${players} players need ${main} cards for the main packs, and the cube has ${have}.`;
  if (extra > cube.extra) return `${players} players need ${extra} cards for the extra deck packs, and the cube has ${cube.extra}.`;
  return null;
}

export function shuffle<T>(items: T[], random = Math.random): T[] {
  const pile = [...items];
  for (let i = pile.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pile[i], pile[j]] = [pile[j], pile[i]];
  }
  return pile;
}

/** Deals the packs and opens the first round. The caller has checked whyNotStart. */
export function startDraft(s: DraftSettings, players: Player[], cube: ReturnType<typeof cubeParts>, now: number, random = Math.random): DraftState {
  const reserve: number[] = [];
  const deal = (cards: number[], rounds: number, size: number, extra: boolean) => {
    const pile = shuffle(cards, random);
    const dealt = Array.from({ length: rounds }, () => ({ extra, packs: players.map(() => pile.splice(0, size)) }));
    reserve.push(...pile);
    return dealt;
  };
  const unopened = s.extra === "mixed"
    ? deal([...cube.main, ...cube.extra], s.packs, s.packSize, false)
    : [...deal(cube.extra, s.extraPacks, s.extraPackSize, true), ...deal(cube.main, s.packs, s.packSize, false)];
  const state: DraftState = {
    unopened, round: { n: 0, of: unopened.length, extra: false, size: 0 }, held: [], pausedAt: null, ...(s.events && { reserve, grave: [] }),
    seats: players.map(() => ({ packs: [], picked: [...cube.free], turn: 0, deadline: null, selected: [] })),
  };
  return settle(state, s, players, now, random);
}

export const eventOn = (state: DraftState) => state.event?.phase === "choose" || state.event?.phase === "show";
/** Whether this seat has to wait for the next event before it can pick again. */
export const waitsForEvent = (s: DraftSettings, seat: Seat) => s.events && (seat.since ?? 0) >= s.eventEvery;
/** Whether the next event can start: someone waits for it, and nobody else has a pack left to pick from. */
export const eventDue = (state: DraftState, s: DraftSettings) =>
  !eventOn(state) && !isDone(state) && state.seats.some((seat) => waitsForEvent(s, seat)) && state.seats.every((seat) => waitsForEvent(s, seat) || !seat.packs.length);

export const isDone = (state: DraftState) => !eventOn(state) && !state.unopened.length && !state.held.length && state.seats.every((seat) => !seat.packs.length);

/** How many cards to take and to throw away from a pack. The last packs can be too small for both. */
export function turnSize(s: DraftSettings, pack: number[]) {
  const take = Math.min(s.take, pack.length);
  return { take, burn: Math.min(s.burn, pack.length - take) };
}

/** Takes the chosen places out of the pack in hand, first those to keep and then those to throw away, and passes the rest on. */
function takeCards(state: DraftState, s: DraftSettings, at: number, chosen: number[]) {
  const seat = state.seats[at];
  const pack = seat.packs.shift()!;
  seat.picked.push(...chosen.slice(0, turnSize(s, pack).take).map((i) => pack[i]));
  state.grave?.push(...chosen.slice(turnSize(s, pack).take).map((i) => pack[i]));
  seat.turn++;
  seat.since = (seat.since ?? 0) + 1;
  seat.deadline = null;
  seat.selected = [];
  const rest = pack.filter((_, i) => !chosen.includes(i));
  if (!rest.length) return;
  const seats = state.seats.length;
  const to = (at + (state.round.n % 2 ? 1 : -1) + seats) % seats; // the direction turns around every round
  if (s.passing === "together") state.held[to] = rest;
  else state.seats[to].packs.push(rest);
}

/** Fills a choice up with random cards from the pack. */
function fill(s: DraftSettings, pack: number[], chosen: number[], random: () => number) {
  const { take, burn } = turnSize(s, pack);
  const others = shuffle([...pack.keys()].filter((i) => !chosen.includes(i)), random);
  return [...chosen, ...others].slice(0, take + burn);
}

/** Does everything that needs no person: bots, automatic picks, packs with no choice left, new rounds and timers. */
function settle(state: DraftState, s: DraftSettings, players: Player[], now: number, random: () => number): DraftState {
  if (state.pausedAt !== null || eventOn(state)) return state;
  while (!isDone(state) && !eventDue(state, s)) {
    if (state.seats.every((seat) => !seat.packs.length)) {
      if (state.held.length) {
        state.held.forEach((pack, i) => state.seats[i].packs.push(pack));
        state.held = [];
      } else {
        const { extra, packs } = state.unopened.shift()!;
        state.round = { ...state.round, n: state.round.n + 1, extra, size: packs[0].length };
        packs.forEach((pack, i) => state.seats[i].packs.push(pack));
      }
    }
    const at = state.seats.findIndex(({ packs: [pack] }, i) => pack && !waitsForEvent(s, state.seats[i]) && (players[i].bot || players[i].auto || pack.length <= s.take));
    if (at < 0) break;
    const [pack] = state.seats[at].packs;
    const { take, burn } = turnSize(s, pack);
    // shortcut: bots are only for testing, so they take the first card. Rate the cards if people want to play against them.
    takeCards(state, s, at, players[at].bot ? [...pack.keys()].slice(0, take + burn) : fill(s, pack, [], random));
  }
  for (const seat of state.seats) if (s.timer && seat.packs.length && !waitsForEvent(s, seat)) seat.deadline ??= now + s.timer * 1000;
  return state;
}

/** One person's pick. Returns the new state, or why it isn't allowed. */
export function pick(old: DraftState, s: DraftSettings, players: Player[], at: number, turn: number, chosen: number[], now: number, random = Math.random): DraftState | string {
  const [pack] = old.seats[at].packs;
  if (old.pausedAt !== null) return "The draft is paused.";
  if (eventOn(old) || waitsForEvent(s, old.seats[at])) return "Wait for the event first.";
  if (!pack || old.seats[at].turn !== turn) return "That pack has already moved on.";
  const { take, burn } = turnSize(s, pack);
  if (chosen.length !== take + burn || new Set(chosen).size !== chosen.length || chosen.some((i) => !(i in pack))) return "Choose the right number of cards from the pack.";
  const state = structuredClone(old);
  takeCards(state, s, at, chosen);
  return settle(state, s, players, now, random);
}

/** Remembers what someone has selected, in case their time runs out. */
export function select(old: DraftState, s: DraftSettings, at: number, turn: number, chosen: number[]): DraftState {
  const seat = old.seats[at];
  if (seat.turn !== turn || !seat.packs.length) return old;
  const { take, burn } = turnSize(s, seat.packs[0]);
  const selected = [...new Set(chosen)].filter((i) => i in seat.packs[0]).slice(0, take + burn);
  return { ...old, seats: old.seats.with(at, { ...seat, selected }) };
}

/** Picks for everyone whose time is up. */
export function expire(old: DraftState, s: DraftSettings, players: Player[], now: number, random = Math.random): DraftState {
  if (old.pausedAt !== null) return old;
  const late = old.seats.flatMap((seat, i) => (seat.packs.length && seat.deadline !== null && seat.deadline <= now ? [i] : []));
  if (!late.length) return old;
  const state = structuredClone(old);
  for (const at of late) takeCards(state, s, at, fill(s, state.seats[at].packs[0], s.timeout === "selected" ? state.seats[at].selected : [], random));
  return settle(state, s, players, now, random);
}

/** Pauses, or carries on with the time everyone had left. */
export function setPaused(old: DraftState, s: DraftSettings, players: Player[], paused: boolean, now: number, random = Math.random): DraftState {
  if (paused === (old.pausedAt !== null)) return old;
  if (paused) return { ...old, pausedAt: now };
  const waited = now - old.pausedAt!;
  const seats = old.seats.map((seat) => ({ ...seat, deadline: seat.deadline === null ? null : seat.deadline + waited }));
  const event = old.event && { ...old.event, deadline: old.event.deadline + waited };
  return settle(structuredClone({ ...old, seats, event, pausedAt: null }), s, players, now, random);
}

/** Lets automatic picks happen after someone was switched to them. */
export const resettle = (old: DraftState, s: DraftSettings, players: Player[], now: number, random = Math.random) =>
  settle(structuredClone(old), s, players, now, random);

/** When something next happens by itself, or null. */
export function nextDue(state: DraftState): number | null {
  if (eventOn(state)) return state.pausedAt === null ? state.event!.deadline : null;
  const deadlines = state.pausedAt === null ? state.seats.flatMap((s) => (s.packs.length && s.deadline !== null ? [s.deadline] : [])) : [];
  return deadlines.length ? Math.min(...deadlines) : null;
}
