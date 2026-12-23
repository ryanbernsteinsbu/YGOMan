import { aliasedTable, and, asc, count, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { card, copy, type CONDITIONS, loan, location, locationPath, printing, user } from "@/db/schema";
import { codeMatches, nameMatches } from "./cards";
import { UserError } from "./errors";
import { friendIds } from "./friends";

export type Condition = (typeof CONDITIONS)[number];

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
export const PAGE_SIZE = 50;

export interface CollectionFilter {
  query?: string;
  ownerId?: string;
  locationId?: number;
  page?: number;
}

/** Identical cards in the same place come back as one row with a count. */
export async function listCollection(db: Db, viewerId: string, filter: CollectionFilter) {
  const page = filter.page ?? 1;
  // A location's name is only shown if it's yours or not hidden.
  const place = sql<string | null>`case when ${locationPath.userId} = ${viewerId} or not ${locationPath.hidden} then ${locationPath.path} end`;
  const columns = {
    cardId: card.id,
    name: card.name,
    printingId: printing.id,
    code: printing.code,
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
  const where = and(
    visibleTo(db, viewerId),
    filter.query ? or(nameMatches(filter.query), codeMatches(filter.query)) : undefined,
    filter.ownerId ? eq(copy.ownerId, filter.ownerId) : undefined,
    filter.locationId ? sql`${filter.locationId} = any(${locationPath.ancestors})` : undefined,
  );
  const rows = await db.select({
    ...columns,
    place,
    count: count(),
    copyIds: sql<number[]>`array_agg(${copy.id} order by ${copy.id})`,
  }).from(copy)
    .innerJoin(printing, eq(printing.id, copy.printingId))
    .innerJoin(card, eq(card.id, printing.cardId))
    .innerJoin(owner, eq(owner.id, copy.ownerId))
    .innerJoin(holder, eq(holder.id, copy.holderId))
    .leftJoin(locationPath, eq(locationPath.id, copy.locationId))
    .where(where)
    .groupBy(...Object.values(columns), locationPath.userId, locationPath.hidden, locationPath.path)
    .orderBy(asc(card.name), asc(printing.code), asc(owner.name), sql`min(${copy.id})`)
    .limit(PAGE_SIZE + 1)
    .offset((page - 1) * PAGE_SIZE);
  return { rows: rows.slice(0, PAGE_SIZE), hasMore: rows.length > PAGE_SIZE };
}
export type CollectionRow = Awaited<ReturnType<typeof listCollection>>["rows"][number];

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

/** TCGplayer lists some printings without prices, which leaves their edition unknown. */
export const finishesOf = (prices: Record<string, number | null>) => {
  const finishes = Object.keys(prices);
  return finishes.length ? finishes : ["Normal"];
};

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
