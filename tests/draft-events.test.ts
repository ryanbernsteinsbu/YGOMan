import { expect, test } from "vitest";
import type { Cards, DeckCard } from "@/core/deck-rules";
import { answerEvent, type DraftEvent, eventOptions, eventStep, type EventWorld, expireEvent, runEvents, seeEvent } from "@/core/draft-events";
import { DEFAULTS, type DraftSettings, type DraftState, eventOn, isDone, pick, type Player, setPaused, startDraft } from "@/core/draft-rules";
import { pegasus } from "@/games/ygo/pegasus";

const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
const cube = { main: range(1, 300), extra: range(1001, 80), free: [9000] };
const cards: Cards = Object.fromEntries([...cube.main, ...cube.extra, ...cube.free].map((id) => {
  const type = id > 1000 ? "Monster" : ["Monster", "Monster", "Spell", "Trap"][id % 4];
  return [id, {
    id, name: `Card ${id}`, zone: id > 1000 && id < 9000 ? "extra" : "main", values: type === "Monster" ? { level: id % 12, atk: id * 7 % 3000 } : {},
    traits: { type: [type], archetype: id % 3 ? [`A${id % 20}`] : [], ...(type === "Monster" && { attribute: [["DARK", "LIGHT", "FIRE"][id % 3]] }) },
  } as unknown as DeckCard];
}));
const world = (events: DraftEvent[] = pegasus): EventWorld => ({ events, cards, cube: [...cube.main, ...cube.extra] });
const s = (more: Partial<DraftSettings> = {}): DraftSettings => ({ ...DEFAULTS, packs: 2, packSize: 9, extraPacks: 1, extraPackSize: 6, burn: 1, events: true, eventEvery: 3, mainMin: 1, ...more });
const people = (n: number): Player[] => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));

/** A small repeatable random generator, so a failure can be found again. */
function seeded(seed: number) {
  return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
}

/** Plays a whole draft. `onEvent` runs when an event's results are in. */
function play(n: number, settings: DraftSettings, w: EventWorld, random: () => number, onEvent: (state: DraftState, before: DraftState) => void = () => {}) {
  const players = people(n);
  let state = runEvents(startDraft(settings, players, cube, 0, random), settings, players, w, 0, random);
  let before = state;
  for (let i = 0; !isDone(state); i++) {
    if (i > 20_000) throw new Error("The draft never ends");
    const at = Math.floor(random() * n);
    let next: DraftState | string = state;
    const e = state.event;
    if (e?.phase === "choose") {
      const step = eventStep(e, w, at);
      if (!step) continue;
      const options = eventOptions(e, w, at);
      expect(options.length).toBeGreaterThan(1);
      const keep = step.kind === "cards" ? step.keep : 1;
      next = answerEvent(state, w, at, e.n, e.seats[at].answers.length, options.slice(0, keep), random);
    } else if (e?.phase === "show") next = seeEvent(state, at, e.n);
    else {
      const [pack] = state.seats[at].packs;
      if (!pack || state.seats[at].since! >= settings.eventEvery) continue;
      before = state;
      next = pick(state, settings, players, at, state.seats[at].turn, range(0, Math.min(settings.take + settings.burn, pack.length)), 0, random);
    }
    if (typeof next === "string") throw new Error(next);
    const shown = state.event?.phase === "show" ? state.event.n : 0;
    state = runEvents(next, settings, players, w, 0, random);
    if (state.event?.phase === "show" && state.event.n !== shown) onEvent(state, before);
  }
  return state;
}

test("there are 40 different events", () => {
  expect(new Set(pegasus.map((e) => e.id)).size).toBe(40);
  expect(new Set(pegasus.map((e) => e.name)).size).toBe(40);
});

test.each(pegasus.filter((e) => e.id !== "grave").map((e) => [e.id, e] as const))("%s works for 2, 3 and 8 players", (_, event) => {
  for (const n of [2, 3, 8]) {
    let times = 0;
    const settings = s(n === 8 ? { packs: 1 } : {});
    const end = play(n, settings, world([event]), seeded(n * 7 + 1), (state) => {
      times++;
      const { seats } = state.event!;
      for (const seat of seats) { expect(seat.log.length).toBeGreaterThan(0); expect(seat.late).toBe(false); }
      const targets = seats.flatMap((seat) => seat.target ?? []);
      if (targets.length) expect(targets.toSorted()).toEqual(range(0, n)); // everyone is hit once
      expect(new Set(state.seats.map((x) => x.packs[0]?.length)).size).toBe(1); // packs stay equally big
    });
    expect(times).toBeGreaterThan(0);
    for (const seat of end.seats) for (const id of seat.picked) expect(cards[id]).toBeDefined();
  }
});

test("all events together: each comes once before any comes back", () => {
  const settings = s({ eventEvery: 1, packs: 10, burn: 1 });
  const end = play(3, settings, world(), seeded(5));
  expect(end.pastEvents!.length).toBeGreaterThan(40);
  expect(new Set(end.pastEvents!.slice(0, 39)).size).toBeGreaterThan(37); // some have to wait for packs or destroyed cards
  expect(end.event!.phase).toBe("over");
});

test("events do what they say", () => {
  const one = (id: string, check: (after: DraftState, before: DraftState) => void) =>
    play(3, s({ burn: 0 }), world(pegasus.filter((e) => e.id === id)), seeded(3), check);
  const log = (state: DraftState, at: number) => Object.fromEntries(state.event!.seats[at].log.map((l) => [l.how, l]));
  one("sabotage", (after) => {
    const { target } = after.event!.seats[0];
    const { hit } = log(after, 0);
    expect(hit).toMatchObject({ who: target, ids: { length: 1 } });
    expect(log(after, target!).lostBy).toMatchObject({ who: 0, ids: hit.ids });
  });
  one("theft", (after) => {
    const { target } = after.event!.seats[1];
    const { from } = log(after, 1);
    expect(from.who).toBe(target);
    expect(after.seats[1].picked).toContain(from.ids[0]);
    expect(log(after, target!).lostTo.ids).toEqual(from.ids);
  });
  one("duplicate", (after) => { const [id] = after.event!.seats[2].answers[0]; expect(after.seats[2].picked.filter((x) => x === id).length).toBeGreaterThan(1); });
  one("gift", (after) => { expect(log(after, 1).from).toMatchObject({ who: 0, ids: after.event!.seats[0].answers[0] }); });
  one("sacrifice", (after) => { expect(log(after, 0).lost.ids).toHaveLength(2); expect(log(after, 0).got.ids).toEqual(after.event!.seats[0].answers[0]); });
  one("reunion", (after) => {
    const { answers: [[id]], log: [{ ids }] } = after.event!.seats[0];
    expect(ids).toHaveLength(3);
    for (const x of ids) { expect(cards[x].traits.archetype).toEqual(cards[id].traits.archetype); expect(x).not.toBe(id); }
  });
});

test("wrong, late and repeated choices are refused, and time running out chooses", () => {
  const w = world(pegasus.filter((e) => e.id === "eye"));
  const settings = s({ eventEvery: 1, eventTimer: 15, burn: 0, timer: 60 });
  const players = people(2);
  let state = startDraft(settings, players, cube, 0);
  for (const at of [0, 1]) state = pick(state, settings, players, at, 0, [0], 0) as DraftState;
  state = runEvents(state, settings, players, w, 0);
  expect(state.event).toMatchObject({ phase: "choose", deadline: 15_000 });
  expect(state.seats[0].deadline).toBeNull(); // the pick timer stands still
  const step = state.event!.seats[0].answers.length; // with one opponent, that choice makes itself
  expect(step).toBe(1);
  const [card] = eventOptions(state.event!, w, 0);
  expect(answerEvent(state, w, 0, 1, 0, [card])).toMatch("already");
  expect(answerEvent(state, w, 0, 2, 1, [card])).toMatch("already");
  expect(answerEvent(state, w, 0, 1, 1, [123_456])).toMatch("Choose again");
  expect(answerEvent(state, w, 0, 1, 1, [])).toMatch("Choose again");
  const paused = setPaused(state, settings, players, true, 5_000);
  expect(answerEvent(paused, w, 0, 1, 1, [card])).toMatch("paused");
  expect(expireEvent(paused, w, 1e9)).toBe(paused);
  expect(setPaused(paused, settings, players, false, 25_000).event!.deadline).toBe(35_000);
  expect(expireEvent(state, w, 14_999)).toBe(state);
  const after = runEvents(expireEvent(answerEvent(state, w, 0, 1, 1, [card]) as DraftState, w, 15_000), settings, players, w, 15_000);
  expect(after.event!.seats.map((x) => x.late)).toEqual([false, true]);
  expect(after.event!.seats[0].log[0]).toMatchObject({ how: "copy", ids: [card] });
  const over = runEvents(expireEvent(after, w, 1e6), settings, players, w, 1e6);
  expect(eventOn(over)).toBe(false);
  expect(over.seats[0].deadline).toBe(1e6 + 60_000);
});

test("bots and people who left don't hold events up", () => {
  const players: Player[] = [{ id: "me", name: "Me" }, { id: "bot-1", name: "Bot 1", bot: true }, { id: "b", name: "B", auto: true }];
  const settings = s({ eventEvery: 1, burn: 0 });
  const w = world(pegasus.filter((e) => e.id === "present"));
  let state = runEvents(startDraft(settings, players, cube, 0), settings, players, w, 0);
  state = runEvents(pick(state, settings, players, 0, 0, [0], 0) as DraftState, settings, players, w, 0);
  expect(state.event!.phase).toBe("show");
  state = runEvents(seeEvent(state, 0, 1), settings, players, w, 0);
  expect(state.event!.phase).toBe("over");
  expect(state.seats[0].packs[0]).toHaveLength(5);
});

test("a deck that events made too small is filled up, but never with more than they took", () => {
  const drain: DraftEvent = { id: "drain", name: "Drain", text: "", steps: [], run: (c) => c.destroy(c.random(c.deck().filter((id) => id < 1000), 1)) };
  const settings = s({ burn: 0, mainMin: 18, eventEvery: 4 });
  const end = play(2, settings, world([drain]), seeded(2));
  const lost = end.pastEvents!.length;
  end.seats.forEach((seat, i) => {
    expect(seat.net).toBeGreaterThanOrEqual(-lost);
    expect(seat.picked.filter((id) => cards[id].zone === "main")).toHaveLength(18);
    expect(end.refill![i].length).toBeGreaterThan(0);
  });
  expect(play(2, { ...settings, mainMin: 40 }, world([drain]), seeded(2)).refill!.every((ids, i) => ids.length <= lost && i < 2)).toBe(true);
});
