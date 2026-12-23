import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, inArray, ne, not, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import type { Db } from "@/db";
import { card, deck, sharedDeck, user } from "@/db/schema";
import { getGame } from "@/games";
import type { CardList, GameModule } from "@/games/types";
import { allIds, type Cards, type DeckCard, type DeckDoc, type DeckKind, emptyDeck, MAX_ZONE } from "./deck-rules";
import { UserError } from "./errors";
import { friendIds } from "./friends";
import { cardsByListId, parseList } from "./lists";

export function toDeckCard(c: typeof card.$inferSelect): DeckCard {
  const game = getGame(c.game);
  const { stats, text, typeLine, icons } = game.describe(c.attributes);
  const group = game.groupOf(c.attributes);
  const attributes = c.attributes as Record<string, number | null>;
  return {
    id: c.id, name: c.name, typeLine, stats, text, icons, suggestedFlags: game.suggestFlags(c.attributes), price: c.price, copyKey: c.copyKey, formats: c.formats,
    traits: game.traitsOf(c.attributes), zone: game.zoneOf(c.attributes), group: group?.group ?? null, part: group?.part ?? null,
    values: Object.fromEntries(game.deck.filters.filter((f) => f.kind === "range").map((f) => [f.id, attributes[f.field] ?? null])),
  };
}

export async function loadDeckCards(db: Db, ids: number[]): Promise<Cards> {
  const rows = ids.length ? await db.select().from(card).where(inArray(card.id, [...new Set(ids)])) : [];
  return Object.fromEntries(rows.map((c) => [c.id, toDeckCard(c)]));
}

/**
 * Picks the version of each card a format plays: the old text in Edison, today's in TCG.
 * Cards the format doesn't allow in any version stay as they are.
 */
export async function cardsForFormat(db: Db, gameId: string, ids: number[], format: string) {
  const given = alias(card, "given");
  const rows = ids.length
    ? await db.select({ from: given.id, card }).from(given)
        .innerJoin(card, and(eq(card.game, given.game), eq(card.family, given.family)))
        .where(and(eq(given.game, gameId), inArray(given.id, [...new Set(ids)])))
    : [];
  const swaps: Record<number, number> = {};
  const cards: Cards = {};
  for (const [from, versions] of Map.groupBy(rows, (r) => r.from)) {
    const best = versions.find((v) => v.card.formats[format]) ?? versions.find((v) => v.card.family === v.card.externalId) ?? versions[0];
    if (best.card.id !== from) swaps[from] = best.card.id;
    cards[best.card.id] = toDeckCard(best.card);
  }
  return { swaps, cards };
}

// --- Saved decks ---

/** What a browser may send as a deck. */
export const DeckInput = z.object({
  name: z.string().trim().max(100).transform((name) => name || "Untitled deck"),
  doc: z.object({
    format: z.string(),
    pointCap: z.number().int().min(0).max(100_000),
    zones: z.record(z.string(), z.array(z.number().int().positive()).max(MAX_ZONE)),
    flags: z.record(z.string().regex(/^\d+$/), z.array(z.string().max(40)).max(30)),
    mainMin: z.number().int().min(1).max(100).optional(),
  }),
});

const readableBy = (db: Db, viewerId: string) =>
  or(eq(deck.userId, viewerId), and(eq(deck.shared, true), inArray(deck.userId, friendIds(db, viewerId))));

const NEW_NAMES = { deck: "New deck", cube: "New cube" };
/** A new deck or cube nobody did anything with yet. No list shows these. */
const untouched = and(
  inArray(deck.name, Object.values(NEW_NAMES)), ne(deck.kind, "drafted"), eq(deck.notes, ""),
  sql`not jsonb_path_exists(${deck.doc}, '$.zones.*[*]')`,
)!;

/** Opens an empty deck: the one they left untouched last time, or else a new one. */
export async function startDeck(db: Db, userId: string, gameId: string, kind: keyof typeof NEW_NAMES) {
  const [blank] = await db.select({ id: deck.id }).from(deck).where(and(eq(deck.userId, userId), eq(deck.game, gameId), eq(deck.kind, kind), untouched)).limit(1);
  return blank?.id ?? createDeck(db, userId, gameId, NEW_NAMES[kind], kind);
}

export const listDecks = (db: Db, viewerId: string) =>
  db.select({
    id: deck.id, kind: deck.kind, name: deck.name, game: deck.game, doc: deck.doc, shared: deck.shared, updatedAt: deck.updatedAt,
    userId: deck.userId, userName: user.name,
  }).from(deck).innerJoin(user, eq(user.id, deck.userId)).where(and(readableBy(db, viewerId), not(untouched))).orderBy(desc(deck.updatedAt), asc(deck.id));

export async function getDeck(db: Db, viewerId: string, id: number) {
  const [row] = await db.select({ deck, userName: user.name }).from(deck).innerJoin(user, eq(user.id, deck.userId))
    .where(and(eq(deck.id, id), readableBy(db, viewerId)));
  return row ? { ...row.deck, userName: row.userName } : null;
}

export async function createDeck(db: Db, userId: string, gameId: string, name: string, kind: DeckKind = "deck", doc?: DeckDoc, notes = "") {
  const game = getGame(gameId);
  const [row] = await db.insert(deck).values({ userId, kind, game: game.id, name, notes, doc: doc ?? emptyDeck(game.deck) }).returning({ id: deck.id });
  return row.id;
}

export interface DeckSave { name: string; notes: string; shared: boolean; doc: DeckDoc }

/** Saves over exactly the version the browser last saw. Returns the new version. */
export async function saveDeck(db: Db, userId: string, id: number, version: number, save: DeckSave) {
  const [old] = await db.select({ game: deck.game }).from(deck).where(and(eq(deck.id, id), eq(deck.userId, userId)));
  if (!old) throw new UserError("That deck doesn't exist any more.");
  await checkDoc(db, getGame(old.game), save.doc);
  const [saved] = await db.update(deck).set({ ...save, version: version + 1, updatedAt: new Date() })
    .where(and(eq(deck.id, id), eq(deck.userId, userId), eq(deck.version, version))).returning({ version: deck.version });
  if (!saved) throw new UserError("This deck was changed in another tab or device. Reload to get that version.");
  return saved.version;
}

/** The browser enforces the format's rules, because decks may break them. This only keeps nonsense out. */
async function checkDoc(db: Db, game: GameModule, doc: DeckDoc) {
  const zones = game.deck.zones.map((z) => z.id);
  if (!game.deck.formats.some((f) => f.id === doc.format) || Object.keys(doc.zones).some((z) => !zones.includes(z))) {
    throw new UserError("That deck doesn't fit this game.");
  }
  const ids = [...new Set(allIds(doc))];
  if (ids.length && await db.$count(card, and(eq(card.game, game.id), inArray(card.id, ids))) !== ids.length) {
    throw new UserError("That deck has cards that don't exist.");
  }
}

export async function deleteDeck(db: Db, userId: string, id: number) {
  const rows = await db.delete(deck).where(and(eq(deck.id, id), eq(deck.userId, userId))).returning({ id: deck.id });
  if (!rows.length) throw new UserError("That deck doesn't exist any more.");
}

// --- Share links ---

/** Copies a deck this person can see into their own. */
export async function copyDeck(db: Db, userId: string, id: number) {
  const from = await getDeck(db, userId, id);
  if (!from) throw new UserError("That deck doesn't exist any more.");
  return createDeck(db, userId, from.game, from.name, from.kind, from.doc, from.notes);
}

/** Freezes a copy of a deck and returns the token for its link. Sharing the same deck again reuses the link. */
export async function shareDeck(db: Db, userId: string, gameId: string, kind: DeckKind, { name, doc }: z.infer<typeof DeckInput>) {
  const game = getGame(gameId);
  await checkDoc(db, game, doc);
  const [same] = await db.select({ token: sharedDeck.token }).from(sharedDeck)
    .where(and(eq(sharedDeck.userId, userId), eq(sharedDeck.game, game.id), eq(sharedDeck.kind, kind), eq(sharedDeck.name, name), eq(sharedDeck.doc, doc)));
  if (same) return same.token;
  const token = randomBytes(12).toString("base64url");
  await db.insert(sharedDeck).values({ token, userId, kind, game: game.id, name, doc });
  return token;
}

export const getSharedDeck = async (db: Db, token: string) =>
  (await db.select({ kind: sharedDeck.kind, game: sharedDeck.game, name: sharedDeck.name, doc: sharedDeck.doc }).from(sharedDeck).where(eq(sharedDeck.token, token)))[0] ?? null;

export async function copySharedDeck(db: Db, userId: string, token: string) {
  const shared = await getSharedDeck(db, token);
  if (!shared) throw new UserError("That shared deck doesn't exist any more.");
  return createDeck(db, userId, shared.game, shared.name, shared.kind, shared.doc);
}

/** Visitors without an account may only load pictures of cards that are in some shared deck. */
export const isCardShared = async (db: Db, cardId: number) =>
  await db.$count(sharedDeck, sql`jsonb_path_exists(${sharedDeck.doc}, '$.zones.*[*] ? (@ == $id)', jsonb_build_object('id', ${cardId}::int))`) > 0;

// --- Deck lists ---

const MAX_CARDS = MAX_ZONE; // so any list that can be read can also be saved

/** Reads a deck list into zones, keeping its order, even if it breaks the format's rules. */
export async function readDeckList(db: Db, text: string, format: string | null) {
  const { game, list } = parseList(text);
  const wanted = Object.values(list).flat();
  if (wanted.length > MAX_CARDS) throw new UserError(`That list has ${wanted.length} cards, too many to read.`);
  const found = await findByListId(db, game.id, wanted);
  const chosen = format ?? game.deck.formats[0].id;
  const { swaps, cards } = await cardsForFormat(db, game.id, [...found.values()], chosen);
  const zones: Record<string, number[]> = Object.fromEntries(game.deck.zones.map((z) => [z.id, []]));
  for (const [zone, listIds] of Object.entries(list)) {
    for (const listId of listIds) {
      const known = found.get(listId);
      if (known === undefined) continue;
      const id = swaps[known] ?? known;
      // Some programs put extra deck cards under main. A card's own zone wins, except in the side deck.
      const target = game.deck.zones.find((z) => z.id === zone);
      const home = target?.any ? zone : cards[id].zone;
      if (home) zones[home].push(id);
    }
  }
  return { game: game.id, format: chosen, zones, cards, unknown: [...new Set(wanted)].filter((id) => !found.has(id)) };
}

async function findByListId(db: Db, game: string, listIds: string[]) {
  const cards = await cardsByListId(db, game, listIds);
  return new Map(cards.flatMap((c) => c.listIds.map((id) => [id, c.id] as const)));
}

export async function writeDeckList(db: Db, gameId: string, formatId: string, zones: Record<string, number[]>) {
  const format = getGame(gameId).listFormats.find((f) => f.id === formatId);
  if (!format?.write) throw new UserError("That format doesn't exist.");
  const ids = [...new Set(Object.values(zones).flat())];
  const rows = ids.length ? await db.select({ id: card.id, listIds: card.listIds }).from(card).where(inArray(card.id, ids)) : [];
  const listId = new Map(rows.map((r) => [r.id, r.listIds[0]]));
  const list: CardList = Object.fromEntries(Object.entries(zones).map(([zone, z]) => [zone, z.flatMap((id) => listId.get(id) ?? [])]));
  return format.write(list);
}
