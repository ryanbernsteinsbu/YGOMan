import { and, arrayOverlaps, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import { card, printing } from "@/db/schema";
import { games, getGame } from "@/games";
import type { CardList } from "@/games/types";
import { addCopies, type CollectionFilter, countCards } from "./collection";
import { finishesOf } from "./conditions";
import { UserError } from "./errors";

/** Reads a deck list in any format any game knows, and finds its cards. */
export async function readList(db: Db, text: string) {
  for (const game of games) {
    for (const format of game.listFormats) {
      const list = format.parse(text);
      if (list) return findCards(db, game.id, list);
    }
  }
  const names = games.flatMap((g) => g.listFormats.map((f) => f.name));
  throw new UserError(`That isn't a list this app can read. It knows ${names.join(" and ")}.`);
}

async function findCards(db: Db, game: string, list: CardList) {
  const wanted = Map.groupBy(Object.values(list).flat(), (id) => id);
  if (!wanted.size) throw new UserError("That list has no cards in it.");
  const cards = await db.select({ id: card.id, name: card.name, typeLine: card.typeLine, listIds: card.listIds }).from(card)
    .where(and(eq(card.game, game), arrayOverlaps(card.listIds, [...wanted.keys()]))).orderBy(asc(card.name));
  const printings = cards.length
    ? await db.select().from(printing).where(inArray(printing.cardId, cards.map((c) => c.id))).orderBy(asc(printing.code), asc(printing.variant), asc(printing.id))
    : [];
  const byCard = Map.groupBy(printings, (p) => p.cardId);
  const known = new Set(cards.flatMap((c) => c.listIds));
  return {
    entries: cards.map(({ listIds, ...c }) => {
      const options = byCard.get(c.id) ?? [];
      return {
        ...c,
        quantity: listIds.reduce((n, id) => n + (wanted.get(id)?.length ?? 0), 0),
        // Lists don't name a printing. The cheapest is the likeliest, and people can change it.
        suggested: options.toSorted((a, b) => cheapest(a) - cheapest(b))[0]?.id ?? null,
        printings: options.map(({ id, code, variant, label, setName, prices }) => ({ id, code, variant, label, setName, finishes: finishesOf(prices) })),
      };
    }),
    unknown: [...wanted.keys()].filter((id) => !known.has(id)),
  };
}
const cheapest = (p: typeof printing.$inferSelect) => Math.min(1e9, ...Object.values(p.prices).flatMap((x) => x ?? []));
export type ListReading = Awaited<ReturnType<typeof readList>>;

/** Adds several cards at once: all of them, or none if one is wrong. */
export const addMany = (db: Db, userId: string, items: Parameters<typeof addCopies>[2][]) =>
  db.transaction(async (tx) => {
    const added: number[] = [];
    for (const item of items) added.push(...await addCopies(tx, userId, item));
    return added;
  });

export async function writeList(db: Db, viewerId: string, filter: CollectionFilter, gameId: string, formatId: string) {
  const game = getGame(gameId);
  const format = game.listFormats.find((f) => f.id === formatId);
  if (!format) throw new UserError("That format doesn't exist.");
  const list: CardList = {};
  let written = 0;
  let skipped = 0;
  for (const c of await countCards(db, viewerId, filter)) {
    const zone = c.game === gameId && c.listIds[0] ? game.zoneOf(c.attributes) : null;
    if (zone === null) { skipped += c.count; continue; }
    written += c.count;
    (list[zone] ??= []).push(...Array<string>(c.count).fill(c.listIds[0]));
  }
  if (!written) throw new UserError("None of those cards can go in a list.");
  return { text: format.write(list), written, skipped };
}
