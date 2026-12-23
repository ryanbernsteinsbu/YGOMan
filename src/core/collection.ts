import { aliasedTable, and, type AnyColumn, asc, count, desc, eq, gte, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { card, copy, loan, location, locationPath, printing, user } from "@/db/schema";
import { codeMatches, hasWords, nameMatches, typeMatches } from "./cards";
import { type Condition, finishesOf } from "./conditions";
import { UserError } from "./errors";
import { friendIds } from "./friends";

/**
 * The one rule for who may see a card. Every query that shows cards must use it:
 * your own, those you're holding, and friends' cards that aren't hidden or in a hidden location.
 */
export const visibleTo = (db: Db, viewerId: string): SQL | undefined => or(
  eq(copy.ownerId, viewerId),
  eq(copy.holderId, viewerId),
  and(
    eq(copy.hidden, false),
    inArray(copy.ownerId, friendIds(db, viewerId)),
    or(
      isNull(copy.locationId),
      inArray(copy.locationId, db.select({ id: locationPath.id }).from(locationPath).where(eq(locationPath.hidden, false))),
    ),
  ),
);

const owner = aliasedTable(user, "owner");
const holder = aliasedTable(user, "holder");
export const PAGE_SIZE = 100;

/** Location names show to their owner and that person's friends, unless hidden. */
const placeVisibleTo = (db: Db, viewerId: string) => or(
  eq(locationPath.userId, viewerId),
  and(eq(locationPath.hidden, false), inArray(locationPath.userId, friendIds(db, viewerId))),
);

export const SORTS = ["name", "type", "set", "rarity", "condition", "quantity", "location", "owner"] as const;

export interface CollectionFilter {
  /** Name or set code. */
  name?: string;
  type?: string;
  /** Set name or code. */
  set?: string;
  rarity?: string;
  atLeast?: number;
  copyIds?: number[];
  /** Includes everything inside that location. */
  location?: number | "none";
  owner?: string;
  sort?: (typeof SORTS)[number];
  descending?: boolean;
  page?: number;
}

const collectionWhere = (db: Db, viewerId: string, f: CollectionFilter) => and(
  visibleTo(db, viewerId),
  f.name ? or(nameMatches(f.name), codeMatches(f.name)) : undefined,
  f.type ? typeMatches(f.type) : undefined,
  f.set ? or(hasWords(printing.setName, f.set), codeMatches(f.set), eq(printing.code, f.set.trim().toUpperCase())) : undefined,
  f.rarity ? hasWords(printing.variant, f.rarity) : undefined,
  f.owner ? eq(copy.ownerId, f.owner) : undefined,
  f.copyIds ? inArray(copy.id, f.copyIds) : undefined,
  f.location === "none" ? isNull(copy.locationId) : undefined,
  typeof f.location === "number"
    ? and(placeVisibleTo(db, viewerId), sql`${f.location} = any(${locationPath.ancestors})`) : undefined,
);

const columns = {
  cardId: card.id,
  name: card.name,
  typeLine: card.typeLine,
  printingId: printing.id,
  code: printing.code,
  setName: printing.setName,
  variant: printing.variant,
  label: printing.label,
  finish: copy.finish,
  condition: copy.condition,
  hidden: copy.hidden,
  ownerId: copy.ownerId,
  ownerName: owner.name,
  holderId: copy.holderId,
  holderName: holder.name,
  locationId: copy.locationId,
};

/** Identical cards in the same place come back as one row with a count. */
export async function listCollection(db: Db, viewerId: string, filter: CollectionFilter, pageSize = PAGE_SIZE) {
  // Free: with its owner, not promised to anyone, and not already asked for by this viewer.
  const free = sql`(${copy.holderId} = ${copy.ownerId} and not exists (select 1 from ${loan} where ${loan.copyId} = ${copy.id}
    and (${loan.status} in ('approved', 'active') or (${loan.status} = 'requested' and ${loan.borrowerId} = ${viewerId}))))`;
  const sorts: Record<(typeof SORTS)[number], (AnyColumn | SQL)[]> = {
    name: [card.name],
    type: [card.typeLine],
    set: [printing.code],
    rarity: [printing.variant],
    condition: [copy.condition, copy.finish],
    quantity: [count()],
    location: [sql`place`],
    owner: [owner.name],
  };
  const direction = filter.descending ? desc : asc;
  const rows = await db.select({
    ...columns,
    place: sql<string | null>`case when ${placeVisibleTo(db, viewerId)} then ${locationPath.path} end`.as("place"),
    count: count(),
    free: sql<number>`(count(*) filter (where ${free}))::int`,
    /** Free copies first, so taking some from the front takes ones that can move. */
    copyIds: sql<number[]>`array_agg(${copy.id} order by ${free} desc, ${copy.id})`,
    entries: sql<number>`(count(*) over ())::int`,
    cards: sql<number>`(sum(count(*)) over ())::int`,
  }).from(copy)
    .innerJoin(printing, eq(printing.id, copy.printingId))
    .innerJoin(card, eq(card.id, printing.cardId))
    .innerJoin(owner, eq(owner.id, copy.ownerId))
    .innerJoin(holder, eq(holder.id, copy.holderId))
    .leftJoin(locationPath, eq(locationPath.id, copy.locationId))
    .where(collectionWhere(db, viewerId, filter))
    .groupBy(...Object.values(columns), locationPath.userId, locationPath.hidden, locationPath.path)
    .having(gte(count(), filter.atLeast ?? 1))
    .orderBy(...sorts[filter.sort ?? "name"].map((c) => sql`${direction(c)} nulls last`), asc(card.name), asc(printing.code), sql`min(${copy.id})`)
    .limit(pageSize)
    .offset(((filter.page ?? 1) - 1) * pageSize);
  return { rows, entries: rows[0]?.entries ?? 0, cards: rows[0]?.cards ?? 0 };
}
export type CollectionRow = Awaited<ReturnType<typeof listCollection>>["rows"][number];

/** Every location this viewer may know about, for filtering. */
export const listVisibleLocations = (db: Db, viewerId: string) =>
  db.select({ id: locationPath.id, path: locationPath.path, userId: locationPath.userId, userName: user.name })
    .from(locationPath).innerJoin(user, eq(user.id, locationPath.userId))
    .where(placeVisibleTo(db, viewerId)).orderBy(asc(user.name), asc(locationPath.path));

/** The places where a friend keeps their cards, with what the viewer may see of them. Like the table's filter, a place includes everything inside it. */
export async function cardsByLocation(db: Db, viewerId: string, ownerId: string) {
  const [piles, places] = await Promise.all([
    db.select({ locationId: copy.locationId, cardId: card.id, count: count() }).from(copy)
      .innerJoin(printing, eq(printing.id, copy.printingId)).innerJoin(card, eq(card.id, printing.cardId))
      .where(and(visibleTo(db, viewerId), eq(copy.ownerId, ownerId)))
      .groupBy(copy.locationId, card.id).orderBy(asc(card.name)),
    db.select({ id: locationPath.id, path: locationPath.path, ancestors: locationPath.ancestors }).from(locationPath)
      .where(and(placeVisibleTo(db, viewerId), eq(locationPath.userId, ownerId))).orderBy(asc(locationPath.path)),
  ]);
  const within = new Map(places.map((p) => [p.id, p.ancestors]));
  return [...places, { id: null, path: null }].flatMap(({ id, path }) => {
    const inside = piles.filter((p) => (id === null ? p.locationId === null : p.locationId !== null && within.get(p.locationId)?.includes(id)));
    return inside.length ? [{ id, path, cards: inside.reduce((n, p) => n + p.count, 0), cardIds: [...new Set(inside.map((p) => p.cardId))].slice(0, 3) }] : [];
  });
}

/** How many of each card a filter matches, over all its pages. */
export async function countCards(db: Db, viewerId: string, filter: CollectionFilter) {
  const { rows } = await listCollection(db, viewerId, { ...filter, page: 1 }, 1_000_000);
  const counts = new Map<number, number>();
  for (const r of rows) counts.set(r.cardId, (counts.get(r.cardId) ?? 0) + r.count);
  const cards = await db.select().from(card).where(inArray(card.id, [...counts.keys()])).orderBy(asc(card.name));
  return cards.map((c) => ({ ...c, count: counts.get(c.id)! }));
}

export async function addCopies(db: Db, userId: string, input: {
  printingId: number; finish: string; condition: Condition; locationId: number | null; quantity: number;
}) {
  const { quantity, ...values } = input;
  const [found] = await db.select({ prices: printing.prices }).from(printing).where(eq(printing.id, input.printingId));
  if (!found) throw new UserError("That printing doesn't exist.");
  if (!finishesOf(found.prices).includes(input.finish)) throw new UserError("That printing doesn't come in that edition.");
  await requireOwnLocation(db, userId, input.locationId);
  const rows = await db.insert(copy)
    .values(Array.from({ length: quantity }, () => ({ ...values, ownerId: userId, holderId: userId })))
    .returning({ id: copy.id });
  return rows.map((r) => r.id);
}

/** The owner sets condition and visibility. Whoever has the card says where it is kept. */
export async function updateCopies(db: Db, userId: string, copyIds: number[], change: {
  condition?: Condition; hidden?: boolean; locationId?: number | null;
}) {
  if (change.locationId) await requireOwnLocation(db, userId, change.locationId);
  const ownerOnly = change.condition !== undefined || change.hidden !== undefined;
  await db.transaction(async (tx) => {
    const rows = await tx.update(copy).set(change).where(and(
      inArray(copy.id, copyIds),
      ownerOnly ? eq(copy.ownerId, userId) : undefined,
      change.locationId !== undefined ? eq(copy.holderId, userId) : undefined,
    )).returning({ id: copy.id });
    if (rows.length !== copyIds.length) throw new UserError("You can't change some of those cards. Reload and try again.");
  });
}

export async function deleteCopies(db: Db, userId: string, copyIds: number[]) {
  await db.transaction(async (tx) => {
    // Lock first, so a card can't be promised between this check and the delete.
    const mine = await tx.select({ id: copy.id }).from(copy)
      .where(and(inArray(copy.id, copyIds), eq(copy.ownerId, userId))).for("update");
    if (mine.length !== copyIds.length) throw new UserError("Those cards aren't all yours. Reload and try again.");
    const [promised] = await tx.select({ id: loan.id }).from(loan)
      .where(and(inArray(loan.copyId, copyIds), inArray(loan.status, ["approved", "active"]))).limit(1);
    if (promised) throw new UserError("One of those cards is promised or lent out. Finish that loan first.");
    await tx.delete(copy).where(inArray(copy.id, copyIds));
  });
}

// --- Locations ---

export const listLocations = (db: Db, userId: string) =>
  db.select({
    id: locationPath.id,
    path: locationPath.path,
    hidden: location.hidden,
    hiddenByParent: sql<boolean>`${locationPath.hidden} and not ${location.hidden}`,
    cards: db.$count(copy, eq(copy.locationId, locationPath.id)),
  }).from(locationPath).innerJoin(location, eq(location.id, locationPath.id))
    .where(eq(locationPath.userId, userId)).orderBy(asc(locationPath.path));

async function requireOwnLocation(db: Db, userId: string, id: number | null) {
  if (id === null) return;
  const [found] = await db.select({ id: location.id }).from(location).where(and(eq(location.id, id), eq(location.userId, userId)));
  if (!found) throw new UserError("That location isn't one of yours.");
}

export async function addLocation(db: Db, userId: string, name: string, parentId: number | null) {
  await requireOwnLocation(db, userId, parentId);
  const [row] = await db.insert(location).values({ userId, name, parentId }).returning({ id: location.id });
  return row.id;
}

export async function setLocationHidden(db: Db, userId: string, id: number, hidden: boolean) {
  await requireOwnLocation(db, userId, id);
  await db.update(location).set({ hidden }).where(eq(location.id, id));
}

/** Only empty locations go, so hidden cards can't become visible by losing their hidden box. */
export async function deleteLocation(db: Db, userId: string, id: number) {
  await requireOwnLocation(db, userId, id);
  const used = await db.$count(copy, eq(copy.locationId, id))
    + await db.$count(location, eq(location.parentId, id))
    + await db.$count(loan, and(eq(loan.fromLocationId, id), eq(loan.status, "active")));
  if (used) throw new UserError("Move everything out first, including cards lent from here.");
  await db.delete(location).where(eq(location.id, id));
}
