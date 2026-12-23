import { and, asc, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { copy, friendship, loan, newFriendCode, user } from "@/db/schema";
import { UserError } from "./errors";

const involves = (userId: string) => or(eq(friendship.requesterId, userId), eq(friendship.addresseeId, userId));
const otherId = (userId: string) =>
  sql<string>`case when ${friendship.requesterId} = ${userId} then ${friendship.addresseeId} else ${friendship.requesterId} end`;

/** Subquery: ids of everyone this user is friends with. */
export const friendIds = (db: Db, userId: string) =>
  db.select({ id: otherId(userId).as("friend_id") }).from(friendship)
    .where(and(involves(userId), isNotNull(friendship.acceptedAt)));

/** Browsers with the app in view ask for news every 10 seconds. */
const ONLINE_SECONDS = 35;
/** Remembers that someone has the app open. */
export const markOnline = (db: Db, userId: string) =>
  db.update(user).set({ lastSeen: sql`now()` }).where(and(eq(user.id, userId), sql`(${user.lastSeen} is null or ${user.lastSeen} < now() - interval '10 seconds')`));

export async function listFriends(db: Db, userId: string) {
  const rows = await db.select({
    friendshipId: friendship.id,
    id: user.id,
    name: user.name,
    accepted: isNotNull(friendship.acceptedAt).mapWith(Boolean),
    /** Only friends may know. */
    online: sql<boolean>`${friendship.acceptedAt} is not null and coalesce(${user.lastSeen} > now() - make_interval(secs => ${ONLINE_SECONDS}), false)`,
    sentByMe: eq(friendship.requesterId, userId).mapWith(Boolean),
  }).from(friendship).innerJoin(user, eq(user.id, otherId(userId))).where(involves(userId)).orderBy(asc(user.name));
  return {
    friends: rows.filter((r) => r.accepted),
    incoming: rows.filter((r) => !r.accepted && !r.sentByMe),
    outgoing: rows.filter((r) => !r.accepted && r.sentByMe),
  };
}

export async function getFriendCode(db: Db, userId: string) {
  const [row] = await db.select({ code: user.friendCode }).from(user).where(eq(user.id, userId));
  return row.code;
}

export async function resetFriendCode(db: Db, userId: string) {
  await db.update(user).set({ friendCode: newFriendCode() }).where(eq(user.id, userId));
}

// shortcut: counts live in this process's memory, move to the database if the app ever runs as several processes.
const attempts = new Map<string, number[]>();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 10;

function limitAttempts(userId: string) {
  const recent = (attempts.get(userId) ?? []).filter((t) => t > Date.now() - WINDOW_MS);
  if (recent.length >= MAX_ATTEMPTS) throw new UserError("Too many tries. Wait ten minutes and try again.");
  attempts.set(userId, [...recent, Date.now()]);
}

export async function requestFriend(db: Db, userId: string, input: string) {
  limitAttempts(userId);
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const [target] = await db.select({ id: user.id }).from(user).where(eq(user.friendCode, code));
  if (!target) throw new UserError("No one has that friend code. Check it and try again.");
  if (target.id === userId) throw new UserError("That's your own code. Send it to a friend.");

  const added = await db.insert(friendship).values({ requesterId: userId, addresseeId: target.id })
    .onConflictDoNothing().returning();
  if (added.length) return;

  // A row already exists. If they asked first, entering their code is a yes.
  const accepted = await db.update(friendship).set({ acceptedAt: new Date() }).where(and(
    eq(friendship.requesterId, target.id), eq(friendship.addresseeId, userId), sql`${friendship.acceptedAt} is null`,
  )).returning();
  if (!accepted.length) throw new UserError("You're already friends, or your request is still waiting.");
}

export async function acceptFriend(db: Db, userId: string, friendshipId: number) {
  const rows = await db.update(friendship).set({ acceptedAt: new Date() }).where(and(
    eq(friendship.id, friendshipId), eq(friendship.addresseeId, userId), sql`${friendship.acceptedAt} is null`,
  )).returning();
  if (!rows.length) throw new UserError("That request is no longer there.");
}

/** Declines a request, withdraws one, or ends a friendship. Cards already promised or lent stay on record. */
export async function removeFriend(db: Db, userId: string, friendshipId: number) {
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(friendship).where(and(eq(friendship.id, friendshipId), involves(userId))).returning();
    if (!row) throw new UserError("That friend is no longer on your list.");
    const pair = [row.requesterId, row.addresseeId];
    await tx.update(loan).set({ status: "cancelled", updatedAt: new Date() }).where(and(
      eq(loan.status, "requested"),
      inArray(loan.borrowerId, pair),
      inArray(loan.copyId, tx.select({ id: copy.id }).from(copy).where(inArray(copy.ownerId, pair))),
    ));
  });
}
