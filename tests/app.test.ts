import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, expect, test, vi } from "vitest";
import { z } from "zod";
import { getCard, searchCards } from "@/core/cards";
import { saveCatalog } from "@/core/catalog";
import {
  addCopies, addLocation, deleteCopies, deleteLocation, listCollection, listLocations, setLocationHidden, updateCopies,
} from "@/core/collection";
import { acceptFriend, getFriendCode, listFriends, removeFriend, requestFriend, resetFriendCode } from "@/core/friends";
import { listLoans, moveLoan, requestLoan } from "@/core/loans";
import { db } from "@/db";
import { printing, user } from "@/db/schema";
import { type Catalog, defineGame } from "@/games/types";

// A made-up game, nothing like Yu-Gi-Oh. If the core runs it unchanged, the core knows no game.
const pebbles = defineGame({
  id: "pebbles",
  name: "Pebbles",
  attributes: z.object({ weight: z.number() }),
  loadCatalog: async (): Promise<Catalog<{ weight: number }>> => ({
    cards: [
      { externalId: "a", name: "Blue-Eyes Pébble", copyKey: "a", attributes: { weight: 3 }, imageUrl: null, thumbUrl: null },
      { externalId: "b", name: "Mud", copyKey: "b", attributes: { weight: 1 }, imageUrl: null, thumbUrl: null },
    ],
    printings: [
      { cardExternalId: "a", productId: 9001, code: "PEB-001", setName: "One", variant: "Shiny", label: null, url: "https://example.com", prices: { Foil: 2, Plain: null } },
      { cardExternalId: "a", productId: 9002, code: "PEB-001", setName: "One", variant: "Dull", label: null, url: "https://example.com", prices: {} },
    ],
    unmatched: [],
  }),
  describe: (a) => ({ typeLine: `Pebble, ${a.weight}g`, stats: [], text: "" }),
});
vi.mock("@/games", () => ({ getGame: () => pebbles }));

let shiny: number;
beforeAll(async () => {
  await saveCatalog(db, pebbles, await pebbles.loadCatalog(""));
  [{ id: shiny }] = await db.select().from(printing).where(eq(printing.productId, 9001));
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
const seenBy = async (viewer: string, ownerId: string) => (await listCollection(db, viewer, { ownerId })).rows;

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
  expect((await listCollection(db, ann, { locationId: house })).rows).toHaveLength(1);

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
  const [bobs] = await listLoans(db, bob);
  const [cats] = await listLoans(db, cat);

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
  const [first] = await listLoans(db, ann);
  await moveLoan(db, ann, first.id, "approve");
  await moveLoan(db, ann, first.id, "handOver");
  await requestLoan(db, bob, [asked], null);
  await removeFriend(db, ann, (await listFriends(db, ann)).friends[0].friendshipId);
  for (const who of [ann, bob]) {
    expect((await listLoans(db, who)).map((l) => l.status).sort()).toEqual(["active", "cancelled"]);
  }
  await moveLoan(db, ann, first.id, "returned");
});
