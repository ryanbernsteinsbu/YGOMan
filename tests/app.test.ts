import { randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { beforeAll, expect, test, vi } from "vitest";
import { z } from "zod";
import { getCard, searchCards } from "@/core/cards";
import { saveCatalog } from "@/core/catalog";
import {
  addCopies, addLocation, cardsByLocation, type CollectionFilter, deleteCopies, deleteLocation, listCollection, listLocations, setLocationHidden,
  SORTS, updateCopies,
} from "@/core/collection";
import { acceptFriend, getFriendCode, listFriends, removeFriend, requestFriend, resetFriendCode } from "@/core/friends";
import { addMany, readList, writeList } from "@/core/lists";
import { listLoans, LOAN_SECTIONS, type LoanSection, moveLoan, requestLoan } from "@/core/loans";
import { db } from "@/db";
import { loan, printing, user } from "@/db/schema";
import { type Catalog, defineGame } from "@/games/types";

// A made-up game, nothing like Yu-Gi-Oh. If the core runs it unchanged, the core knows no game.
const pebbles = defineGame({
  id: "pebbles",
  name: "Pebbles",
  attributes: z.object({ weight: z.number() }),
  loadCatalog: async (): Promise<Catalog<{ weight: number }>> => ({
    cards: [
      { family: "a", formats: {}, externalId: "a", name: "Blue-Eyes Pébble", copyKey: "a", listIds: ["7", "8"], attributes: { weight: 3 }, imageUrl: null, thumbUrl: null },
      { family: "c", formats: {}, externalId: "c", name: "Grit", copyKey: "c", listIds: [], attributes: { weight: 0 }, imageUrl: null, thumbUrl: null },
      { family: "b", formats: {}, externalId: "b", name: "Mud", copyKey: "b", listIds: ["9"], attributes: { weight: 1 }, imageUrl: null, thumbUrl: null },
    ],
    printings: [
      { cardExternalId: "a", productId: 9001, code: "PEB-001", setName: "One", variant: "Shiny", label: null, url: "https://example.com", prices: { Foil: 2, Plain: null } },
      { cardExternalId: "a", productId: 9002, code: "PEB-001", setName: "One", variant: "Dull", label: null, url: "https://example.com", prices: {} },
    ],
    unmatched: [],
  }),
  describe: (a) => ({ typeLine: a.weight ? `Pebble, ${a.weight}g` : "Peb", stats: [], text: "", icons: [] }),
  zoneOf: (a) => (a.weight > 1 ? "pile" : null),
  groupOf: () => null,
  traitsOf: () => ({}),
  suggestFlags: () => [],
  deck: { formats: [{ id: "free", name: "Free" }], zones: [{ id: "pile", name: "Pile", min: 0, max: 9 }], groups: [], filters: [], flags: [], handSize: 1, traits: [] },
  listFormats: [{
    id: "csv", name: "Pebble list", extension: "txt",
    parse: (text) => (text.startsWith("pebbles:") ? { pile: text.slice(8).split(",").filter(Boolean) } : null),
    write: (list) => `pebbles:${list.pile.join(",")}`,
  }],
});
vi.mock("@/games", () => ({ getGame: () => pebbles, get games() { return [pebbles]; } }));

let shiny: number;
let dull: number;
beforeAll(async () => {
  await saveCatalog(db, pebbles, await pebbles.loadCatalog(""));
  [{ id: shiny }] = await db.select().from(printing).where(eq(printing.productId, 9001));
  [{ id: dull }] = await db.select().from(printing).where(eq(printing.productId, 9002));
});

async function person(name: string) {
  const id = randomUUID();
  await db.insert(user).values({ id, name, email: `${id}@example.com` });
  return id;
}
async function befriend(a: string, b: string) {
  await requestFriend(db, a, await getFriendCode(db, b));
  const { incoming } = await listFriends(db, b);
  await acceptFriend(db, b, incoming[0].friendshipId);
}
const give = (owner: string, quantity = 1, locationId: number | null = null) =>
  addCopies(db, owner, { printingId: shiny, finish: "Foil", condition: "Near Mint", locationId, quantity });
const loansOf = async (who: string) =>
  (await Promise.all(LOAN_SECTIONS.map((section) => listLoans(db, who, section)))).flatMap((s) => s.rows);
const seenBy = async (viewer: string, ownerId: string) => (await listCollection(db, viewer, { owner: ownerId })).rows;

test("search finds names without punctuation or accents, and codes", async () => {
  expect((await searchCards(db, "blue eyes pebble"))[0]).toMatchObject({ name: "Blue-Eyes Pébble", typeLine: "Pebble, 3g", printing: null });
  expect((await searchCards(db, "peb-001")).map((h) => h.printing?.variant)).toEqual(["Dull", "Shiny"]);
  expect((await searchCards(db, "9001")).map((h) => h.printing?.variant)).toEqual(["Shiny"]);
  expect(await searchCards(db, "%%")).toEqual([]);
  expect(await searchCards(db, "nothing here")).toEqual([]);
});

test("importing again updates in place", async () => {
  const before = await searchCards(db, "peb-001");
  await saveCatalog(db, pebbles, await pebbles.loadCatalog(""));
  expect(await searchCards(db, "peb-001")).toEqual(before);
  expect((await getCard(db, before[0].cardId)).printings).toHaveLength(2);
  await expect(saveCatalog(db, pebbles, { cards: [], printings: [], unmatched: [] })).rejects.toThrow("empty");
});

test("only accepted friends see cards, and only while they are friends", async () => {
  const [ann, bob, cat] = await Promise.all(["Ann", "Bob", "Cat"].map(person));
  await give(ann, 3);
  expect(await seenBy(bob, ann)).toEqual([]);

  await requestFriend(db, bob, await getFriendCode(db, ann));
  expect(await seenBy(bob, ann)).toEqual([]); // still pending
  const { incoming: [request] } = await listFriends(db, ann);
  await expect(acceptFriend(db, bob, request.friendshipId)).rejects.toThrow(); // can't accept your own request
  await acceptFriend(db, ann, request.friendshipId);
  expect(await seenBy(bob, ann)).toMatchObject([{ count: 3 }]);

  await befriend(cat, bob);
  expect(await seenBy(cat, ann)).toEqual([]); // friend of a friend

  await expect(removeFriend(db, cat, request.friendshipId)).rejects.toThrow(); // not Cat's friendship
  await removeFriend(db, bob, request.friendshipId);
  expect(await seenBy(bob, ann)).toEqual([]);
});

test("friend codes: old ones stop working, crossing requests become friendships, guessing is limited", async () => {
  const [ann, bob] = await Promise.all(["Ann", "Bob"].map(person));
  const old = await getFriendCode(db, ann);
  await resetFriendCode(db, ann);
  await expect(requestFriend(db, bob, old)).rejects.toThrow("No one has");
  await expect(requestFriend(db, bob, await getFriendCode(db, bob))).rejects.toThrow("your own");

  const code = await getFriendCode(db, ann);
  await requestFriend(db, bob, `${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase());
  await requestFriend(db, ann, await getFriendCode(db, bob));
  expect((await listFriends(db, ann)).friends).toMatchObject([{ id: bob }]);

  for (let i = 0; i < 7; i++) await expect(requestFriend(db, bob, "WRONG")).rejects.toThrow("No one has");
  await expect(requestFriend(db, bob, code)).rejects.toThrow("Too many");
});

test("hidden cards and hidden locations stay hidden, nested ones too", async () => {
  const [ann, bob] = await Promise.all(["Ann", "Bob"].map(person));
  await befriend(ann, bob);
  const house = await addLocation(db, ann, "House", null);
  const binder = await addLocation(db, ann, "Binder", house);
  const [id] = await give(ann, 1, binder);
  expect(await seenBy(bob, ann)).toMatchObject([{ place: "House / Binder" }]);
  expect((await listCollection(db, ann, { location: house })).rows).toHaveLength(1);

  await setLocationHidden(db, ann, house, true);
  expect(await seenBy(bob, ann)).toEqual([]);
  expect(await seenBy(ann, ann)).toHaveLength(1);
  await expect(requestLoan(db, bob, [id], null)).rejects.toThrow("Not all");
  expect(await listLocations(db, ann)).toMatchObject([{ hidden: true, hiddenByParent: false }, { hiddenByParent: true, cards: 1 }]);

  await setLocationHidden(db, ann, house, false);
  await updateCopies(db, ann, [id], { hidden: true });
  expect(await seenBy(bob, ann)).toEqual([]);

  await expect(deleteLocation(db, ann, binder)).rejects.toThrow("Move everything");
  await expect(deleteLocation(db, ann, house)).rejects.toThrow("Move everything");
  await updateCopies(db, ann, [id], { locationId: null });
  await deleteLocation(db, ann, binder);
  await deleteLocation(db, ann, house);
});

test("nobody can change or use what isn't theirs", async () => {
  const [ann, bob] = await Promise.all(["Ann", "Bob"].map(person));
  await befriend(ann, bob);
  const [id] = await give(ann);
  const [bobs] = await give(bob);
  const annsBox = await addLocation(db, ann, "Box", null);
  await expect(updateCopies(db, bob, [id], { hidden: true })).rejects.toThrow();
  await expect(updateCopies(db, bob, [bobs, id], { condition: "Damaged" })).rejects.toThrow();
  expect(await seenBy(bob, bob)).toMatchObject([{ condition: "Near Mint" }]); // all or nothing
  await expect(deleteCopies(db, bob, [id])).rejects.toThrow();
  await expect(give(bob, 1, annsBox)).rejects.toThrow("location");
  await expect(addLocation(db, bob, "Mine now", annsBox)).rejects.toThrow("location");
  await expect(setLocationHidden(db, bob, annsBox, true)).rejects.toThrow("location");
  await expect(addCopies(db, bob, { printingId: shiny, finish: "Gold", condition: "Damaged", locationId: null, quantity: 1 })).rejects.toThrow("edition");
});

test("a loan moves the card and brings it back to where it was", async () => {
  const [ann, bob, cat] = await Promise.all(["Ann", "Bob", "Cat"].map(person));
  await befriend(ann, bob);
  await befriend(ann, cat);
  const box = await addLocation(db, ann, "Box", null);
  const [id] = await give(ann, 1, box);

  await requestLoan(db, bob, [id], "2027-01-31");
  await expect(requestLoan(db, bob, [id], null)).rejects.toThrow("Not all"); // already asked
  await requestLoan(db, cat, [id], null);
  const [bobs] = await loansOf(bob);
  const [cats] = await loansOf(cat);

  await expect(moveLoan(db, bob, bobs.id, "approve")).rejects.toThrow("moved on"); // borrowers can't approve
  await expect(moveLoan(db, cat, bobs.id, "cancel")).rejects.toThrow("doesn't exist");
  // Both approvals at once: exactly one may win.
  const results = await Promise.allSettled([bobs, cats].map((l) => moveLoan(db, ann, l.id, "approve")));
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const [won, borrower] = results[0].status === "fulfilled" ? [bobs, bob] : [cats, cat];

  await moveLoan(db, ann, won.id, "handOver");
  expect(await seenBy(ann, ann)).toMatchObject([{ holderId: borrower, place: null }]);
  await expect(deleteCopies(db, ann, [id])).rejects.toThrow("lent out");
  await expect(updateCopies(db, ann, [id], { locationId: box })).rejects.toThrow(); // Ann doesn't have it
  await expect(deleteLocation(db, ann, box)).rejects.toThrow("lent from here");
  const bag = await addLocation(db, borrower, "Bag", null);
  await updateCopies(db, borrower, [id], { locationId: bag });
  await setLocationHidden(db, borrower, bag, true);
  expect(await seenBy(ann, ann)).toMatchObject([{ place: null }]); // the borrower's hidden bag isn't named

  await moveLoan(db, ann, won.id, "returned");
  expect(await seenBy(ann, ann)).toMatchObject([{ holderId: ann, place: "Box" }]);
});

test("ending a friendship drops requests but keeps cards already lent on record", async () => {
  const [ann, bob] = await Promise.all(["Ann", "Bob"].map(person));
  await befriend(ann, bob);
  const [lent, asked] = await give(ann, 2);
  await requestLoan(db, bob, [lent], null);
  const [first] = await loansOf(ann);
  await moveLoan(db, ann, first.id, "approve");
  await moveLoan(db, ann, first.id, "handOver");
  await requestLoan(db, bob, [asked], null);
  await removeFriend(db, ann, (await listFriends(db, ann)).friends[0].friendshipId);
  for (const who of [ann, bob]) {
    expect((await loansOf(who)).map((l) => l.status).sort()).toEqual(["active", "cancelled"]);
  }
  await moveLoan(db, ann, first.id, "returned");
});

test("a promised copy doesn't block borrowing or removing the free ones", async () => {
  const [ann, bob, cat] = await Promise.all(["Ann", "Bob", "Cat"].map(person));
  await befriend(ann, bob);
  await befriend(ann, cat);
  const [promised] = await give(ann, 3);
  await requestLoan(db, cat, [promised], null);
  await moveLoan(db, ann, (await loansOf(cat))[0].id, "approve");

  const [forBob] = await seenBy(bob, ann);
  expect(forBob).toMatchObject({ count: 3, free: 2 });
  await requestLoan(db, bob, forBob.copyIds.slice(0, 1), null);
  expect(await seenBy(bob, ann)).toMatchObject([{ count: 3, free: 1 }]);
  const [forAnn] = await seenBy(ann, ann);
  await deleteCopies(db, ann, forAnn.copyIds.slice(0, forAnn.free));
  expect(await seenBy(ann, ann)).toMatchObject([{ count: 1, free: 0, copyIds: [promised] }]);
});

test("a borrower's locations are only named to their own friends", async () => {
  const [ann, bob, cat] = await Promise.all(["Ann", "Bob", "Cat"].map(person));
  await befriend(ann, bob);
  await befriend(ann, cat);
  const [id] = await give(ann);
  await requestLoan(db, bob, [id], null);
  const [{ id: loanId }] = await loansOf(bob);
  await moveLoan(db, ann, loanId, "approve");
  await moveLoan(db, ann, loanId, "handOver");
  const home = await addLocation(db, bob, "12 Elm Street", null);
  await updateCopies(db, bob, [id], { locationId: home });
  expect(await seenBy(ann, ann)).toMatchObject([{ place: "12 Elm Street" }]);
  expect(await seenBy(cat, ann)).toMatchObject([{ place: null }]);
  expect((await listCollection(db, cat, { location: home })).rows).toEqual([]);
});

test("the table filters, sorts and counts over all pages", async () => {
  const ann = await person("Ann");
  const box = await addLocation(db, ann, "Box", null);
  await give(ann, 2, box);
  await give(ann, 5);
  await addCopies(db, ann, { printingId: dull, finish: "Normal", condition: "Damaged", locationId: null, quantity: 1 });
  const counts = async (filter: CollectionFilter) => (await listCollection(db, ann, filter)).rows.map((r) => r.count);

  expect(await listCollection(db, ann, {})).toMatchObject({ entries: 3, cards: 8 });
  expect(await counts({ sort: "quantity" })).toEqual([1, 2, 5]);
  expect(await counts({ sort: "quantity", descending: true })).toEqual([5, 2, 1]);
  expect((await counts({ sort: "location" }))[0]).toBe(2); // cards with no location come last
  expect((await counts({ sort: "location", descending: true }))[0]).toBe(2);
  for (const sort of SORTS) expect(await counts({ sort })).toHaveLength(3);
  expect(await counts({ atLeast: 3 })).toEqual([5]);
  expect(await counts({ location: box })).toEqual([2]);
  expect(await counts({ location: "none", rarity: "dull" })).toEqual([1]);
  expect(await counts({ type: "3g pebble", set: "peb-001", name: "blue" })).toHaveLength(3);
  expect(await counts({ type: "50%" })).toEqual([]);
  expect(await counts({ type: "pebb" })).toHaveLength(3); // part of a word is fine while typing...
  expect(await counts({ type: "peb" })).toEqual([]); // ...unless it's a whole word in another type
  expect(await counts({ set: "Two" })).toEqual([]);
  expect(await listCollection(db, ann, { page: 2 })).toMatchObject({ rows: [] });

  const listed = async (filter: CollectionFilter) => (await writeList(db, ann, filter, "pebbles", "csv")).text;
  expect(await listed({})).toBe(`pebbles:${Array(8).fill("7").join(",")}`);
  expect(await listed({ atLeast: 3 })).toBe("pebbles:7,7,7,7,7");
});

test("reading a list finds cards by any of their ids and adds all or nothing", async () => {
  const [ann, bob] = await Promise.all(["Ann", "Bob"].map(person));
  const list = await readList(db, "pebbles:7,8,8,404");
  expect(list.unknown).toEqual(["404"]);
  expect(list.entries).toMatchObject([{ quantity: 3, suggested: shiny, printings: [{ code: "PEB-001" }, {}] }]);
  await expect(readList(db, "hello")).rejects.toThrow("Pebble list");
  await expect(readList(db, "pebbles:")).rejects.toThrow("no cards");

  const item = { printingId: shiny, finish: "Foil", condition: "Near Mint" as const, locationId: null, quantity: 3 };
  await expect(addMany(db, ann, [item, { ...item, finish: "Gold" }])).rejects.toThrow("edition");
  expect(await seenBy(ann, ann)).toEqual([]);
  const ids = await addMany(db, ann, [item, item]);
  expect(ids).toHaveLength(6);
  await expect(writeList(db, bob, { copyIds: ids }, "pebbles", "csv")).rejects.toThrow("None"); // not Bob's to see
});

test("a card that is still out stays listed, however long the history gets", async () => {
  const [ann, bob] = await Promise.all(["Ann", "Bob"].map(person));
  await befriend(ann, bob);
  const [out, ...others] = await give(ann, 61);
  await requestLoan(db, bob, [out], null);
  const [{ id }] = await loansOf(bob);
  await moveLoan(db, ann, id, "approve");
  await moveLoan(db, ann, id, "handOver");
  await requestLoan(db, bob, others, null);
  const page = (who: string, section: LoanSection, n: number) => listLoans(db, who, section, n);

  expect(await page(ann, "lending", 1)).toMatchObject({ total: 61, pages: 3, page: 1 });
  expect((await page(ann, "lending", 3)).rows.at(-1)).toMatchObject({ id, status: "active" });
  const seen = (await Promise.all([1, 2, 3].map((n) => page(bob, "borrowing", n)))).flatMap((p) => p.rows.map((r) => r.id));
  expect(new Set(seen).size).toBe(61); // nothing twice, nothing skipped

  await db.update(loan).set({ status: "declined" }).where(and(eq(loan.borrowerId, bob), ne(loan.id, id)));
  expect(await page(ann, "lending", 3)).toMatchObject({ total: 1, page: 1, rows: [{ id }] }); // that page is gone
  expect(await page(ann, "history", 1)).toMatchObject({ total: 60, pages: 3 });
  expect(await page(ann, "borrowing", 1)).toMatchObject({ total: 0, page: 1, rows: [] });
});

test("a friend's cards are listed by location, without what they hide", async () => {
  const [ann, bob, cat] = await Promise.all(["Ann", "Bob", "Cat"].map(person));
  await befriend(ann, bob);
  const house = await addLocation(db, ann, "House", null);
  const deck = await addLocation(db, ann, "Deck", house);
  const safe = await addLocation(db, ann, "Safe", house);
  await addLocation(db, ann, "Empty", null);
  await setLocationHidden(db, ann, safe, true);
  await give(ann, 2, deck);
  await give(ann, 4, safe);
  await give(ann, 1);
  await addCopies(db, ann, { printingId: dull, finish: "Normal", condition: "Damaged", locationId: house, quantity: 1 });
  const seen = async (viewer: string) => (await cardsByLocation(db, viewer, ann)).map((p) => [p.path, p.cards, p.cardIds.length]);
  expect(await seen(bob)).toEqual([["House", 3, 1], ["House / Deck", 2, 1], [null, 1, 1]]);
  expect((await listCollection(db, bob, { owner: ann, location: house })).cards).toBe(3); // what opening it shows
  expect(await seen(cat)).toEqual([]);
});
