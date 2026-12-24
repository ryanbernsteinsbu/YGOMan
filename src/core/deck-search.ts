import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, lte, ne, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db";
import { card, playedWith, printing } from "@/db/schema";
import { getGame } from "@/games";
import { codeMatches, hasWords, isCurrent, nameMatches, toSearchName } from "./cards";
import { toDeckCard } from "./decks";
import { UserError } from "./errors";

const Text = z.string().trim().max(200).optional();
const Range = z.object({ min: z.number().int().min(0).max(99_999).optional(), max: z.number().int().min(0).max(99_999).optional() });
export const DeckQuery = z.object({
  game: z.string(),
  format: z.string(),
  name: Text,
  text: Text,
  set: Text,
  /** Allowed copies: 0 forbidden, 1 limited, 2 semi-limited, 3 unlimited. */
  limits: z.array(z.number().int()).max(10).optional(),
  points: Range.optional(),
  /** By filter id: chosen values, or a range. */
  fields: z.record(z.string(), z.union([z.array(z.string().max(50)).max(40), Range])).optional(),
  sort: z.string().optional(),
  page: z.number().int().min(1).max(1000).optional(),
});
export type DeckQuery = z.infer<typeof DeckQuery>;
const PAGE_SIZE = 40;

const between = (value: SQL, { min, max }: z.infer<typeof Range>) =>
  and(min === undefined ? undefined : gte(value, min), max === undefined ? undefined : and(gte(value, 0), lte(value, max)));

/** Cards a format allows. Only ever matches the version of a card which that format plays. */
export async function searchDeckCards(db: Db, q: DeckQuery) {
  const { deck } = getGame(q.game);
  if (!deck.formats.some((f) => f.id === q.format)) throw new UserError("That format doesn't exist.");
  const rule = sql`${card.formats} -> ${q.format}::text`;
  const limit = sql`(${rule} ->> 'limit')::int`;
  const points = sql`coalesce((${rule} ->> 'points')::int, 0)`;
  const number = (field: string) => sql`(${card.attributes} ->> ${field}::text)::int`;

  const fields = deck.filters.map((f) => {
    const value = q.fields?.[f.id];
    if (!value) return undefined;
    if (!Array.isArray(value)) return f.kind === "range" ? between(number(f.field), value) : undefined;
    if (!value.length || f.kind === "range") return undefined;
    return f.kind === "tags"
      ? sql`${card.attributes} -> ${f.field}::text @> ${JSON.stringify(value)}::jsonb`
      : inArray(sql`${card.attributes} ->> ${f.field}::text`, value);
  });
  // An old version of a card has no printings of its own, so sets are looked up through its family.
  const current = db.select({ family: card.family }).from(printing).innerJoin(card, eq(card.id, printing.cardId))
    .where(and(eq(card.game, q.game), q.set ? or(hasWords(printing.setName, q.set), codeMatches(q.set), ilike(printing.code, `${q.set.replace(/[\\%_]/g, "\\$&")}-%`)) : undefined));

  const sortField = deck.filters.find((f) => f.id === q.sort && f.kind === "range");
  const name = toSearchName(q.name ?? "");
  const page = q.page ?? 1;
  const rows = await db.select().from(card).where(and(
    eq(card.game, q.game),
    isNotNull(rule),
    q.name ? nameMatches(q.name) : undefined,
    q.text ? hasWords(card.rulesText, q.text) : undefined,
    q.set ? inArray(card.family, current) : undefined,
    q.limits?.length ? inArray(limit, q.limits) : undefined,
    q.points ? between(points, q.points) : undefined,
    ...fields,
  )).orderBy(
    ...(sortField ? [sql`${desc(number(sortField.field))} nulls last`] : q.sort === "points" ? [desc(points)] : q.sort === "price" ? [sql`${desc(card.price)} nulls last`] : []),
    ...(name ? [sql`case when ${card.searchName} = ${name} then 0 when starts_with(${card.searchName}, ${name}) then 1 else 2 end`] : []),
    asc(card.name), asc(card.id),
  ).limit(PAGE_SIZE + 1).offset((page - 1) * PAGE_SIZE);
  return { cards: rows.slice(0, PAGE_SIZE).map(toDeckCard), hasMore: rows.length > PAGE_SIZE };
}

/** `shares` says by card how many of the decks with the first card play it too, out of `decks`. */
interface RelatedGroup { name: string; ids: number[]; shares?: Record<number, number>; decks?: number }
const MAX_PLAYED_WITH = 30;

/**
 * Cards that belong with this one: from its archetypes, or whatever its game calls related, and then others that
 * tournament decks play with it. With a format, only cards from that format.
 */
export async function relatedCards(db: Db, cardId: number, format: string | null) {
  const [from] = await db.select().from(card).where(eq(card.id, cardId));
  if (!from) throw new UserError("That card doesn't exist.");
  const related = getGame(from.game).duel?.related;
  const traits = (c: { traits: Record<string, string[]> }) => (related ? c.traits[related.trait] ?? [] : []);
  const names = traits(toDeckCard(from));
  const [played] = await db.select().from(playedWith).where(and(eq(playedWith.game, from.game), eq(playedWith.family, from.family)));
  const share = new Map(played?.partners.map((p) => [p.family, p.share]));
  if (!names.length && !share.size) return { groups: [], cards: {} };
  const rows = await db.select().from(card).where(and(
    eq(card.game, from.game), ne(card.family, from.family),
    or(
      related && names.length ? sql`${card.attributes} -> ${related.field}::text ?| array[${sql.join(names.map((name) => sql`${name}`), sql`, `)}]::text[]` : undefined,
      share.size ? inArray(card.family, [...share.keys()]) : undefined,
    ),
    format === null ? isCurrent : sql`${card.formats} ? ${format}`,
  )).orderBy(asc(card.name));
  const cards = new Map(rows.map((row) => [row.family, toDeckCard(row)]));
  const groups: RelatedGroup[] = names.map((name) => ({ name, ids: [...cards.values()].flatMap((c) => (traits(c).includes(name) ? [c.id] : [])) }));
  const partners = [...share].flatMap(([family, share]) => { const c = cards.get(family); return c && !traits(c).some((t) => names.includes(t)) ? [{ id: c.id, share }] : []; }).slice(0, MAX_PLAYED_WITH);
  if (partners.length) groups.push({ name: "Often played with it", ids: partners.map((p) => p.id), shares: Object.fromEntries(partners.map((p) => [p.id, p.share])), decks: played.decks });
  const shown = new Set(groups.flatMap((g) => g.ids));
  return { groups, cards: Object.fromEntries([...cards.values()].filter((c) => shown.has(c.id)).map((c) => [c.id, c])) };
}
export type Related = Awaited<ReturnType<typeof relatedCards>>;

const HOUR_MS = 3_600_000;
const kept = new Map<string, { until: number; value: Promise<unknown> }>();
/** Both lists below read every card, which is most of the work of opening a deck. They only change when cards are imported. */
function hourly<T>(key: string, read: () => Promise<T>): Promise<T> {
  const old = kept.get(key);
  if (old && old.until > Date.now()) return old.value as Promise<T>;
  const value = read();
  kept.set(key, { until: Date.now() + HOUR_MS, value });
  value.catch(() => kept.delete(key));
  return value;
}

export const listSetNames = (db: Db, game: string) => hourly(`sets ${game}`, async () =>
  (await db.selectDistinct({ name: printing.setName }).from(printing).innerJoin(card, eq(card.id, printing.cardId))
    .where(eq(card.game, game)).orderBy(asc(printing.setName))).map((r) => r.name));

/** By filter id: every set of tags that real cards have. */
export const listTagCombos = (db: Db, gameId: string): Promise<Record<string, string[][]>> => hourly(`tags ${gameId}`, async () => {
  const filters = getGame(gameId).deck.filters.filter((f) => f.kind === "tags");
  return Object.fromEntries(await Promise.all(filters.map(async (f) => {
    const rows = await db.selectDistinct({ tags: sql<string[]>`${card.attributes} -> ${f.field}::text` }).from(card)
      .where(and(eq(card.game, gameId), sql`${card.formats} <> '{}'`));
    return [f.id, rows.map((r) => r.tags)];
  })));
});
