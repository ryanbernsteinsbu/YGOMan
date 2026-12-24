import { randomBytes } from "node:crypto";
import { and, arrayContains, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { replay, replayStep } from "@/db/schema";
import type { DuelState } from "./duel-rules";
import type { Duelist } from "./duels";
import { UserError } from "./errors";
import { replayView, stepBetween } from "./replay-rules";

export interface ReplayPlayer { id: string; name: string; deck: string | null }

/** The winner of a game nobody won. */
export const DRAW = 2;
/** How long a finished game stays that nobody saved. */
export const KEEP_DAYS = 7;
const saved = sql`cardinality(${replay.savedBy}) > 0`;
const recent = sql`${replay.endedAt} > now() - make_interval(days => ${KEEP_DAYS})`;
/** Only finished games: before that, a replay would show the opponent's hand. */
const watchable = and(isNotNull(replay.endedAt), sql`(${saved} or ${recent})`);

export async function startReplay(tx: Db, game: string, players: Duelist[], state: DuelState) {
  const token = randomBytes(12).toString("base64url");
  await tx.insert(replay).values({
    token, game, formats: players.flatMap((p) => p.deck?.format ?? []), players: players.map(({ id, name, deck }) => ({ id, name, deck: deck?.name ?? null })), first: replayView(state, 0),
  });
  return token;
}

/** Records each state after the first as a step. */
export async function addSteps(tx: Db, token: string, states: DuelState[]) {
  const steps = states.slice(1).flatMap((state, i) => stepBetween(states[i], state) ?? []);
  if (steps.length) await tx.insert(replayStep).values(steps.map((step) => ({ replay: token, step })));
}

/** The ids of all cards on the table or in the log at any time. */
const cardsSeen = (token: string) => sql`array(select distinct id::int from (
  select ${replay.first} as part from ${replay} where ${replay.token} = ${token} union all select ${replayStep.step} from ${replayStep} where ${replayStep.replay} = ${token}
) parts, lateral (select jsonb_path_query(part, '$.zones.*.cards[*].id') union all select jsonb_path_query(part, '$.log[*].ids[*]')) ids(id) where jsonb_typeof(id) = 'number')`;

/** Closes the recording of a game that is over or was left. Games without a first turn aren't worth keeping. Also clears out old ones. */
export async function endReplay(tx: Db, token: string | null, state: DuelState | null) {
  if (token && !state?.turn) await tx.delete(replay).where(eq(replay.token, token));
  else if (token && state) await tx.update(replay).set({ cards: cardsSeen(token), winner: state.draw ? DRAW : state.winner, turns: state.turn, endedAt: new Date() }).where(and(eq(replay.token, token), sql`${replay.endedAt} is null`));
  await tx.delete(replay).where(and(isNotNull(replay.endedAt), sql`not ${saved}`, sql`not ${recent}`));
}

/** A finished game, for anyone with the link. */
export async function getReplay(db: Db, token: string) {
  const [row] = await db.select().from(replay).where(and(eq(replay.token, token), watchable));
  if (!row) return null;
  const steps = await db.select({ step: replayStep.step }).from(replayStep).where(eq(replayStep.replay, token)).orderBy(asc(replayStep.id));
  return { ...row, steps: steps.map((s) => s.step) };
}

/** People without an account may load pictures of cards in finished games, because anyone with the link can watch those. */
export const isCardInReplay = async (db: Db, cardId: number) => await db.$count(replay, and(arrayContains(replay.cards, [cardId]), watchable)) > 0;

const played = (userId: string) => sql`${replay.players} @> ${JSON.stringify([{ id: userId }])}::jsonb`;

/** Your finished games, newest first. Decks of the other player stay out of it. */
export const listReplays = async (db: Db, userId: string) =>
  (await db.select({ token: replay.token, players: replay.players, winner: replay.winner, turns: replay.turns, endedAt: replay.endedAt, savedBy: replay.savedBy })
    .from(replay).where(and(played(userId), watchable)).orderBy(desc(replay.endedAt)).limit(100))
    .map(({ players, savedBy, endedAt, ...r }) => ({
      ...r, endedAt: endedAt!, solo: players[0].id === players[1]?.id, names: players.map((p) => p.name), seat: players.findIndex((p) => p.id === userId),
      decks: players.filter((p) => p.id === userId).map((p) => p.deck), saved: savedBy.includes(userId), savedByOther: savedBy.some((id) => id !== userId),
    }));

/** Keeps a game for good, or lets it go again. It stays as long as one of its players keeps it. */
export async function saveReplay(db: Db, userId: string, token: string, keep: boolean) {
  const others = sql`array_remove(${replay.savedBy}, ${userId})`;
  const done = await db.update(replay).set({ savedBy: keep ? sql`array_append(${others}, ${userId})` : others }).where(and(eq(replay.token, token), played(userId), watchable)).returning({ token: replay.token });
  if (!done.length) throw new UserError("That replay isn't there any more.");
}

/** Old enough to be deleted, unless someone saved it. */
export const isExpired = (endedAt: Date, now = Date.now()) => now - endedAt.getTime() > KEEP_DAYS * 86_400_000;
