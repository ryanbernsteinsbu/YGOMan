import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { card, playedWith } from "@/db/schema";

/** `share` is how many of the decks with the one card also play this one, from 0 to 1. */
export interface Partner { family: string; share: number }

const MIN_TOGETHER = 3;
const MIN_SHARE = 0.2;
const MAX_PARTNERS = 60;

/**
 * For every card, what is played with it. A card that is in many of its decks but few others comes first, so cards
 * that go into every deck don't push out the ones that belong together.
 */
export function findPartners(decks: string[][]) {
  const total = new Map<string, number>();
  const together = new Map<string, Map<string, number>>();
  for (const deck of decks) {
    const cards = [...new Set(deck)];
    for (const a of cards) {
      total.set(a, (total.get(a) ?? 0) + 1);
      const row = together.get(a) ?? new Map<string, number>();
      together.set(a, row);
      for (const b of cards) if (a !== b) row.set(b, (row.get(b) ?? 0) + 1);
    }
  }
  return [...together].flatMap(([family, row]) => {
    const inDecks = total.get(family)!;
    const partners = [...row].flatMap(([other, n]) => {
      const share = n / inDecks;
      const moreThanUsual = share / (total.get(other)! / decks.length);
      return n >= MIN_TOGETHER && share >= MIN_SHARE && moreThanUsual > 1 ? [{ family: other, share: Math.round(share * 100) / 100, score: share * Math.log2(moreThanUsual) }] : [];
    }).sort((a, b) => b.score - a.score).slice(0, MAX_PARTNERS);
    return partners.length ? [{ family, decks: inDecks, partners: partners.map(({ family, share }): Partner => ({ family, share })) }] : [];
  });
}

/** Replaces what is known for this game. `decks` hold the cards' list ids. */
export async function savePlayedWith(db: Db, game: string, decks: string[][]) {
  if (!decks.length) throw new Error("There are no decks; keeping the old ones.");
  const rows = await db.select({ family: card.family, listIds: card.listIds }).from(card).where(eq(card.game, game));
  const family = new Map(rows.flatMap((c) => c.listIds.map((id) => [id, c.family] as const)));
  const found = findPartners(decks.map((deck) => deck.flatMap((id) => family.get(id) ?? [])));
  await db.transaction(async (tx) => {
    await tx.delete(playedWith).where(eq(playedWith.game, game));
    for (let i = 0; i < found.length; i += 500) await tx.insert(playedWith).values(found.slice(i, i + 500).map((row) => ({ ...row, game })));
  });
  return found.length;
}
