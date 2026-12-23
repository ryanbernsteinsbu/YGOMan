import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, expect, test } from "vitest";
import { saveCatalog } from "@/core/catalog";
import { createDeck } from "@/core/decks";
import { actInDuel, createDuel, type DuelAction, type DuelViewer, getDuel, listDuelInvites, listDuels, listTokens, pollDuel, type RoomView } from "@/core/duels";
import { acceptFriend, getFriendCode, listFriends, requestFriend } from "@/core/friends";
import { framesOf, replayView } from "@/core/replay-rules";
import { getReplay, listReplays, saveReplay } from "@/core/replays";
import { db } from "@/db";
import { card, replay, user } from "@/db/schema";
import { getGame } from "@/games";
import { buildCatalog, type YgoproCard } from "@/games/ygo/catalog";

const make = (id: number, frameType: string): YgoproCard => ({
  id, name: `Duel card ${id}`, humanReadableCardType: frameType === "token" ? "Token" : "Effect Monster", frameType, desc: "text", race: "Warrior", attribute: "EARTH",
  typeline: ["Warrior", "Effect"], atk: 1000, def: 0, level: 4, card_images: [{ id, image_url: "", image_url_small: "" }], misc_info: [{ formats: [], genesys_points: 0 }],
});
let ann: DuelViewer, bob: DuelViewer, eve: DuelViewer;
let annDeck: number, bobDeck: number, main: number[], extra: number[], side: number[], token: number;

async function person(name: string): Promise<DuelViewer> {
  const id = randomUUID();
  await db.insert(user).values({ id, name, email: `${id}@example.com` });
  return { id, name };
}
const doc = () => ({ format: "tcg", pointCap: 0, flags: {}, zones: { main, extra, side } });

beforeAll(async () => {
  const cards = [...Array.from({ length: 12 }, (_, i) => make(8001 + i, "effect")), make(8101, "fusion"), make(8102, "fusion"), make(8201, "token")];
  const product = { productId: 80_001, name: "Duel card 8001", number: "DUE-JP001", rarity: "Rare", url: "", setName: "Test", released: true, prices: { Unlimited: 2 } };
  await saveCatalog(db, getGame("ygo"), buildCatalog(cards, [product]));
  const id = Object.fromEntries((await db.select().from(card).where(eq(card.game, "ygo"))).map((c) => [c.externalId, c.id]));
  main = cards.slice(0, 10).map((c) => id[c.id]); side = cards.slice(10, 12).map((c) => id[c.id]); extra = [id[8101], id[8102]]; token = id[8201];
  [ann, bob, eve] = [await person("Ann"), await person("Bob"), await person("Eve")];
  await requestFriend(db, ann.id, await getFriendCode(db, bob.id));
  await acceptFriend(db, bob.id, (await listFriends(db, bob.id)).incoming[0].friendshipId);
  annDeck = await createDeck(db, ann.id, "ygo", "Ann's deck", "deck", doc());
  bobDeck = await createDeck(db, bob.id, "ygo", "Bob's deck", "deck", doc());
});
const view = async (table: string, who: DuelViewer, after = 0) => (await pollDuel(db, who, table, null, after)) as RoomView;
const act = (who: DuelViewer, table: string, action: DuelAction) => actInDuel(db, who, table, action);

test("a friend is invited, both get ready, play, side and play again", async () => {
  await expect(createDuel(db, ann, { deck: annDeck, solo: false, against: null, friend: eve.id })).rejects.toThrow("only invite friends");
  await expect(createDuel(db, ann, { deck: bobDeck, solo: false, against: null, friend: null })).rejects.toThrow("doesn't exist"); // Bob didn't share it
  const table = await createDuel(db, ann, { deck: annDeck, solo: false, against: null, friend: bob.id });
  expect((await listDuelInvites(db, bob.id)).map((i) => i.token)).toEqual([table]);
  await act(bob, table, { type: "join" });
  expect(await listDuelInvites(db, bob.id)).toEqual([]);
  await expect(act(eve, table, { type: "join" })).rejects.toThrow("two players");
  await expect(act(bob, table, { type: "ready", ready: true })).rejects.toThrow("Choose a deck");
  await act(bob, table, { type: "deck", deck: bobDeck });
  expect((await view(table, ann)).players[1]).toEqual({ name: "Bob", wins: 0, ready: false, hasDeck: true, online: false });
  expect(JSON.stringify(await view(table, ann))).not.toContain("Bob's deck");
  await act(ann, table, { type: "ready", ready: true });
  await act(bob, table, { type: "ready", ready: true });

  const chooser = (await view(table, ann)).table!.chooser;
  const [first, second] = chooser === 0 ? [ann, bob] : [bob, ann];
  await act(first, table, { type: "move", as: chooser, move: { do: "first", first: true } });
  await expect(act(first, table, { type: "move", as: chooser ? 0 : 1, move: { do: "draw", n: 1 } })).rejects.toThrow("opponent's");
  await expect(act(eve, table, { type: "move", as: 0, move: { do: "draw", n: 1 } })).rejects.toThrow("only watching");
  await act(first, table, { type: "move", as: chooser, move: { do: "token", id: token, to: `${chooser}:m3`, turned: false, stats: [0, 0] } });
  await expect(act(first, table, { type: "move", as: chooser, move: { do: "token", id: main[0], to: `${chooser}:m2`, turned: false, stats: [] } })).rejects.toThrow("isn't a token");
  expect((await view(table, eve)).table!.zones["0:hand"].cards.every((c) => c.id === null)).toBe(true);
  await act(second, table, { type: "move", as: chooser ? 0 : 1, move: { do: "concede" } });
  const over = await view(table, ann);
  expect(over).toMatchObject({ status: "over", table: { winner: chooser } });
  expect(over.players[chooser].wins).toBe(1);
  await expect(act(second, table, { type: "move", as: chooser ? 0 : 1, move: { do: "draw", n: 1 } })).rejects.toThrow("over");
  const lastLine = over.table!.log.at(-1)!.n;

  await act(ann, table, { type: "again" });
  await expect(act(ann, table, { type: "side", into: token, out: main[0] })).rejects.toThrow("take the place"); // not in the side deck
  await expect(act(ann, table, { type: "side", into: side[0], out: extra[0] })).rejects.toThrow("take the place"); // a main deck card
  await act(ann, table, { type: "side", into: side[0], out: main[0] });
  expect((await view(table, ann)).deck!.zones).toEqual({ main: [side[0], ...main.slice(1)], extra, side: [main[0], side[1]] });
  await act(ann, table, { type: "ready", ready: true });
  await act(bob, table, { type: "ready", ready: true });
  const next = await view(table, ann, lastLine);
  expect(next.table!.chooser).toBe(chooser ? 0 : 1); // the loser chooses
  expect(next.table!.start).toBeGreaterThanOrEqual(lastLine);
  await act(ann, table, { type: "close" });
  expect(await pollDuel(db, bob, table, null, 0)).toBe("gone");
});

test("alone, against a second deck or nobody, one person plays every side", async () => {
  const table = await createDuel(db, ann, { deck: annDeck, solo: true, against: annDeck, friend: null });
  await act(ann, table, { type: "move", as: 0, move: { do: "first", first: true } });
  await act(ann, table, { type: "move", as: 1, move: { do: "draw", n: 1 } });
  const both = await view(table, ann);
  expect(both).toMatchObject({ solo: true, seats: [0, 1] });
  expect(both.table!.zones["1:hand"].cards.map((c) => typeof c.id)).toEqual(Array(6).fill("number"));
  await act(ann, table, { type: "again" });
  expect((await view(table, ann)).table).toMatchObject({ turn: 0 });
  const nobody = await createDuel(db, ann, { deck: annDeck, solo: true, against: null, friend: null });
  expect((await view(nobody, ann)).table).toMatchObject({ alone: true });
  expect((await listDuels(db, ann.id)).map((d) => d.token)).toEqual(expect.arrayContaining([table, nobody]));
});

test("browsers are only told what changed, and see who is there", async () => {
  const table = await createDuel(db, ann, { deck: annDeck, solo: false, against: null, friend: null });
  await act(bob, table, { type: "join" });
  const first = (await pollDuel(db, ann, table, null, 0, 100_000)) as RoomView;
  expect(first.players.map((p) => p.online)).toEqual([true, false]);
  expect(await pollDuel(db, ann, table, first.key, 0, 101_000)).toBe("same");
  await pollDuel(db, bob, table, null, 0, 102_000);
  expect(((await pollDuel(db, ann, table, first.key, 0, 103_000)) as RoomView).players[1].online).toBe(true);
  await act(bob, table, { type: "leave" });
  expect((await getDuel(db, table))!.players).toHaveLength(1);
  expect((await listTokens(db, "ygo")).map((t) => t.id)).toContain(token);
});

test("a finished game can be watched again, step by step, until a week later unless someone saved it", async () => {
  const table = await createDuel(db, ann, { deck: annDeck, solo: false, against: null, friend: null });
  await act(bob, table, { type: "join" });
  await act(bob, table, { type: "deck", deck: bobDeck });
  for (const who of [ann, bob]) await act(who, table, { type: "ready", ready: true });
  const { state, replay: token } = (await getDuel(db, table))!;
  const seat = state!.chooser;
  const who = [ann, bob][seat];
  const move = (m: Extract<DuelAction, { type: "move" }>["move"]) => act(who, table, { type: "move", as: seat, move: m });
  await move({ do: "first", first: true });
  const hand = (await getDuel(db, table))!.state!.zones[`${seat}:hand`];
  await move({ do: "play", uid: hand[0].uid, play: 0, to: `${seat}:m3` });
  await move({ do: "look", n: null });
  await move({ do: "unlook", shuffle: true });
  await move({ do: "move", uids: [hand[0].uid], to: "grave" });
  await move({ do: "say", text: "good game" });
  expect(await getReplay(db, token!)).toBeNull(); // it would show the opponent's hand
  expect((await view(table, ann)).replay).toBeNull();
  await move({ do: "concede" });
  expect((await view(table, bob)).replay).toBe(token);
  expect((await view(table, eve)).replay).toBeNull();

  const game = (await getReplay(db, token!))!;
  const { frames, log } = framesOf(game.first, game.steps);
  const end = (await getDuel(db, table))!.state!;
  expect(frames.at(-1)!.table).toEqual(JSON.parse(JSON.stringify(replayView(end))));
  expect(log.map((l) => l.text)).toEqual(end.log.map((l) => l.text));
  expect(frames[2].table.zones[`${seat}:m3`].cards[0].id).toBe(hand[0].id);
  expect(frames.at(-1)!.table.zones[`${seat}:m3`]).toBeUndefined();
  expect(frames[1].table.zones["1:hand"].cards.every((c) => c.id !== null)).toBe(true);
  // What is left in the decks never leaves the server, not even while someone looked through theirs.
  for (const { table: t } of frames) for (const key of ["0:deck", "1:deck", "0:extra", "1:extra"]) expect(t.zones[key].cards).toEqual([]);

  await act(ann, table, { type: "close" }); // the replay outlives the duel
  expect((await listReplays(db, bob.id))[0]).toMatchObject({ token, names: ["Ann", "Bob"], decks: ["Bob's deck"], winner: seat ? 0 : 1, saved: false });
  expect(await listReplays(db, eve.id)).toEqual([]);
  await expect(saveReplay(db, eve.id, token!, true)).rejects.toThrow("isn't there");
  await saveReplay(db, bob.id, token!, true);
  await db.update(replay).set({ endedAt: new Date(Date.now() - 8 * 86_400_000) }).where(eq(replay.token, token!));
  expect(await getReplay(db, token!)).not.toBeNull();
  await saveReplay(db, bob.id, token!, false);
  expect(await getReplay(db, token!)).toBeNull();
  // Ending any other game clears it out. A game nobody started leaves no replay.
  const solo = await createDuel(db, ann, { deck: annDeck, solo: true, against: null, friend: null });
  const before = (await listReplays(db, ann.id)).length;
  await act(ann, solo, { type: "again" });
  expect(await listReplays(db, ann.id)).toHaveLength(before);
  expect(await db.$count(replay, eq(replay.token, token!))).toBe(0);
});
