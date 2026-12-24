import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, expect, test } from "vitest";
import { compareWithCollections } from "@/core/availability";
import { saveCatalog } from "@/core/catalog";
import { addCopies, updateCopies } from "@/core/collection";
import { copyDeck, createDeck, getDeck, saveDeck } from "@/core/decks";
import { act, createDraft, type DraftAction, DraftAction as Action, draftView, getDraft, isCardInDraft, listDrafts, listInvites, pollDraft, saveDraftedDeck, tick, type Viewer, writeDraftedList } from "@/core/drafts";
import { acceptFriend, getFriendCode, listFriends, requestFriend } from "@/core/friends";
import { moveLoan, requestLoan } from "@/core/loans";
import { db } from "@/db";
import { card, draft, loan, printing, user } from "@/db/schema";
import { getGame } from "@/games";
import { buildCatalog, type YgoproCard } from "@/games/ygo/catalog";

const make = (id: number, extra: boolean): YgoproCard => ({
  id, name: `Card ${id}`, humanReadableCardType: "Effect Monster", frameType: extra ? "fusion" : "effect", desc: "text", race: "Warrior", attribute: "EARTH",
  typeline: ["Warrior", extra ? "Fusion" : "Effect"], atk: 1000, def: 0, level: 4, card_images: [{ id, image_url: "", image_url_small: "" }], misc_info: [{ formats: [], genesys_points: 0 }], // in no format, so the searches in other test files never see them
});
let main: number[], extra: number[], cubeId: number;
let ann: Viewer & { userId: string }, bob: typeof ann, eve: typeof ann;
const guest: Viewer = { userId: null, name: null, guestId: "guest-1" };

async function person(name: string) {
  const id = randomUUID();
  await db.insert(user).values({ id, name, email: `${id}@example.com` });
  return { userId: id, name, guestId: null };
}
const cubeDoc = () => ({ format: "tcg", pointCap: 0, flags: {}, zones: { main: main.slice(0, 40), extra, side: [main[40]] } });

beforeAll(async () => {
  const all = [...Array.from({ length: 41 }, (_, i) => make(5001 + i, false)), ...Array.from({ length: 20 }, (_, i) => make(6001 + i, true))];
  const product = { productId: 70_001, name: "Card 5001", number: "TST-JP001", rarity: "Rare", url: "", setName: "Test", released: true, prices: { Unlimited: 2 } };
  await saveCatalog(db, getGame("ygo"), buildCatalog(all, [product]));
  const id = Object.fromEntries((await db.select().from(card).where(eq(card.game, "ygo"))).map((c) => [c.externalId, c.id]));
  main = all.slice(0, 41).map((c) => id[c.id]);
  extra = all.slice(41).map((c) => id[c.id]);
  [ann, bob, eve] = [await person("Ann"), await person("Bob"), await person("Eve")];
  await requestFriend(db, ann.userId, await getFriendCode(db, bob.userId));
  await acceptFriend(db, bob.userId, (await listFriends(db, bob.userId)).incoming[0].friendshipId);
  cubeId = await createDeck(db, ann.userId, "ygo", "Test cube", "cube", cubeDoc());
});

const room = async (settings = {}) => {
  const token = await createDraft(db, ann.userId, cubeId);
  await act(db, ann, token, { type: "settings", settings: { packs: 1, packSize: 4, extraPackSize: 2, randomSeats: false, ...settings } });
  return token;
};
const view = async (token: string, who: Viewer) => draftView(db, (await getDraft(db, token))!, who, new Set());
const pickFirst = async (token: string, who: Viewer) => {
  const { turn } = await view(token, who);
  if (turn) await act(db, who, token, { type: "pick", turn: turn.n, chosen: [0] });
};

test("friends are invited, others join by link, with or without an account", async () => {
  const token = await room({ maxPlayers: 3 });
  await expect(act(db, ann, token, { type: "invite", userId: eve.userId })).rejects.toThrow("only invite friends");
  await act(db, ann, token, { type: "invite", userId: bob.userId });
  expect((await listInvites(db, bob.userId)).map((i) => i.token)).toEqual([token]);
  await act(db, bob, token, { type: "join" });
  expect(await listInvites(db, bob.userId)).toEqual([]);
  await expect(act(db, guest, token, { type: "join" })).rejects.toThrow("Type a name");
  await act(db, guest, token, { type: "join", name: "Gus" });
  await act(db, guest, token, { type: "join", name: "Twice" });
  await expect(act(db, eve, token, { type: "join" })).rejects.toThrow("full");
  expect((await view(token, eve)).players.map((p) => [p.name, p.guest])).toEqual([["Ann", false], ["Bob", false], ["Gus", true]]);
  await act(db, bob, token, { type: "leave" });
  await act(db, ann, token, { type: "remove", player: "guest-1" });
  expect((await view(token, ann)).players).toHaveLength(1);
  await act(db, ann, token, { type: "close" });
  expect(await getDraft(db, token)).toBeNull();
});

test("only the host runs the draft", async () => {
  const token = await room();
  await act(db, bob, token, { type: "join" });
  const hostOnly: DraftAction[] = [
    { type: "settings", settings: { packs: 2 } }, { type: "invite", userId: eve.userId }, { type: "remove", player: ann.userId }, { type: "start" },
    { type: "pause", paused: true }, { type: "auto", player: ann.userId, auto: true }, { type: "close" },
  ];
  for (const action of hostOnly) await expect(act(db, bob, token, action)).rejects.toThrow("Only the host");
  await expect(createDraft(db, bob.userId, cubeId)).rejects.toThrow("doesn't exist"); // Ann's cube isn't shared
  expect(Action.safeParse({ type: "settings", settings: { packs: 0 } }).success).toBe(false);
});

test("a draft runs to the end, shows nobody else's cards, and becomes a deck", async () => {
  const token = await room();
  await act(db, guest, token, { type: "join", name: "Gus" });
  await act(db, ann, token, { type: "start" });
  await expect(act(db, bob, token, { type: "join" })).rejects.toThrow("already started");
  await saveDeck(db, ann.userId, cubeId, 1, { name: "Changed", notes: "", shared: false, doc: { ...cubeDoc(), zones: { main: [], extra: [], side: [] } } });
  expect((await getDraft(db, token))!.name).toBe("Test cube"); // frozen at the start
  await saveDeck(db, ann.userId, cubeId, 2, { name: "Test cube", notes: "", shared: true, doc: cubeDoc() });

  const [hers, his] = [await view(token, ann), await view(token, guest)];
  expect(hers.turn!.pack).toHaveLength(2);
  expect(hers.turn!.pack).not.toEqual(his.turn!.pack);
  expect(JSON.stringify(his)).not.toContain(JSON.stringify(hers.turn!.pack));
  expect(await view(token, eve)).toMatchObject({ me: null, turn: null, picked: [] });
  await expect(act(db, eve, token, { type: "pick", turn: 0, chosen: [0] })).rejects.toThrow("aren't in this draft");
  await expect(saveDraftedDeck(db, ann, token)).rejects.toThrow("Finish the draft");

  // The same pick sent twice at once counts once.
  const twice = await Promise.allSettled([pickFirst(token, ann), pickFirst(token, ann)]);
  expect(twice.map((r) => r.status).sort()).toContain("fulfilled");
  for (let i = 0; i < 20 && (await getDraft(db, token))!.status !== "done"; i++) { await pickFirst(token, ann); await pickFirst(token, guest); }
  const done = await view(token, ann);
  expect(done.status).toBe("done");
  expect(done.picked).toHaveLength(1 + 2 + 4);
  const theirs = (await view(token, guest)).picked.slice(1);
  expect(JSON.stringify(done)).not.toContain(theirs.join());

  const deck = (await getDeck(db, ann.userId, await saveDraftedDeck(db, ann, token)))!;
  expect(deck).toMatchObject({ kind: "drafted", name: "Test cube draft", doc: { mainMin: 40 } });
  expect([deck.doc.zones.main.length, deck.doc.zones.extra.length, deck.doc.zones.side.length]).toEqual([5, 2, 0]);
  expect(await writeDraftedList(db, guest, token, "ydk")).toMatch(/#main\n5041\n(5\d+\n){4}#extra\n(6\d+\n){2}/);
  await expect(writeDraftedList(db, eve, token, "ydk")).rejects.toThrow("doesn't exist");
  await expect(act(db, ann, token, { type: "close" })).rejects.toThrow("finished");
  // A guest who signs in later still finds their cards.
  expect(await saveDraftedDeck(db, { ...eve, guestId: "guest-1" }, token)).toBeGreaterThan(0);
  expect((await listDrafts(db, ann.userId))[0]).toMatchObject({ token, status: "done", players: 2 });
});

test("cards that don't fit the deck start under Not used", async () => {
  const token = await room({ extraPackSize: 10, bots: 1, maxPlayers: 2 });
  await act(db, ann, token, { type: "start" });
  await act(db, ann, token, { type: "auto", player: ann.userId, auto: true });
  const row = (await getDraft(db, token))!;
  row.state!.seats[0].picked.push(...extra.slice(0, 8));
  await db.update(draft).set({ state: row.state }).where(eq(draft.token, token));
  const deck = (await getDeck(db, ann.userId, await saveDraftedDeck(db, ann, token)))!;
  expect([deck.doc.zones.extra.length, deck.doc.zones.side.length]).toEqual([15, 3]);
});

test("the clock picks for people who are away", async () => {
  const token = await room({ timer: 10 });
  await act(db, bob, token, { type: "join" });
  await act(db, ann, token, { type: "start" }, 0);
  const due = async () => (await getDraft(db, token))!.due?.getTime() ?? null;
  expect(await due()).toBe(10_000);
  const before = (await getDraft(db, token))!.version;
  await tick(db, token, 9_999);
  expect([(await getDraft(db, token))!.version, await due()]).toEqual([before, 10_000]);
  await tick(db, token, 10_000);
  expect((await getDraft(db, token))!.version).toBe(before + 1);
  await act(db, ann, token, { type: "pause", paused: true });
  await tick(db, token, 1e13);
  expect(await due()).toBeNull();
  await tick(db, "nope", 0); // a closed draft is no error
});

test("guests only get pictures from drafts they play in", async () => {
  const token = await room({ bots: 1 });
  const other = { ...guest, guestId: "guest-2" };
  await act(db, other, token, { type: "join", name: "Olga" });
  expect(await isCardInDraft(db, "guest-2", main[3])).toBe(true);
  expect(await isCardInDraft(db, "guest-2", 2 ** 30)).toBe(false);
  expect(await isCardInDraft(db, "guest-3", main[3])).toBe(false);
});

test("friends can copy a shared cube, and strangers can't", async () => {
  const copy = (await getDeck(db, bob.userId, await copyDeck(db, bob.userId, cubeId)))!;
  expect(copy).toMatchObject({ kind: "cube", userId: bob.userId, shared: false, doc: cubeDoc() });
  await expect(copyDeck(db, eve.userId, cubeId)).rejects.toThrow("doesn't exist");
});

test("a cube is compared with your cards, then your friends', then the shop", async () => {
  const [{ id: printingId }] = await db.select().from(printing).where(eq(printing.productId, 70_001));
  const give = (who: string, quantity: number) => addCopies(db, who, { printingId, finish: "Unlimited", condition: "Near Mint", locationId: null, quantity });
  const wants = [main[0], main[0], main[0], main[0], main[1]];
  const check = async (who = ann.userId) => (await compareWithCollections(db, who, wants)).map(({ wanted, have, lent, borrow, missing, friends }) => ({ wanted, have, lent, borrow, missing, friends: friends.map((f) => `${f.name} ${f.count}`) }));
  const [one] = await give(ann.userId, 2);
  const [his] = await give(bob.userId, 1);
  await give(eve.userId, 5);
  const none = { wanted: 1, have: 0, lent: 0, borrow: 0, missing: 1, friends: [] };
  expect(await check()).toEqual([{ wanted: 4, have: 2, lent: 0, borrow: 1, missing: 1, friends: ["Bob 1"] }, none]);
  await requestLoan(db, bob.userId, [one], null);
  const [request] = await db.select().from(loan).where(eq(loan.borrowerId, bob.userId));
  await moveLoan(db, ann.userId, request.id, "approve");
  expect((await check())[0]).toMatchObject({ have: 1, lent: 1, borrow: 1, missing: 2 }); // promised
  await updateCopies(db, bob.userId, [his], { hidden: true });
  expect((await check())[0]).toMatchObject({ borrow: 0, missing: 3, friends: [] });
  expect((await check(eve.userId))[0]).toMatchObject({ have: 5, missing: 0, friends: [] });
});

test("browsers hear of every change once, and see who is there", async () => {
  const T = 1e12;
  const token = await room({ timer: 10 });
  await act(db, bob, token, { type: "join" });
  const poll = async (who: Viewer, known: string | null, now: number) => {
    const found = await pollDraft(db, who, token, known, now);
    if (typeof found === "string") throw new Error(found);
    return found;
  };
  const first = await poll(ann, null, T + 1_000);
  expect(first.view.players.map((p) => p.online)).toEqual([true, false]);
  expect(await pollDraft(db, ann, token, first.key, T + 2_000)).toBe("same");
  await pollDraft(db, bob, token, null, T + 3_000);
  const second = await poll(ann, first.key, T + 4_000);
  expect(second.view.players.map((p) => p.online)).toEqual([true, true]);
  expect((await poll(ann, second.key, T + 30_000)).view.players.map((p) => p.online)).toEqual([true, false]); // Bob closed the page
  await act(db, ann, token, { type: "start" }, T + 40_000);
  // Whoever asks first after the time is up makes the overdue picks; two at once make them only once.
  const picked = await Promise.all([poll(ann, null, T + 50_600), poll(bob, null, T + 50_600)]);
  expect(picked.map((p) => p.view.picked.length)).toEqual([3, 3]); // the free card, the pick, and the last card of that pack
  expect(await pollDraft(db, ann, "nope", null)).toBe("gone");
});

test("events stop everyone for a choice, show what happened, and only to the player it happened to", async () => {
  const token = await room({ events: true, eventEvery: 1, eventTimer: 15, timer: 0 });
  await act(db, bob, token, { type: "join" });
  await act(db, ann, token, { type: "start" }, 0);
  await pickFirst(token, ann);
  expect(await view(token, ann)).toMatchObject({ turn: null, eventIn: 0, event: null }); // waits for Bob
  await expect(act(db, ann, token, { type: "pick", turn: 1, chosen: [0] })).rejects.toThrow("Wait for the event");
  await act(db, bob, token, { type: "pick", turn: 0, chosen: [0] }, 1_000);
  const event = (await view(token, ann)).event!;
  expect(event).toMatchObject({ n: 1 });
  expect((await view(token, eve)).event).toBeNull();
  // Nobody does anything: choices are made at 16 s, and the results close by themselves later.
  if (event.phase === "choose") await pollDraft(db, ann, token, null, 16_600);
  const [hers, his] = [(await view(token, ann)).event!, (await view(token, bob)).event!];
  expect([hers.phase, his.phase]).toEqual(["show", "show"]);
  expect(hers.log.length + his.log.length).toBeGreaterThan(0);
  await act(db, ann, token, { type: "seen", event: 1 }, 17_000);
  for (let at = 40_000; (await getDraft(db, token))!.status !== "done" && at < 4_000_000; at += 20_000) {
    for (const who of [ann, bob]) { const { turn } = await view(token, who); if (turn) await act(db, who, token, { type: "pick", turn: turn.n, chosen: [0] }, at); }
    await pollDraft(db, ann, token, null, at + 16_600);
  }
  const done = (await getDraft(db, token))!;
  expect(done).toMatchObject({ status: "done", due: null });
  expect(done.state!.pastEvents!.length).toBeGreaterThan(1);
  expect(await saveDraftedDeck(db, ann, token)).toBeGreaterThan(0);
});
