import { expect, test } from "vitest";
import {
  addAt, addSuggestedFlags, type Cards, change, countTraits, type DeckCard, drawHand, emptyDeck, findProblems, flagStats, move, redo, removeAt, setFlags, sortDeck, start, switchFormat, toggleTag, totalPoints, totalPrice, undo,
  whyNotAdd, whyNotMove,
} from "@/core/deck-rules";
import { deck as game } from "@/games/ygo/deck";

const card = (id: number, name: string, more: Partial<DeckCard> = {}): DeckCard => ({
  id, name, typeLine: "", stats: [], text: "", icons: [], suggestedFlags: [], traits: {}, price: null, copyKey: name, zone: "main", group: "Monster", part: "Effect",
  formats: { tcg: { limit: 3 }, genesys: { limit: 3, points: 30 } }, values: { atk: id * 100 }, ...more,
});
const cards: Cards = {
  1: card(1, "Three"),
  2: card(2, "One", { formats: { tcg: { limit: 1 } } }),
  3: card(3, "Banned", { formats: { tcg: { limit: 0 } } }),
  4: card(4, "Extra", { zone: "extra" }),
  5: card(5, "Three again", { copyKey: "Three" }),
  6: card(6, "Trap", { group: "Trap", part: "Normal" }),
  7: card(7, "Old", { formats: { edison: { limit: 3 } } }),
};
const deck = (zones: Record<string, number[]>, more = {}) => ({ ...emptyDeck(game), ...more, zones: { ...emptyDeck(game).zones, ...zones } });
const add = (doc: ReturnType<typeof deck>, id: number, zone = cards[id].zone!) => whyNotAdd(doc, cards, game, cards[id], zone);

test("copies are limited across all zones, and by shared names", () => {
  expect(add(deck({ main: [1, 1] }), 1)).toBeNull();
  expect(add(deck({ main: [1, 1], side: [1] }), 1)).toContain("allows 3");
  expect(add(deck({ main: [1, 1, 5] }), 1)).toContain("allows 3");
  expect(add(deck({}), 2)).toBeNull();
  expect(add(deck({ side: [2] }), 2)).toContain("allows 1");
  expect(add(deck({}), 3)).toContain("forbidden");
  expect(add(deck({}), 7)).toContain("isn't allowed");
});

test("zones only take their own cards, up to their size", () => {
  expect(add(deck({}), 4, "main")).toContain("main deck");
  expect(add(deck({}), 1, "extra")).toContain("extra deck");
  expect(add(deck({}), 4, "side")).toBeNull();
  expect(add(deck({ main: Array(59).fill(6) }), 1)).toBeNull();
  expect(add(deck({ main: Array(60).fill(6) }), 1)).toContain("full at 60");
  expect(whyNotMove(deck({ side: Array(15).fill(6), main: [1, 1, 1] }), game, cards[1], "side")).toContain("full at 15");
  expect(whyNotMove(deck({ main: [1, 1, 1] }), game, cards[1], "side")).toBeNull(); // moving isn't adding
});

test("Genesys counts points everywhere, warns over the cap, and never blocks on it", () => {
  const doc = deck({ main: [1, 1], side: [1], extra: [4] }, { format: "genesys", pointCap: 100 });
  expect(totalPoints(doc, cards)).toBe(120);
  expect(add(deck({ main: [1, 1], extra: [4, 4] }, { format: "genesys", pointCap: 100 }), 1)).toBeNull();
  expect(add(doc, 1)).toContain("allows 3");
  expect(findProblems(doc, cards, game).messages.join()).toContain("120 points, over the cap of 100");
  expect(findProblems({ ...doc, pointCap: 120 }, cards, game).messages.join()).not.toContain("cap");
});

test("the cost counts every copy in every zone, and says what has no price", () => {
  const priced: Cards = { ...cards, 1: card(1, "A", { price: 1.5 }), 4: card(4, "B", { zone: "extra", price: 10 }) };
  expect(totalPrice(deck({ main: [1, 1, 2], extra: [4], side: [1] }), priced)).toEqual({ cost: 14.5, unknown: 1 });
  expect(totalPrice(deck({}), priced)).toEqual({ cost: 0, unknown: 0 });
});

test("problems name every broken rule and mark the cards", () => {
  const { messages, badCards, badZones } = findProblems(deck({ main: [1, 1, 5, 5, 2, 3, 7] }), cards, game);
  expect([...badCards].sort()).toEqual([1, 3, 5, 7]);
  expect([...badZones]).toEqual(["main"]);
  expect(messages).toContain("Main deck has 7 cards. It needs at least 40.");
  expect(findProblems(deck({ main: Array(61).fill(1) }), cards, game).messages.join()).toContain("at most 60");
  const legal = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i, card(i, `Card ${i}`)]));
  expect(findProblems(deck({ main: Object.keys(legal).map(Number) }), legal, game).messages).toEqual([]);
});

test("suggested flags only fill cards without any", () => {
  const known: Cards = { ...cards, 1: card(1, "A", { suggestedFlags: ["Draw"] }), 2: card(2, "B", { suggestedFlags: ["Brick"] }) };
  const doc = deck({ main: [1, 1, 2, 6] }, { flags: { 2: ["Mine"] } });
  const first = addSuggestedFlags(doc, known);
  expect(first).toMatchObject({ added: 1, doc: { flags: { 1: ["Draw"], 2: ["Mine"] } } });
  expect(first.doc.flags[6]).toBeUndefined();
  expect(addSuggestedFlags(first.doc, known)).toEqual({ added: 0, doc: first.doc });
});

test("moving puts a card exactly where it was dropped", () => {
  const doc = deck({ main: [1, 2, 6] });
  const at = (from: number, to: number) => move(doc, { zone: "main", index: from }, { zone: "main", index: to }).zones.main;
  expect(at(0, 2)).toEqual([2, 1, 6]);
  expect(at(0, 3)).toEqual([2, 6, 1]);
  expect(at(2, 0)).toEqual([6, 1, 2]);
  expect(at(1, 1)).toEqual([1, 2, 6]);
  expect(move(doc, { zone: "main", index: 1 }, { zone: "side", index: 0 }).zones).toMatchObject({ main: [1, 6], side: [2] });
  expect(doc.zones.main).toEqual([1, 2, 6]);
});

test("undo and redo step through changes, and a new change drops the redo", () => {
  let h = start(deck({}));
  h = change(h, addAt(h.now, 1, "main"));
  h = change(h, addAt(h.now, 2, "main", 0));
  h = change(h, removeAt(h.now, { zone: "main", index: 1 }));
  expect(h.now.zones.main).toEqual([2]);
  h = undo(h);
  expect(h.now.zones.main).toEqual([2, 1]);
  h = undo(undo(undo(h)));
  expect(h.now.zones.main).toEqual([]);
  h = redo(h);
  expect(h.now.zones.main).toEqual([1]);
  h = change(h, setFlags(h.now, 1, ["Brick"]));
  expect(redo(h)).toBe(h);
  for (let i = 0; i < 400; i++) h = change(h, addAt(h.now, 1, "main"));
  expect(h.past).toHaveLength(300);
});

test("switching format swaps cards, keeps their flags, and sets the point cap", () => {
  const doc = switchFormat(deck({ main: [1, 2], side: [1] }, { flags: { 1: ["Brick"] } }), game, "genesys", { 1: 7 });
  expect(doc).toMatchObject({ format: "genesys", pointCap: 100, zones: { main: [7, 2], side: [7] }, flags: { 7: ["Brick"] } });
});

test("sorting orders each zone and loses nothing", () => {
  const doc = deck({ main: [6, 1, 2], side: [2, 6] });
  expect(sortDeck(doc, cards, game, "type").zones).toMatchObject({ main: [2, 1, 6], side: [2, 6] });
  expect(sortDeck(doc, cards, game, "name").zones.main).toEqual([2, 1, 6]);
  expect(sortDeck(doc, cards, game, "atk").zones.main).toEqual([6, 2, 1]);
});

test("a test hand takes real cards without repeating one", () => {
  expect(drawHand([1, 2, 3, 4, 5, 6], 5, () => 0)).toEqual([1, 2, 3, 4, 5]);
  expect(drawHand([1, 2], 5)).toHaveLength(2);
  const pile = Array.from({ length: 40 }, (_, i) => i);
  for (let i = 0; i < 50; i++) expect(new Set(drawHand(pile, 5)).size).toBe(5);
});

test("choosing a tag drops the ones no card has with it", () => {
  const combos = [["Link", "Effect"], ["Synchro", "Effect"], ["Synchro", "Tuner", "Effect"], ["Fusion", "Tuner"], ["Normal"]];
  expect(toggleTag(["Link"], "Synchro", combos)).toEqual(["Synchro"]);
  expect(toggleTag(["Effect", "Link"], "Synchro", combos)).toEqual(["Effect", "Synchro"]);
  expect(toggleTag(["Synchro"], "Tuner", combos)).toEqual(["Synchro", "Tuner"]);
  // Each pair exists here, but not all three together. The latest choices win.
  expect(toggleTag(["Effect", "Tuner"], "Fusion", combos)).toEqual(["Tuner", "Fusion"]);
  expect(toggleTag(["Effect", "Tuner"], "Tuner", combos)).toEqual(["Effect"]);
});

test("flag shares and averages in an opening hand", () => {
  const flags = { 1: ["Starter", "Draw"], 2: ["Draw"] };
  expect(flagStats([1, 1, 2, 3, 3, 3, 3, 3, 3, 3], flags, 5)).toEqual([
    { flag: "Draw", count: 3, share: 0.3, drawn: 1.5 }, { flag: "Starter", count: 2, share: 0.2, drawn: 1 },
  ]);
  expect(flagStats([1, 2], flags, 5)[0].drawn).toBe(2); // a deck smaller than a hand
  expect(flagStats([], flags, 5)).toEqual([]);
});

test("traits count per card, and the biggest keep their colour", () => {
  const known: Cards = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [i, card(i, `${i}`, { traits: i === 10 ? {} : { kin: i ? [`k${i}`] : ["k1", "k9"] } })]));
  expect(countTraits([1, 10, 0], known, "kin")).toEqual({ of: 2, values: [{ name: "k1", count: 2, slot: 0 }, { name: "k9", count: 1, slot: 1 }] });
  const eight = [1, 2, 3, 4, 5, 6, 7, 8];
  const slot = (ids: number[], name: string) => countTraits(ids, known, "kin").values.find((v) => v.name === name)?.slot;
  expect(slot([...eight, 9], "k9")).toBeNull();
  expect(slot([...eight, 9, 9], "k9")).toBe(7); // takes over from k8, the last of the ones with 1
  expect(slot([...eight, 9, 9], "k1")).toBe(0);
});
