import type { Cards, DeckCard } from "./deck-rules";
import {
  type DraftSettings, type DraftState, eventDue, eventOn, type EventState, isDone, type Player, resettle, shuffle,
} from "./draft-rules";

// Sudden events in the middle of a draft. This file runs them; which ones exist is up to the game.

export const CHOOSE_MS = 15_000;
const SHOW_MS = 12_000;

type Test = (card: DeckCard) => boolean;
/** Everything a person has to do in an event is one of these three. */
export type Step = { ask?: string | ((c: Seat) => string) } & (
  /** One card from their own deck. If none passes the test, any card will do. */
  | { kind: "own"; only?: (card: DeckCard, c: Seat) => boolean }
  /** An opponent. Nobody can be chosen twice in one event, so it can't all land on one person. */
  | { kind: "player" }
  /** `keep` of the cards shown. */
  | { kind: "cards"; keep: number; show: (c: Seat, answers: number[][]) => number[] }
);
export interface DraftEvent {
  id: string;
  name: string;
  /** What happens, in words everyone can read in a few seconds. */
  text: string;
  steps: Step[];
  /** Left out if it always works. */
  when?: (c: Seat) => boolean;
  /** Runs for every seat before `run` does for any, for cards that mustn't be hit by someone else's bad luck first. */
  first?: (c: Seat, answers: number[][]) => void;
  run?: (c: Seat, answers: number[][]) => void;
}
export interface EventWorld { events: DraftEvent[]; cards: Cards; /** Every card in the cube's packs. */ cube: number[] }

/** What an event can see and do from one player's place. Cards someone receives join their deck after everyone's turn. */
export interface Seat {
  me: number; left: number; right: number; players: number;
  /** Between 0 and 1, and the same for everyone in this event. */
  roll: number;
  cards: Cards;
  deck(seat?: number): number[];
  pack(seat?: number): number[];
  grave: number[];
  /** How many different cards in the cube pass a test. */
  count(test: Test): number;
  random(ids: number[], n: number): number[];
  /** Random cards from the cube nobody else is shown. Cards outside all packs go first; then come copies. */
  draw(n: number, test?: Test): number[];
  dig(n: number): number[];
  get(ids: number[], to?: number): void;
  copy(ids: number[], of: number, to?: number): void;
  destroy(ids: number[], from?: number): void;
  move(ids: number[], from: number, to: number): void;
  takeFromPack(ids: number[], seat: number): void;
  addToPack(ids: number[]): void;
}

const without = (ids: number[], id: number) => { const i = ids.indexOf(id); if (i >= 0) ids.splice(i, 1); return i >= 0; };

function table(state: DraftState, e: EventState, w: EventWorld, random: () => number) {
  const { seats } = state;
  const arriving: number[][] = seats.map(() => []);
  const log = (seat: number, how: EventState["seats"][number]["log"][number]["how"], ids: number[], who?: number) => { if (ids.length) e.seats[seat].log.push({ how, ids, ...(who !== undefined && { who }) }); };
  const sample = (ids: number[], n: number) => shuffle(ids, random).slice(0, n);
  const fromCube = (id: number) => { if (!without(state.reserve ?? [], id)) without(state.grave ?? [], id); };
  const seat = (me: number): Seat => ({
    me, left: (me + 1) % seats.length, right: (me + seats.length - 1) % seats.length, players: seats.length, roll: e.roll, cards: w.cards,
    deck: (at = me) => [...seats[at].picked],
    pack: (at = me) => [...(seats[at].packs[0] ?? [])],
    grave: state.grave ?? [],
    count: (test) => new Set(w.cube.filter((id) => test(w.cards[id]))).size,
    random: sample,
    draw(n, test = () => true) {
      const found: number[] = [];
      const add = (ids: number[]) => { for (const id of shuffle(ids, random)) if (found.length < n && !found.includes(id) && test(w.cards[id])) found.push(id); };
      const fresh = (ids: number[]) => ids.filter((id) => !e.shown.includes(id));
      add(fresh(state.reserve ?? [])); add(fresh(w.cube)); add(w.cube);
      e.shown.push(...found);
      return found;
    },
    dig(n) { const found = sample([...new Set(state.grave)].filter((id) => !e.shown.includes(id)), n); e.shown.push(...found); return found; },
    get(ids, to = me) { ids.forEach(fromCube); arriving[to].push(...ids); log(to, "got", ids); },
    copy(ids, of, to = me) { arriving[to].push(...ids); log(to, "copy", ids, of); },
    destroy(ids, from = me) {
      const gone = ids.filter((id) => without(seats[from].picked, id));
      state.grave?.push(...gone);
      if (from === me) { log(me, "lost", gone); return; }
      log(from, "lostBy", gone, me); log(me, "hit", gone, from);
    },
    move(ids, from, to) {
      const gone = ids.filter((id) => without(seats[from].picked, id));
      arriving[to].push(...gone);
      log(from, "lostTo", gone, to); log(to, "from", gone, from);
    },
    takeFromPack(ids, at) { const taken = ids.filter((id) => without(seats[at].packs[0] ?? [], id)); arriving[me].push(...taken); log(me, "pack", taken, at); },
    addToPack(ids) { ids.forEach(fromCube); seats[me].packs[0].push(...ids); log(me, "inPack", ids); },
  });
  return { seat, arrive: () => arriving.forEach((ids, i) => { seats[i].picked.push(...ids); }) };
}

const eventOf = (e: EventState, w: EventWorld) => w.events.find((x) => x.id === e.id)!;

/** Whether everyone in `open` can still get a different target that isn't themselves. */
function canPair(open: number[], free: number[]): boolean {
  if (!open.length) return true;
  const [one, ...others] = open;
  return free.some((t) => t !== one && canPair(others, free.filter((x) => x !== t)));
}

/** What a player can choose from right now: cards, or seats when choosing an opponent. */
export function eventOptions(e: EventState, w: EventWorld, at: number): number[] {
  const { steps } = eventOf(e, w);
  const n = e.seats[at].answers.length;
  if (steps[n]?.kind !== "player") return e.seats[at].options;
  const taken = e.seats.flatMap((s) => s.answers[n] ?? []);
  const free = e.seats.map((_, i) => i).filter((i) => !taken.includes(i));
  const open = e.seats.map((_, i) => i).filter((i) => i !== at && !e.seats[i].answers[n]);
  return free.filter((t) => t !== at && canPair(open, free.filter((x) => x !== t)));
}

export const eventStep = (e: EventState, w: EventWorld, at: number): Step | null => eventOf(e, w).steps[e.seats[at].answers.length] ?? null;
const keep = (step: Step) => (step.kind === "cards" ? step.keep : 1);

/** Prepares a player's next choice. A choice with nothing to choose makes itself. */
function nextStep(e: EventState, w: EventWorld, at: number, seat: (at: number) => Seat) {
  const me = e.seats[at];
  for (let step = eventStep(e, w, at); step; step = eventStep(e, w, at)) {
    const c = seat(at);
    const own = [...new Set(c.deck())];
    const fitting = step.kind === "own" && step.only ? own.filter((id) => step.only!(w.cards[id], c)) : own;
    me.options = step.kind === "own" ? (fitting.length ? fitting : own) : step.kind === "cards" ? step.show(c, me.answers) : [];
    me.ask = typeof step.ask === "function" ? step.ask(c) : step.ask ?? null;
    const options = eventOptions(e, w, at);
    if (options.length > keep(step)) return;
    me.answers.push(options);
  }
  me.options = [];
}

/** Records an answer. If that leaves others only one opponent to choose, they get that one. */
function record(e: EventState, w: EventWorld, at: number, answer: number[], seat: (at: number) => Seat) {
  e.seats[at].answers.push(answer);
  nextStep(e, w, at, seat);
  for (let i = 0; i < e.seats.length; i++) {
    if (eventStep(e, w, i)?.kind !== "player" || eventOptions(e, w, i).length > 1) continue;
    nextStep(e, w, i, seat);
    i = -1; // which may leave someone else only one
  }
}

/** One person's choice, as values from their options. Returns why it isn't allowed, if so. */
export function answerEvent(old: DraftState, w: EventWorld, at: number, n: number, step: number, chosen: number[], random = Math.random): DraftState | string {
  const now = old.event;
  if (old.pausedAt !== null) return "The draft is paused.";
  if (now?.phase !== "choose" || now.n !== n || now.seats[at].answers.length !== step) return "That choice has already been made.";
  const left = [...eventOptions(now, w, at)];
  if (chosen.length !== keep(eventStep(now, w, at)!) || !chosen.every((id) => without(left, id))) return "Someone was faster, or that can't be chosen. Choose again.";
  const state = structuredClone(old);
  record(state.event!, w, at, chosen, table(state, state.event!, w, random).seat);
  return state;
}

function chooseRandomly(state: DraftState, w: EventWorld, at: number, random: () => number) {
  const e = state.event!;
  const { seat } = table(state, e, w, random);
  for (let step = eventStep(e, w, at); step; step = eventStep(e, w, at)) {
    record(e, w, at, shuffle(eventOptions(e, w, at), random).slice(0, keep(step)), seat);
  }
}

export function seeEvent(old: DraftState, at: number, n: number): DraftState {
  if (old.event?.phase !== "show" || old.event.n !== n) return old;
  const state = structuredClone(old);
  state.event!.seats[at].seen = true;
  return state;
}

/** Makes the choices of everyone whose time is up, or stops showing the results. */
export function expireEvent(old: DraftState, w: EventWorld, now: number, random = Math.random): DraftState {
  if (!eventOn(old) || old.pausedAt !== null || old.event!.deadline > now) return old;
  const state = structuredClone(old);
  const e = state.event!;
  e.seats.forEach((s, at) => {
    if (e.phase === "show") { s.seen = true; return; }
    if (!eventStep(e, w, at)) return;
    s.late = true;
    chooseRandomly(state, w, at, random);
  });
  return state;
}

function begin(state: DraftState, w: EventWorld, now: number, random: () => number) {
  const past = state.pastEvents ?? [];
  const e: EventState = {
    id: "", n: past.length + 1, phase: "choose", deadline: now + CHOOSE_MS, roll: random(), shown: [],
    seats: state.seats.map(() => ({ answers: [], options: [], ask: null, late: false, seen: false, log: [] })),
  };
  const { seat } = table(state, e, w, random);
  // None comes back before all the others that work here have been used.
  const works = w.events.filter((x) => x.when?.(seat(0)) ?? true);
  const least = Math.min(...works.map((x) => past.filter((id) => id === x.id).length));
  const [next] = shuffle(works.filter((x) => past.filter((id) => id === x.id).length === least), random);
  for (const s of state.seats) s.since = 0;
  if (!next) return;
  e.id = next.id;
  state.event = e;
  state.pastEvents = [...past, next.id];
  state.seats.forEach((_, at) => nextStep(e, w, at, seat));
}

function resolve(state: DraftState, w: EventWorld, now: number, random: () => number) {
  const e = state.event!;
  const { steps, first, run } = eventOf(e, w);
  const { seat, arrive } = table(state, e, w, random);
  const had = state.seats.map((s) => s.picked.length);
  const pack = state.seats[0].packs[0]?.length ?? 0;
  const target = steps.findIndex((s) => s.kind === "player");
  if (target >= 0) for (const s of e.seats) s.target = s.answers[target][0];
  for (const work of [first, run]) if (work) e.seats.forEach((s, at) => work(seat(at), s.answers));
  arrive();
  state.seats.forEach((s, i) => { s.net = (s.net ?? 0) + s.picked.length - had[i]; });
  state.round.size += (state.seats[0].packs[0]?.length ?? 0) - pack; // events change every pack alike
  e.phase = "show";
  e.deadline = now + SHOW_MS;
}

/** Cards for whoever has too small a deck because of events, but never more than events took. */
function refill(state: DraftState, s: DraftSettings, w: EventWorld, random: () => number) {
  const e = { shown: [] as number[], roll: 0, seats: [] as EventState["seats"] } as EventState;
  const { seat } = table(state, e, w, random);
  const main = (card: DeckCard) => card.zone === w.cards[w.cube[0]]?.zone;
  state.refill = state.seats.map((x, at) => {
    const missing = Math.min(s.mainMin - x.picked.filter((id) => main(w.cards[id])).length, -(x.net ?? 0));
    const ids = missing > 0 ? seat(at).draw(missing, main) : [];
    x.picked.push(...ids);
    return ids;
  });
}

/** Whether there is something for `runEvents` to do, which needs the cube's cards loaded. */
export const needsEvents = (state: DraftState, s: DraftSettings) => s.events && (eventOn(state) || eventDue(state, s) || (isDone(state) && !state.refill));

/** Carries events on as far as they go without anyone: starting, bots choosing, results, and back to the draft. */
export function runEvents(old: DraftState, s: DraftSettings, players: Player[], w: EventWorld, now: number, random = Math.random): DraftState {
  let state = structuredClone(old);
  while (state.pausedAt === null && needsEvents(state, s)) {
    const e = state.event;
    const away = (at: number) => players[at].bot || players[at].auto;
    if (e?.phase === "choose") {
      e.seats.forEach((_, at) => { if (away(at)) chooseRandomly(state, w, at, random); });
      if (e.seats.some((_, at) => eventStep(e, w, at))) break;
      resolve(state, w, now, random);
    } else if (e?.phase === "show") {
      if (!e.seats.every((x, at) => x.seen || away(at))) break;
      e.phase = "over";
      state = resettle(state, s, players, now, random);
    } else if (isDone(state)) refill(state, s, w, random);
    else {
      begin(state, w, now, random);
      if (!eventOn(state)) state = resettle(state, s, players, now, random);
    }
  }
  return state;
}
