import { and, type AnyColumn, asc, eq, ilike, like, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db";
import { card, printing } from "@/db/schema";
import { getGame } from "@/games";
import { UserError } from "./errors";

/** "Blue-Eyes" and "blue eyes" should find each other. */
export const toSearchName = (s: string) =>
  s.normalize("NFKD").replace(/[\u0300-\u036f'’.]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Every typed word must appear somewhere in the text. */
export const hasWords = (column: AnyColumn, words: string): SQL | undefined =>
  and(...words.split(/\s+/).filter(Boolean).map((w) => ilike(column, `%${w.replace(/[\\%_]/g, "\\$&")}%`)));

/** Like hasWords, but a word that some type has in full must match in full: "spell" isn't Spellcaster. */
export const typeMatches = (query: string): SQL | undefined =>
  and(...query.split(/\s+/).filter(Boolean).map((word) => {
    const whole = sql`${card.typeLine} ~* ${`\\m${word.replace(/[^\w]/g, "\\$&")}\\M`}`;
    return or(whole, and(hasWords(card.typeLine, word), sql`not exists (select 1 from ${card} where ${whole})`));
  }));

export const nameMatches = (query: string): SQL | undefined => {
  const words = toSearchName(query);
  return words ? hasWords(card.searchName, words) : ilike(card.name, `%${query.trim().replace(/[\\%_]/g, "\\$&")}%`);
};

/** A set code, whole or started ("MACR-EN036", "macr-"), or a TCGplayer product number. */
export const codeMatches = (query: string): SQL | undefined => {
  const q = query.trim();
  const code = /^[a-z0-9]+-[a-z0-9]*$/i.test(q) ? like(printing.code, `${q.toUpperCase()}%`) : undefined;
  const product = /^\d{4,9}$/.test(q) ? eq(printing.productId, Number(q)) : undefined;
  return code || product ? or(code, product) : undefined;
};

/** Leaves out old text versions, which nobody owns as such. */
export const isCurrent = eq(card.family, card.externalId);

export interface CardHit {
  cardId: number;
  name: string;
  typeLine: string;
  /** Set when the search was for a code, so the exact printing is already known. */
  printing: { id: number; code: string; variant: string; label: string | null } | null;
}

const LIMIT = 24;

export async function searchCards(db: Db, query: string): Promise<CardHit[]> {
  if (query.trim().length < 2) return [];
  const byCode = codeMatches(query);
  const printings = byCode
    ? await db.select({ card, printing }).from(printing).innerJoin(card, eq(card.id, printing.cardId))
        .where(byCode).orderBy(asc(printing.code), asc(printing.variant), asc(printing.id)).limit(LIMIT)
    : [];
  if (printings.length) return printings.map((r) => ({ ...hit(r.card), printing: pick(r.printing) }));

  const name = toSearchName(query);
  const cards = await db.select().from(card).where(and(nameMatches(query), isCurrent)).orderBy(
    sql`case when ${card.searchName} = ${name} then 0 when starts_with(${card.searchName}, ${name}) then 1 else 2 end`,
    asc(card.name),
  ).limit(LIMIT);
  return cards.map((c) => ({ ...hit(c), printing: null }));
}

const hit = (c: typeof card.$inferSelect) => ({
  cardId: c.id,
  name: c.name,
  typeLine: c.typeLine,
});

const pick = ({ id, code, variant, label }: typeof printing.$inferSelect) => ({ id, code, variant, label });

export async function getCard(db: Db, id: number) {
  const [found] = await db.select().from(card).where(eq(card.id, id));
  if (!found) throw new UserError("That card doesn't exist.");
  const printings = await db.select().from(printing).where(eq(printing.cardId, id))
    .orderBy(asc(printing.code), asc(printing.variant), asc(printing.id));
  const game = getGame(found.game);
  return { id: found.id, name: found.name, game: game.name, ...game.describe(found.attributes), printings };
}
export type CardDetail = Awaited<ReturnType<typeof getCard>>;
