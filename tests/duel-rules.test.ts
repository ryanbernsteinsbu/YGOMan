import { expect, test } from "vitest";
import { boardFor, canSee, type DuelMove, type DuelState, duelView, firstAlike, keyOf, playDuel, type Seat, slotKeys, startDuel } from "@/core/duel-rules";
import { flightsBetween } from "@/app/duel/[token]/flights";
import { getGame } from "@/games";

const board = getGame("ygo").duel!;
const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);
const deck = (from: number) => ({ main: range(from, 40), extra: range(from + 500, 15) });
/** A small repeatable random generator, so a failure can be found again. */
function seeded(seed: number) {
  return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
}
/** A game under way: player 0 has cards 1 to 40 and 501 to 515, player 1 has 1001 to 1040 and 1501 to 1515. */
function game(alone = false) {
  let s = startDuel(board, [deck(1), alone ? { main: [], extra: [] } : deck(1001)], 0, 0, seeded(4));
  const act = (seat: Seat, move: DuelMove) => { s = playDuel(s, board, seat, move, seeded(s.logged + 1)); return s; };
  act(0, { do: "first", first: true });
  return { act, get s() { return s; }, at: (key: string) => s.zones[key] ?? [], hand: (seat: Seat, i = 0) => s.zones[keyOf(seat, "hand")][i].uid, last: () => s.log.at(-1)! };
}
const play = (name: string) => board.plays.findIndex((p) => p.name === name);
const total = (s: DuelState) => Object.values(s.zones).flat().filter((c) => !c.token).length;

test("a stacked deck starts with its first 5 cards in hand, and the rest is shuffled", () => {
  const start = startDuel(board, [{ ...deck(1), stacked: true }, deck(1001)], 0, 0, seeded(4));
  const s = playDuel(start, board, 0, { do: "first", first: true });
  const ids = (key: string) => s.zones[key].map((c) => c.id);
  expect(ids("0:hand").sort((a, b) => a - b)).toEqual(range(1, 5));
  expect(ids("0:deck")).not.toEqual(range(6, 35));
  expect(ids("0:deck").sort((a, b) => a - b)).toEqual(range(6, 35));
  expect(new Set(Object.values(s.zones).flat().map((c) => c.uid)).size).toBe(110);
});

test("a game starts with 5 cards each, after the winner of the toss has chosen", () => {
  const start = startDuel(board, [deck(1), deck(1001)], 1);
  expect(start.zones["0:hand"]).toEqual([]);
  expect(() => playDuel(start, board, 1, { do: "draw", n: 1 })).toThrow("who goes first");
  expect(() => playDuel(start, board, 0, { do: "first", first: true })).toThrow("opponent chooses");
  const s = playDuel(start, board, 1, { do: "first", first: false });
  expect(s).toMatchObject({ active: 0, turn: 1, life: [8000, 8000] });
  expect([s.zones["0:hand"].length, s.zones["1:hand"].length, s.zones["0:deck"].length, s.zones["1:extra"].length]).toEqual([5, 5, 35, 15]);
});

test("dice decide who chooses, and equal numbers are rolled again", () => {
  const numbers = [0.5, 0.5, 0.1, 0.9]; // 4 and 4, then 1 and 6
  const s = startDuel(board, [deck(1), deck(1001)], null, 0, () => numbers.shift() ?? 0.3);
  expect(s).toMatchObject({ chooser: 1, active: 1, turn: 0, rolls: [[4, 4], [1, 6]] });
  expect(s.log.map((l) => [l.by, l.text.at(-1)])).toEqual([[0, "4"], [1, "4"], [0, "1"], [1, "6"]]);
  expect(startDuel(board, [deck(1), deck(1001)], 0).rolls).toBeUndefined(); // whoever lost the last game chooses
});

test("a normal turn: draw, summon, set, attack, life points, end turn", () => {
  const g = game();
  g.act(0, { do: "draw", n: 1 });
  expect(g.at("0:hand")).toHaveLength(6);
  const [monster, trap] = [g.hand(0, 0), g.hand(0, 1)];
  g.act(0, { do: "play", uid: monster, play: play("Normal Summon"), to: "0:m3" });
  g.act(0, { do: "play", uid: trap, play: board.plays.findLastIndex((p) => p.name === "Set" && p.slots.includes("spell")), to: "0:s3" });
  expect(g.at("0:m3")[0]).toMatchObject({ up: true, turned: false });
  expect(g.at("0:s3")[0]).toMatchObject({ up: false, turned: false });
  expect(() => g.act(1, { do: "end" })).toThrow("isn't your turn");
  g.act(0, { do: "phase", phase: 3 });
  g.act(0, { do: "attack", uid: monster, target: null });
  expect(g.last().effect).toEqual({ do: "attack", at: "0:m3", to: null });
  g.act(1, { do: "life", seat: 1, by: -1800 });
  expect(g.s.life).toEqual([8000, 6200]);
  g.act(0, { do: "end" });
  expect(g.s).toMatchObject({ active: 1, turn: 2, phase: 0, started: false });
  g.act(1, { do: "life", seat: 0, by: -99_999 });
  expect(g.s.life[0]).toBe(0);
});

test("materials go under a monster, move with it, and go to their owners' graveyards when it leaves", () => {
  const g = game();
  const [a, b, c] = [g.hand(0, 0), g.hand(0, 1), g.hand(0, 2)];
  g.act(0, { do: "move", uids: [a], to: "0:m1" });
  g.act(0, { do: "move", uids: [b], to: "0:m2" });
  expect(() => g.act(0, { do: "move", uids: [b], to: "0:m1" })).toThrow("taken");
  g.act(0, { do: "move", uids: [b], to: "0:m1", at: "under" });
  const xyz = g.at("0:extra")[0].uid;
  g.act(0, { do: "play", uid: xyz, play: play("Special Summon in ATK"), to: "0:m1", at: "over" });
  g.act(0, { do: "move", uids: [c], to: "0:m1", at: "under" });
  expect(g.at("0:m1").map((x) => x.uid)).toEqual([xyz, a, b, c]);
  g.act(0, { do: "move", uids: [a], to: "grave" }); // detached
  g.act(0, { do: "move", uids: [xyz], to: "e1" });
  expect(g.at("e1").map((x) => x.uid)).toEqual([xyz, b, c]);
  g.act(0, { do: "move", uids: [xyz], to: "1:m2" }); // the opponent takes control
  expect(g.at("1:m2").every((x) => x.by === 1 && x.owner === 0)).toBe(true);
  g.act(1, { do: "move", uids: [xyz], to: "hand" }); // which for an extra deck card is the extra deck
  expect(g.at("0:extra")).toHaveLength(15);
  expect(g.at("0:grave").map((x) => x.uid).sort()).toEqual([a, b, c].sort());
  expect(total(g.s)).toBe(110);
});

test("nobody is told what they may not know", () => {
  const g = game();
  const view = (seats: Seat[]) => duelView(g.s, seats, 0);
  const ids = (seats: Seat[]) => JSON.stringify(view(seats)).match(/"ids?":\[?(\d+)/g)?.map((x) => Number(x.match(/\d+/)![0])) ?? [];
  g.act(0, { do: "draw", n: 2 });
  g.act(0, { do: "move", uids: [g.hand(0)], to: "0:s1", up: false });
  g.act(0, { do: "move", uids: [g.hand(0)], to: "banished", up: false });
  g.act(0, { do: "look", n: null });
  g.act(1, { do: "target", uid: g.hand(0) });
  expect(ids([1]).every((id) => id > 1000)).toBe(true);
  expect(ids([])).toEqual([]);
  expect(view([1]).zones["0:deck"]).toEqual({ count: 33, cards: [] });
  expect(view([1]).zones["0:hand"].cards.every((c) => c.id === null)).toBe(true);
  expect(view([0]).zones["0:deck"].cards).toHaveLength(33);
  expect(view([0]).zones["0:s1"].cards[0].id).toBeGreaterThan(0);
  expect(view([1]).log.find((l) => l.text === "draws %")).toMatchObject({ count: 2 });
  expect(view([0]).log.find((l) => l.text === "draws %")!.ids).toHaveLength(2);
  // Looking stops at the top cards, and follows them when they move.
  g.act(0, { do: "unlook", shuffle: false });
  g.act(0, { do: "look", n: 3 });
  const [first, second] = g.at("0:deck");
  g.act(0, { do: "move", uids: [first.uid], to: "hand", show: true });
  expect(g.last().ids).toEqual([first.id]);
  expect(g.s.shown).toMatchObject({ by: 0, ids: [first.id] });
  g.act(0, { do: "move", uids: [second.uid], to: "deck", at: "bottom" });
  expect(view([0]).zones["0:deck"].cards.map((c) => c.uid)).toEqual([g.at("0:deck")[0].uid, second.uid]);
  expect(() => g.act(0, { do: "move", uids: [g.at("0:deck")[5].uid], to: "hand" })).toThrow("Look through");
  g.act(0, { do: "unlook", shuffle: true });
  expect(g.at("0:deck").some((c) => c.uid === second.uid)).toBe(false); // new numbers, so it can't be followed
  expect(canSee(g.s, "0:deck", 0, 0)).toBe(false);
});

test("players only move their own cards, and only what is possible", () => {
  const g = game();
  g.act(1, { do: "move", uids: [g.hand(1)], to: "1:m3" });
  const theirs = g.at("1:m3")[0].uid;
  expect(() => g.act(0, { do: "move", uids: [theirs], to: "grave" })).toThrow("opponent's");
  expect(() => g.act(0, { do: "move", uids: [g.hand(0)], to: "1:m3", at: "over" })).toThrow("taken");
  expect(() => g.act(0, { do: "move", uids: [g.hand(0)], to: "0:nowhere" })).toThrow("doesn't exist");
  expect(() => g.act(0, { do: "move", uids: [g.hand(0)], to: "0:grave" })).toThrow("doesn't exist");
  expect(() => g.act(0, { do: "play", uid: g.hand(0), play: 0, to: "0:s3" })).toThrow("can't go there");
  expect(() => g.act(0, { do: "draw", n: 36 })).toThrow("only 35");
  expect(() => g.act(0, { do: "move", uids: [999_999], to: "grave" })).toThrow("isn't there");
});

test("tokens, counters, stats, positions and targets", () => {
  const g = game();
  g.act(0, { do: "token", id: 7, to: "1:m5", turned: true, stats: [0, 1000] });
  const token = g.at("1:m5")[0].uid;
  expect(g.at("1:m5")[0]).toMatchObject({ by: 1, turned: true, token: true });
  g.act(1, { do: "counter", uid: token, by: 3 });
  g.act(1, { do: "counter", uid: token, by: -5 });
  g.act(1, { do: "stats", uid: token, stats: [500, null] });
  g.act(1, { do: "pose", uid: token, turned: false });
  g.act(0, { do: "target", uid: token });
  expect(g.at("1:m5")[0]).toMatchObject({ counters: 0, stats: [500, null], turned: false });
  expect(g.last().effect).toEqual({ do: "target", at: "1:m5", uids: [token] });
  g.act(1, { do: "move", uids: [token], to: "grave" });
  expect(g.at("1:grave")).toEqual([]);
  g.act(0, { do: "random", seat: 1, pile: "hand", n: 1 });
  // Whoever has the hand is told which card it was; the one who picked it isn't.
  expect(duelView(g.s, [1], 0).log.at(-1)!.ids).toHaveLength(1);
  expect(duelView(g.s, [0], 0).log.at(-1)).toMatchObject({ count: 1, effect: { at: "1:hand", uids: [expect.any(Number)] } });
  expect(duelView(g.s, [0], 0).log.at(-1)!.ids).toBeUndefined();
  g.act(0, { do: "random", seat: 0, pile: "extra", n: 6, to: "banished", up: false });
  expect(g.at("0:banished").every((c) => !c.up)).toBe(true);
  expect(g.last().only).toBe(0);
});

test("a turn is started after the other player has ended theirs, and draws a card", () => {
  const g = game();
  expect(() => g.act(1, { do: "start" })).toThrow("isn't your turn");
  expect(() => g.act(0, { do: "start" })).toThrow("already started"); // the first turn starts by itself
  g.act(0, { do: "end" });
  g.act(1, { do: "start" });
  expect(g.at("1:hand")).toHaveLength(6);
  expect(g.last()).toMatchObject({ text: "starts turn 2 and draws %", only: 1, effect: { do: "draw" } });

  const old = boardFor(board, ["edison", "goat"]);
  expect(old.slots.some((slot) => slot.shared)).toBe(false);
  expect(boardFor(board, ["edison", "tcg"])).toBe(board);
  const first = playDuel(startDuel(old, [deck(1), deck(1001)], 0), old, 0, { do: "first", first: true });
  expect([first.zones["0:hand"].length, first.zones["1:hand"].length]).toEqual([6, 5]); // they drew on the first turn
  expect(() => playDuel(first, old, 0, { do: "move", uids: [first.zones["0:hand"][0].uid], to: "e1" })).toThrow("doesn't exist");
  const empty = { ...g.act(1, { do: "end" }), zones: { ...g.s.zones, "0:deck": [] } };
  expect(playDuel(empty, board, 0, { do: "start" })).toMatchObject({ started: true }); // nobody gets stuck
});

test("declaring an effect tells everyone which card and where, and changes nothing", () => {
  const g = game();
  const { uid, id } = g.at("0:hand")[0];
  const zones = structuredClone(g.s.zones);
  for (let i = 0; i < 2; i++) g.act(0, { do: "effect", uid });
  expect(duelView(g.s, [1], 0).log.slice(-2)).toMatchObject([0, 1].map(() => ({ ids: [id], effect: { do: "effect", at: "0:hand" } })));
  expect(g.s).toMatchObject({ zones, shown: null });
  expect(() => g.act(1, { do: "effect", uid })).toThrow("opponent's");
});

test("shuffling a hand again and again leaves one line in the log", () => {
  const g = game();
  const before = g.s.log.length;
  for (let i = 0; i < 5; i++) g.act(1, { do: "shuffle", pile: "hand" });
  expect(g.s.log).toHaveLength(before + 1);
  expect(g.last().effect).toEqual({ do: "shuffle", at: "1:hand" });
});

test("testing alone: every turn is yours", () => {
  const g = game(true);
  g.act(0, { do: "end" });
  expect(g.s).toMatchObject({ active: 0, turn: 2 });
});

test("thousands of random moves never lose or copy a card", () => {
  const random = seeded(9);
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  let s = playDuel(startDuel(board, [deck(1), deck(1001)], 0, 0, random), board, 0, { do: "first", first: true }, random);
  let done = 0;
  for (let i = 0; i < 3000; i++) {
    const seat = pick([0, 1] as Seat[]);
    const uids = Object.values(s.zones).flat().filter((c) => c.by === seat).map((c) => c.uid);
    const places = ["hand", "deck", "extra", "grave", "banished", ...slotKeys(board, seat, true).map((x) => x.key)];
    const move: DuelMove = pick<() => DuelMove>([
      () => ({ do: "move", uids: [pick(uids)], to: pick(places), at: pick(["top", "bottom", "shuffle", "over", "under", undefined]), up: pick([true, false, undefined]) }),
      () => ({ do: "move", uids: [pick(uids), pick(uids)], to: pick(places), at: "shuffle" }),
      () => ({ do: "pose", uid: pick(uids), up: pick([true, false]), turned: pick([true, false]) }),
      () => ({ do: "draw", n: 1 }), () => ({ do: "top", n: 2, to: "grave", up: true }), () => ({ do: "shuffle", pile: "deck" }),
      () => ({ do: "look", n: pick([3, null]) }), () => ({ do: "unlook", shuffle: random() < 0.5 }), () => ({ do: "target", uid: pick(uids) }),
      () => ({ do: "token", id: 7, to: pick(places), turned: false, stats: [] }), () => ({ do: "random", seat, pile: "hand", n: 1, to: "deck" }),
      () => ({ do: "attack", uid: pick(uids), target: pick(uids) }),
    ])();
    try { s = playDuel(s, board, seat, move, random); done++; } catch (error) { if (!(error as Error).message || (error as Error).constructor.name !== "UserError") throw error; }
    const all = Object.values(s.zones).flat();
    expect(total(s)).toBe(110);
    expect(new Set(all.map((c) => c.uid)).size).toBe(all.length);
    expect(Object.entries(s.zones).filter(([key, cards]) => key.includes(":") && cards.some((c) => String(c.by) !== key[0]))).toEqual([]);
  }
  expect(done).toBeGreaterThan(1000);
}, 30_000); // slow machines need more than the usual 5 seconds

test("only face-up cards and cards in a hand declare effects, and only monsters are attacked", () => {
  const g = game();
  const [monster, trap] = [g.hand(0, 0), g.hand(0, 1)];
  g.act(0, { do: "play", uid: monster, play: play("Set"), to: "0:m1" });
  g.act(0, { do: "move", uids: [trap], to: "0:s1", up: false });
  for (const uid of [monster, trap]) expect(() => g.act(0, { do: "effect", uid })).toThrow("face-up first");
  g.act(1, { do: "move", uids: [g.hand(1)], to: "1:m1" });
  const attacker = g.at("1:m1")[0].uid;
  expect(() => g.act(1, { do: "attack", uid: attacker, target: trap })).toThrow("Only monsters");
  g.act(1, { do: "attack", uid: attacker, target: monster }); // a face-down monster can be attacked
  g.act(0, { do: "pose", uid: trap, up: true });
  expect(g.last()).toMatchObject({ text: "flips % face-up and activates it", effect: { do: "activate" } });
  g.act(0, { do: "effect", uid: trap });
  g.act(0, { do: "play", uid: g.hand(0), play: play("Activate"), to: "0:s2" });
  expect(g.last()).toMatchObject({ text: "activates %", effect: { do: "activate" } });
});

test("the log says which card went where, to whoever may know", () => {
  const g = game();
  const seen = () => duelView(g.s, [1], 0).log.at(-1)!;
  let { uid } = g.at("0:hand")[0];
  const { id } = g.at("0:hand")[0];
  const go = (to: string, more = {}) => { g.act(0, { do: "move", uids: [uid], to, ...more }); return [seen().text, seen().ids]; };
  expect(go("grave")).toEqual(["sends % from the hand to the Graveyard", [id]]);
  expect(go("banished")).toEqual(["banishes % from the Graveyard", [id]]);
  expect(go("grave")).toEqual(["returns % from the Banished pile to the Graveyard", [id]]);
  expect(go("hand")).toEqual(["adds % from the Graveyard to the hand", [id]]);
  expect(go("deck", { at: "bottom" })).toEqual(["returns % from the hand to the bottom of the Deck", undefined]);
  g.act(0, { do: "look", n: null });
  expect(go("hand")).toEqual(["adds % from the Deck to the hand", [id]]); // a searched card is named
  expect(g.s.shown).toBeNull();
  expect(go("deck", { at: "top" })[1]).toBeUndefined();
  expect(go("hand", { show: false })).toEqual(["adds % from the Deck to the hand", undefined]);
  go("grave");
  g.act(0, { do: "play", uid, play: play("Special Summon in ATK"), to: "0:m1" });
  expect(seen()).toMatchObject({ text: "Special Summons % in Attack Position from the Graveyard", ids: [id] });
  uid = g.at("0:deck")[0].uid;
  g.act(0, { do: "draw", n: 1 });
  expect(seen()).toMatchObject({ text: "draws %", count: 1 }); // a drawn card is not
  expect(seen().ids).toBeUndefined();
});

test("cards are followed from place to place, also through piles nobody sees into", () => {
  const g = game();
  const zones = (seats: Seat[]) => duelView(g.s, seats, 0).zones;
  /** What the opponent, who sees least, can follow. */
  const during = (move: DuelMove) => { const before = zones([1]); g.act(0, move); return flightsBetween(before, zones([1])).map(({ from, to, id }) => [from, to, id !== null]); };
  expect(during({ do: "draw", n: 2 })).toEqual([["0:deck", "0:hand", false], ["0:deck", "0:hand", false]]);
  expect(during({ do: "move", uids: [g.hand(0)], to: "grave" })).toEqual([["0:hand", "0:grave", true]]);
  expect(during({ do: "move", uids: [g.hand(0)], to: "deck", at: "shuffle" })).toEqual([["0:hand", "0:deck", false]]);
  expect(during({ do: "top", n: 1, to: "grave", up: true })).toEqual([["0:deck", "0:grave", true]]);
  expect(during({ do: "move", uids: [g.at("0:extra")[0].uid], to: "0:m1" })).toEqual([["0:extra", "0:m1", true]]);
  expect(during({ do: "shuffle", pile: "hand" })).toEqual([]);
  expect(during({ do: "token", id: 7, to: "0:m2", turned: false, stats: [] })).toEqual([]);
  expect(during({ do: "move", uids: [g.at("0:m2")[0].uid], to: "grave" })).toEqual([]);
  const mine = zones([0]);
  g.act(0, { do: "look", n: null });
  expect(flightsBetween(mine, zones([0]))).toEqual([]);
});

test("equal cards in one pile are shown once, unless it matters which", () => {
  const pick = (zone: string, more = {}) => ({ id: 7, uid: 1, zone, label: "Activate", ...more });
  const picks = [pick("0:hand"), pick("0:hand"), pick("0:s1"), pick("0:s2"), pick("0:grave"), pick("0:hand", { label: "Set" }), pick("0:hand", { id: 8 }), pick("1:hand"), pick("0:hand")];
  expect(firstAlike({ max: 1, picks })).toEqual([0, 0, 2, 3, 4, 5, 6, 7, 0]);
  expect(firstAlike({ max: 2, picks })).toEqual(picks.map((_, i) => i));
  expect(firstAlike({ max: 1, picks: [pick("1:hand", { id: undefined }), pick("1:hand", { id: undefined })] })).toEqual([0, 1]);
});
