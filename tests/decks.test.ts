import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, expect, test } from "vitest";
import { searchCards } from "@/core/cards";
import { saveCatalog } from "@/core/catalog";
import { listTagCombos, searchDeckCards } from "@/core/deck-search";
import {
  cardsForFormat, copySharedDeck, createDeck, deleteDeck, getDeck, getSharedDeck, isCardShared, listDecks, readDeckList, saveDeck, shareDeck, startDeck, writeDeckList,
} from "@/core/decks";
import { acceptFriend, getFriendCode, listFriends, markOnline, requestFriend } from "@/core/friends";
import { readList } from "@/core/lists";
import { db } from "@/db";
import { card, user } from "@/db/schema";
import { getGame } from "@/games";
import { buildCatalog, type YgoproCard } from "@/games/ygo/catalog";

const make = (id: number, name: string, more: Partial<YgoproCard> = {}, pools = ["TCG", "Edison"], genesys_points = 0): YgoproCard => ({
  id, name, humanReadableCardType: "Effect Monster", frameType: "effect", desc: `${name} text`, race: "Warrior", attribute: "EARTH",
  typeline: ["Warrior", "Effect"], atk: 1000, def: 0, level: 4, card_images: [{ id, image_url: "", image_url_small: "" }],
  misc_info: [{ formats: pools, genesys_points }], ...more,
});
const spell = { humanReadableCardType: "Normal Spell", frameType: "spell", race: "Normal", attribute: undefined, atk: null, def: null, level: null };
const source = [
  make(7391448, "Goyo Guardian", { frameType: "synchro", typeline: ["Warrior", "Synchro", "Effect"], level: 6, atk: 2800 }),
  make(101, "Weak Tuner", { typeline: ["Warrior", "Tuner", "Effect"], atk: 200, level: 1 }),
  make(102, "Mystery", { atk: -1 }, ["TCG"], 40),
  make(103, "Big Link", { frameType: "link", typeline: ["Warrior", "Link", "Effect"], level: null, def: null, linkval: 4 }, ["TCG"]),
  make(104, "Good Spell", { ...spell, desc: "Draw 2 cards.", banlist_info: { ban_tcg: "Forbidden" } }),
  make(105, "Japan Only", {}, ["OCG"]),
];
const product = (productId: number, name: string, number: string, price: number | null) =>
  ({ productId, name, number, rarity: "Rare", url: "", setName: number.startsWith("DUEL") ? "Duelist Set" : "Other Set", released: true, prices: { Unlimited: price } });

let id: Record<string, number>;
beforeAll(async () => {
  await saveCatalog(db, getGame("ygo"), buildCatalog(
    source, [product(1, "Goyo Guardian", "DUEL-EN001", 5), product(2, "Goyo Guardian", "DUEL-EN002", 2), product(3, "Weak Tuner", "OTHR-EN001", null)],
    new Map(), [{ id: "511002994", of: "7391448", name: "Goyo Guardian (Pre-Errata)", text: "Take it, any Tuner" }],
  ));
  id = Object.fromEntries((await db.select().from(card).where(eq(card.game, "ygo"))).map((c) => [c.externalId, c.id]));
});

const find = async (format: string, more = {}) => (await searchDeckCards(db, { game: "ygo", format, ...more })).cards.map((c) => c.name);

test("search shows the version and the cards each format plays", async () => {
  expect(await find("tcg", { name: "goyo" })).toEqual(["Goyo Guardian"]);
  expect(await find("edison", { name: "goyo" })).toEqual(["Goyo Guardian (Pre-Errata)"]);
  expect(await find("ocg")).toEqual(["Japan Only"]);
  expect(await find("genesys")).not.toContain("Big Link");
  await expect(find("nope")).rejects.toThrow("format");
  expect((await searchCards(db, "goyo")).map((c) => c.name)).toEqual(["Goyo Guardian"]); // the collection has one Goyo
});

test("every search filter narrows as it says", async () => {
  expect(await find("tcg", { text: "draw 2" })).toEqual(["Good Spell"]);
  expect(await find("edison", { text: "any tuner" })).toEqual(["Goyo Guardian (Pre-Errata)"]);
  expect(await find("tcg", { limits: [0] })).toEqual(["Good Spell"]);
  expect(await find("genesys", { points: { min: 1 } })).toEqual(["Mystery"]);
  expect(await find("tcg", { fields: { kind: ["Spell"], spell: ["Normal"] } })).toEqual(["Good Spell"]);
  expect(await find("tcg", { fields: { tags: ["Synchro", "Effect"] } })).toEqual(["Goyo Guardian"]);
  expect(await find("tcg", { fields: { tags: ["Synchro", "Tuner"] } })).toEqual([]);
  expect(await find("tcg", { fields: { link: { min: 4 } } })).toEqual(["Big Link"]);
  expect(await find("tcg", { fields: { level: { min: 5, max: 6 } } })).toEqual(["Goyo Guardian"]);
  expect(await find("tcg", { fields: { atk: { max: 500 } } })).toEqual(["Weak Tuner"]); // "?" isn't under 500
  expect(await find("tcg", { set: "duelist" })).toEqual(["Goyo Guardian"]);
  expect(await find("tcg", { set: "OTHR" })).toEqual(["Weak Tuner"]);
  expect(await find("edison", { set: "DUEL-EN001" })).toEqual(["Goyo Guardian (Pre-Errata)"]);
  expect((await find("tcg", { sort: "atk" }))[0]).toBe("Goyo Guardian");
  expect(await find("tcg", { fields: { "x'; drop table card": ["1"] } })).toHaveLength(5);
});

test("cards carry their cheapest price, old versions too", async () => {
  const { cards } = await cardsForFormat(db, "ygo", [id["7391448"], id["101"]], "edison");
  expect(Object.values(cards).map((c) => [c.name, c.price])).toEqual(expect.arrayContaining([["Goyo Guardian (Pre-Errata)", 2], ["Weak Tuner", null]]));
});

test("switching format there and back returns to the same cards", async () => {
  const [now, old] = [id["7391448"], id["511002994"]];
  expect((await cardsForFormat(db, "ygo", [now, id["101"]], "edison")).swaps).toEqual({ [now]: old });
  expect((await cardsForFormat(db, "ygo", [old], "tcg")).swaps).toEqual({ [old]: now });
  expect((await cardsForFormat(db, "ygo", [id["103"]], "edison")).swaps).toEqual({}); // not in Edison at all: kept, and marked
  expect((await cardsForFormat(db, "ygo", [old], "ocg")).swaps).toEqual({ [old]: now });
});

test("deck lists come in as they are, and go out the same", async () => {
  const text = "#main\n101\n7391448\n104\n104\n999\n#extra\n!side\n7391448\n";
  const list = await readDeckList(db, text, "edison");
  const old = id["511002994"];
  expect(list.zones).toEqual({ main: [id["101"], id["104"], id["104"]], extra: [old], side: [old] });
  expect(list.unknown).toEqual(["999"]);
  expect(await writeDeckList(db, "ygo", "ydk", list.zones)).toBe("#main\n101\n104\n104\n#extra\n511002994\n!side\n511002994\n");
  for (const end of ["\n", "\r\n", "\r"]) {
    const { zones } = await readDeckList(db, ["\uFEFF101,Weak Tuner,Effect Monster,2", "7391448,Goyo Guardian,Synchro Monster,1", ""].join(end), "tcg");
    expect(zones).toEqual({ main: [id["101"], id["101"]], extra: [id["7391448"]], side: [] });
  }
  await expect(readDeckList(db, `#main\n${"101\n".repeat(1001)}`, null)).rejects.toThrow("too many");
  // For a collection both versions are the same card.
  expect((await readList(db, "#main\n511002994\n7391448\n")).entries).toMatchObject([{ name: "Goyo Guardian", quantity: 2 }]);
});

test("decks are private until shared, then friends can look but not touch", async () => {
  const [ann, bob, cat] = await Promise.all(["Ann", "Bob", "Cat"].map(async (name) => {
    const userId = randomUUID();
    await db.insert(user).values({ id: userId, name, email: `${userId}@example.com` });
    return userId;
  }));
  await requestFriend(db, bob, await getFriendCode(db, ann));
  await acceptFriend(db, ann, (await listFriends(db, ann)).incoming[0].friendshipId);

  const deckId = await createDeck(db, ann, "ygo", "Mine");
  const { doc, version } = (await getDeck(db, ann, deckId))!;
  const save = { name: "Mine", notes: "", shared: false, doc: { ...doc, zones: { ...doc.zones, main: [id["101"]] } } };
  expect(await getDeck(db, bob, deckId)).toBeNull();
  const second = await saveDeck(db, ann, deckId, version, { ...save, shared: true });
  expect((await getDeck(db, bob, deckId))?.doc.zones.main).toEqual([id["101"]]);
  expect(await listDecks(db, bob)).toHaveLength(1);
  expect(await getDeck(db, cat, deckId)).toBeNull();
  expect(await listDecks(db, cat)).toEqual([]);
  await expect(saveDeck(db, bob, deckId, second, save)).rejects.toThrow("doesn't exist");
  await expect(deleteDeck(db, bob, deckId)).rejects.toThrow("doesn't exist");

  await expect(saveDeck(db, ann, deckId, version, save)).rejects.toThrow("another tab"); // an older copy can't overwrite
  await expect(saveDeck(db, ann, deckId, second, { ...save, doc: { ...doc, zones: { main: [2 ** 30] } } })).rejects.toThrow("don't exist");
  await expect(saveDeck(db, ann, deckId, second, { ...save, doc: { ...doc, format: "x" } })).rejects.toThrow("fit");
  await deleteDeck(db, ann, deckId);
  expect(await getDeck(db, ann, deckId)).toBeNull();
});

test("tag combinations come from real cards", async () => {
  const { tags } = await listTagCombos(db, "ygo");
  expect(tags).toEqual(expect.arrayContaining([["Link", "Effect"], ["Synchro", "Effect"]]));
  expect(tags.some((c) => c.includes("Link") && c.includes("Synchro"))).toBe(false);
});

test("a share link holds its own copy of the deck", async () => {
  const [ann, bob] = await Promise.all(["Ann", "Bob"].map(async (name) => {
    const userId = randomUUID();
    await db.insert(user).values({ id: userId, name, email: `${userId}@example.com` });
    return userId;
  }));
  const deckId = await createDeck(db, ann, "ygo", "Shared");
  const { doc, version } = (await getDeck(db, ann, deckId))!;
  const mine = { ...doc, zones: { ...doc.zones, main: [id["101"]] }, flags: { [id["101"]]: ["Brick"] } };
  const token = await shareDeck(db, ann, "ygo", "deck", { name: "Shared", doc: mine });
  expect(await shareDeck(db, ann, "ygo", "deck", { name: "Shared", doc: mine })).toBe(token);
  expect(await shareDeck(db, ann, "ygo", "deck", { name: "Shared", doc })).not.toBe(token);
  expect(await shareDeck(db, bob, "ygo", "deck", { name: "Shared", doc: mine })).not.toBe(token);

  // Changing and deleting the original, or editing someone's copy, leaves the shared one alone.
  await saveDeck(db, ann, deckId, version, { name: "Changed", notes: "secret", shared: false, doc });
  await deleteDeck(db, ann, deckId);
  const copyId = await copySharedDeck(db, bob, token);
  await saveDeck(db, bob, copyId, 1, { name: "Bob's", notes: "", shared: false, doc });
  expect(await getSharedDeck(db, token)).toEqual({ kind: "deck", game: "ygo", name: "Shared", doc: mine });
  expect(await getDeck(db, ann, copyId)).toBeNull(); // the copy is private to whoever saved it

  expect(await getSharedDeck(db, "guess")).toBeNull();
  await expect(copySharedDeck(db, bob, "guess")).rejects.toThrow("doesn't exist");
  await expect(shareDeck(db, ann, "ygo", "deck", { name: "x", doc: { ...doc, zones: { main: [2 ** 30] } } })).rejects.toThrow("don't exist");
  expect(await isCardShared(db, id["101"])).toBe(true);
  expect(await isCardShared(db, id["105"])).toBe(false);
});

test("a new deck stays out of the lists until something is done with it", async () => {
  const cat = "new-deck-test";
  await db.insert(user).values({ id: cat, name: "Dee", email: "dee@test" });
  const mine = async () => (await listDecks(db, cat)).map((d) => d.id);
  const before = await mine();
  const id101 = id["101"];
  const blankId = await startDeck(db, cat, "ygo", "deck");
  const cube = await startDeck(db, cat, "ygo", "cube");
  expect(cube).not.toBe(blankId);
  expect(await mine()).toEqual(before);
  expect(await startDeck(db, cat, "ygo", "deck")).toBe(blankId); // the same blank one again
  const blank = (await getDeck(db, cat, blankId))!;
  await saveDeck(db, cat, blankId, blank.version, { name: "Mine", notes: "", shared: false, doc: blank.doc });
  expect(await mine()).toEqual([blankId, ...before]);
  expect(await startDeck(db, cat, "ygo", "deck")).not.toBe(blankId);
  const c = (await getDeck(db, cat, cube))!;
  await saveDeck(db, cat, cube, c.version, { name: c.name, notes: "", shared: false, doc: { ...c.doc, zones: { ...c.doc.zones, main: [id101] } } });
  expect(await mine()).toEqual([cube, blankId, ...before]);
});

test("only friends learn who has the app open", async () => {
  const [ann, bob] = [randomUUID(), randomUUID()];
  for (const userId of [ann, bob]) await db.insert(user).values({ id: userId, name: "Someone", email: `${userId}@example.com` });
  await requestFriend(db, bob, await getFriendCode(db, ann));
  await markOnline(db, ann);
  await markOnline(db, bob);
  const asked = await listFriends(db, ann);
  expect([asked.incoming[0].online, (await listFriends(db, bob)).outgoing[0].online]).toEqual([false, false]);
  await acceptFriend(db, ann, asked.incoming[0].friendshipId);
  expect((await listFriends(db, ann)).friends).toMatchObject([{ id: bob, online: true }]);
  await db.update(user).set({ lastSeen: new Date(Date.now() - 60_000) }).where(eq(user.id, bob));
  expect((await listFriends(db, ann)).friends[0].online).toBe(false);
  await markOnline(db, bob);
  expect((await listFriends(db, ann)).friends[0].online).toBe(true);
});
