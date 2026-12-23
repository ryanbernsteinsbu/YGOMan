import { expect, test } from "vitest";
import { announceRule, cubeParts, DEFAULTS, type DraftSettings, type DraftState, expire, isDone, pick, type Player, resettle, select, setPaused, startDraft, whyNotStart } from "@/core/draft-rules";
import { emptyDeck, findProblems, settingsFor, whyNotAdd } from "@/core/deck-rules";
import { getGame } from "@/games";

const people = (n: number): Player[] => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
const cube = { main: range(1, 200), extra: range(1001, 60), free: [9000] };
const s = (more: Partial<DraftSettings> = {}): DraftSettings => ({ ...DEFAULTS, packs: 2, packSize: 5, extraPacks: 1, extraPackSize: 3, ...more });

/** Everyone keeps taking the first cards. Seats take turns in a mixed-up order. */
function playOut(state: DraftState, settings: DraftSettings, players: Player[]) {
  for (let i = 0; !isDone(state); i++) {
    if (i > 5000) throw new Error("The draft never ends");
    const at = (i * 7) % players.length;
    const [pack] = state.seats[at].packs;
    if (!pack) continue;
    const next = pick(state, settings, players, at, state.seats[at].turn, range(0, Math.min(settings.take + settings.burn, pack.length)), 0);
    if (typeof next === "string") throw new Error(next);
    state = next;
  }
  return state;
}

test.each([
  ["normal", {}, 3, 13], ["everyone together", { passing: "together" }, 4, 13], ["two at a time", { take: 2 }, 3, 13],
  ["with cards thrown away", { burn: 1 }, 2, 3 + 3 + 2], ["mixed packs", { extra: "mixed", packs: 4 }, 3, 20], ["no extra packs", { extraPacks: 0 }, 2, 10],
] as [string, Partial<DraftSettings>, number, number][])("a whole draft works: %s", (_, more, n, each) => {
  const settings = s(more);
  const players = people(n);
  const { seats } = playOut(startDraft(settings, players, cube, 0), settings, players);
  const picked = seats.flatMap((seat) => seat.picked.slice(1));
  for (const seat of seats) { expect(seat.picked[0]).toBe(9000); expect(seat.picked).toHaveLength(each + 1); }
  expect(new Set(picked).size).toBe(picked.length); // no card went to two people
});

test("extra deck packs come first, and packs turn around each round", () => {
  const players = people(3);
  let state = startDraft(s(), players, cube, 0);
  expect(state.round).toMatchObject({ n: 1, of: 3, extra: true, size: 3 });
  const [first] = state.seats[0].packs;
  state = pick(state, s(), players, 0, 0, [1], 0) as DraftState;
  expect(state.seats[0]).toMatchObject({ picked: [9000, first[1]], packs: [], turn: 1 });
  expect(state.seats[1].packs[1]).toEqual([first[0], first[2]]);
  for (let hour = 1; state.round.n === 1; hour++) state = expire(state, s(), players, hour * 3_600_000);
  expect(state.round).toMatchObject({ n: 2, extra: false, size: 5 });
  const [second] = state.seats[0].packs;
  state = pick(state, s(), players, 0, state.seats[0].turn, [0], 0) as DraftState;
  expect(state.seats[2].packs[1]).toEqual(second.slice(1));
});

test("packs wait for everyone if the host wants that", () => {
  const settings = s({ passing: "together" });
  let state = pick(startDraft(settings, people(2), cube, 0), settings, people(2), 0, 0, [0], 0) as DraftState;
  expect(state.seats.map((seat) => seat.packs.length)).toEqual([0, 1]);
  state = pick(state, settings, people(2), 1, 0, [0], 0) as DraftState;
  expect(state.seats.map((seat) => seat.packs.length)).toEqual([1, 1]);
});

test("a wrong, late or repeated pick changes nothing", () => {
  const state = startDraft(s(), people(2), cube, 0);
  for (const places of [[], [0, 1], [3], [-1]]) expect(pick(state, s(), people(2), 0, 0, places, 0)).toMatch("right number");
  expect(pick(state, s({ burn: 1 }), people(2), 0, 0, [1, 1], 0)).toMatch("right number");
  const next = pick(state, s(), people(2), 0, 0, [0], 0) as DraftState;
  expect(pick(next, s(), people(2), 0, 0, [0], 0)).toMatch("moved on");
  expect(state.seats[0].picked).toEqual([9000]); // the old state wasn't touched
});

test("time running out picks for you", () => {
  const start = startDraft(s(), people(2), cube, 1000);
  expect(start.seats[0].deadline).toBe(61_000);
  expect(expire(start, s(), people(2), 60_999)).toBe(start);
  const card = start.seats[0].packs[0][2];
  const chosen = select(start, s(), 0, 0, [2, 2, 99]);
  expect(chosen.seats[0].selected).toEqual([2]);
  expect(expire(chosen, s({ timeout: "selected" }), people(2), 61_000, () => 0).seats[0].picked[1]).toBe(card);
  expect(expire(chosen, s({ timeout: "random" }), people(2), 61_000, () => 0).seats[0].picked[1]).not.toBe(card);
  expect(startDraft(s({ timer: 0 }), people(2), cube, 0).seats[0].deadline).toBeNull();
});

test("pausing stops the clock and all picks", () => {
  const start = startDraft(s(), people(2), cube, 0);
  const paused = setPaused(start, s(), people(2), true, 20_000);
  expect(pick(paused, s(), people(2), 0, 0, [0], 20_000)).toMatch("paused");
  expect(expire(paused, s(), people(2), 1e12)).toBe(paused);
  expect(setPaused(paused, s(), people(2), false, 100_000).seats[0].deadline).toBe(140_000);
});

test("bots take the first card, and nobody waits for them", () => {
  const players: Player[] = [{ id: "me", name: "Me" }, { id: "bot-1", name: "Bot 1", bot: true }];
  const state = startDraft(s({ bots: 1 }), players, cube, 0);
  const mine = state.seats[0].packs[0];
  expect(state.seats[1]).toMatchObject({ packs: [], picked: { length: 2 } });
  const next = pick(state, s(), players, 0, 0, [2], 0) as DraftState;
  expect(next.seats[1].picked[2]).toBe(mine[0]);
  // Someone who left is picked for as soon as the host says so.
  expect(isDone(resettle(state, s(), [{ ...players[0], auto: true }, players[1]], 0))).toBe(true);
});

test("a draft needs enough players and cards", () => {
  const size = { main: 225, extra: 50 };
  expect(whyNotStart(DEFAULTS, 5, size)).toBeNull();
  expect(whyNotStart(DEFAULTS, 1, size)).toMatch("at least 2");
  expect(whyNotStart({ ...DEFAULTS, maxPlayers: 4 }, 5, size)).toMatch("the most is 4");
  expect(whyNotStart(DEFAULTS, 6, size)).toMatch("270");
  expect(whyNotStart(DEFAULTS, 5, { main: 225, extra: 49 })).toMatch("extra deck packs");
  expect(whyNotStart({ ...DEFAULTS, extra: "mixed" }, 5, { main: 180, extra: 45 })).toBeNull();
});

test("cubes and drafted decks have no banlist, and their own zones", () => {
  const { deck } = getGame("ygo");
  const doc = { ...emptyDeck(deck), zones: { main: [1, 1, 1, 1], extra: [2], side: [3] }, mainMin: 30 };
  expect(cubeParts(doc, deck)).toEqual({ main: [1, 1, 1, 1], extra: [2], free: [3] });
  const banned = { id: 1, name: "Banned", copyKey: "1", zone: "main", formats: {}, price: null } as never;
  const cards = { 1: banned, 2: banned, 3: banned };
  const settings = settingsFor("cube", deck, doc);
  expect(whyNotAdd(doc, cards, settings, banned, "main")).toBeNull();
  expect(whyNotAdd(doc, cards, settings, banned, "extra")).toMatch("can't go");
  expect(findProblems(doc, cards, settings).messages).toEqual([]);
  expect(findProblems(doc, cards, settingsFor("drafted", deck, doc)).messages).toEqual(["Main deck has 4 cards. It needs at least 30."]);
  expect(settingsFor("deck", deck, doc)).toBe(deck);
});

test("no announced rule comes back before the others were used, nor twice in a row", () => {
  let state = { unopened: [], round: { n: 1, of: 1, extra: false, size: 0 }, seats: [], held: [], pausedAt: null } as unknown as DraftState;
  for (let i = 0; i < 60; i++) state = announceRule(state, DEFAULTS, 6, 0);
  const { past } = state.announced!;
  for (let i = 0; i < 60; i += 6) expect(past.slice(i, i + 6).toSorted()).toEqual([0, 1, 2, 3, 4, 5]);
  expect(past.some((r, i) => i > 0 && r === past[i - 1])).toBe(false);
});
