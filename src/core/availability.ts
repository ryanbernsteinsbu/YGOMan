import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { card, copy, loan, printing, user } from "@/db/schema";
import { visibleTo } from "./collection";

/** For each different card in a list: how many you have, how many friends could lend, and what is missing. */
export async function compareWithCollections(db: Db, viewerId: string, ids: number[]) {
  if (!ids.length) return [];
  const listed = await db.select({ id: card.id, game: card.game, name: card.name, typeLine: card.typeLine, family: card.family, price: card.price }).from(card).where(inArray(card.id, [...new Set(ids)]));
  const need = Map.groupBy(ids, (id) => id);
  // People own today's card, whichever version of its text the list plays.
  const families = Map.groupBy(listed, (c) => `${c.game} ${c.family}`);
  const promised = sql<boolean>`exists (select 1 from ${loan} where ${loan.copyId} = ${copy.id} and ${loan.status} in ('approved', 'active'))`;
  const owned = await db.select({ game: card.game, family: card.family, ownerId: copy.ownerId, ownerName: user.name, holderId: copy.holderId, promised }).from(copy)
    .innerJoin(printing, eq(printing.id, copy.printingId)).innerJoin(card, eq(card.id, printing.cardId)).innerJoin(user, eq(user.id, copy.ownerId))
    .where(and(visibleTo(db, viewerId), inArray(card.family, listed.map((c) => c.family))));
  const byFamily = Map.groupBy(owned, (o) => `${o.game} ${o.family}`);
  return [...families].map(([family, versions]) => {
    const copies = byFamily.get(family) ?? [];
    const wanted = versions.reduce((n, c) => n + need.get(c.id)!.length, 0);
    // A borrowed card is with you, so it counts. One you promised to someone doesn't.
    const have = copies.filter((c) => c.holderId === viewerId && (c.ownerId !== viewerId || !c.promised)).length;
    const lent = copies.filter((c) => c.ownerId === viewerId && (c.holderId !== viewerId || c.promised)).length;
    const free = copies.filter((c) => c.ownerId !== viewerId && c.holderId === c.ownerId && !c.promised);
    const friends = [...Map.groupBy(free, (c) => c.ownerId)].map(([id, theirs]) => ({ id, name: theirs[0].ownerName, count: theirs.length }));
    const { id, name, typeLine, price } = versions[0];
    const short = Math.max(0, wanted - have);
    const borrow = Math.min(short, free.length);
    return { id, name, typeLine, price, wanted, have, lent, friends, borrow, missing: short - borrow };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
