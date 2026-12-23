import { and, arrayOverlaps, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db";
import { card, printing } from "@/db/schema";
import { games, getGame } from "@/games";
import type { CardList, GameModule } from "@/games/types";
import { addCopies, type CollectionFilter, countCards } from "./collection";
import { isCurrent } from "./cards";
import { cheapest, finishesOf } from "./conditions";
import { UserError } from "./errors";

/** The formats a list can be saved in, as the browser needs them. */
export const exportFormats = (game: GameModule) =>
  game.listFormats.filter((f) => f.write).map(({ id, name, extension }) => ({ game: game.id, id, name, extension }));

/** Recognises a deck list in any format any game knows. */
export function parseList(input: string) {
  const text = input.replace(/\r\n?/g, "\n"); // some programs end lines with only a carriage return
  for (const game of games) {
    for (const format of game.listFormats) {
      const list = format.parse(text);
      if (!list) continue;
      if (!Object.values(list).some((ids) => ids.length)) throw new UserError("That list has no cards in it.");
      return { game, list };
    }
  }
  const names = games.flatMap((g) => g.listFormats.map((f) => f.name));
  throw new UserError(`That isn't a list this app can read. It knows ${names.join(", ")}.`);
}

export const cardsByListId = (db: Db, game: string, listIds: string[]) =>
  db.select().from(card).where(and(eq(card.game, game), arrayOverlaps(card.listIds, [...new Set(listIds)]))).orderBy(asc(card.name));

/** Finds the cards of a deck list and the printings each could be, to add them to a collection. */
export async function readList(db: Db, text: string) {
  const { game, list } = parseList(text);
  const wanted = Map.groupBy(Object.values(list).flat(), (id) => id);
  const found = await cardsByListId(db, game.id, [...wanted.keys()]);
  // What people own is the card itself, whichever version of its text the list named.
  const copies = new Map<string, number>();
  for (const c of found) {
    const n = c.listIds.reduce((sum, id) => sum + (wanted.get(id)?.length ?? 0), 0);
    copies.set(c.family, (copies.get(c.family) ?? 0) + n);
  }
  const cards = await db.select().from(card)
    .where(and(eq(card.game, game.id), isCurrent, inArray(card.externalId, [...copies.keys()]))).orderBy(asc(card.name));
  const printings = await db.select().from(printing).where(inArray(printing.cardId, cards.map((c) => c.id)))
    .orderBy(asc(printing.code), asc(printing.variant), asc(printing.id));
  const byCard = Map.groupBy(printings, (p) => p.cardId);
  const known = new Set(found.flatMap((c) => c.listIds));
  return {
    entries: cards.map((c) => {
      const options = byCard.get(c.id) ?? [];
      return {
        id: c.id,
        name: c.name,
        typeLine: c.typeLine,
        quantity: copies.get(c.family)!,
        // Lists don't name a printing. The cheapest is the likeliest, and people can change it.
        suggested: options.toSorted((a, b) => Math.min(cheapest(a.prices), 1e9) - Math.min(cheapest(b.prices), 1e9))[0]?.id ?? null,
        printings: options.map(({ id, code, variant, label, setName, prices }) => ({ id, code, variant, label, setName, finishes: finishesOf(prices) })),
      };
    }),
    unknown: [...wanted.keys()].filter((id) => !known.has(id)),
  };
}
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
  if (!format?.write) throw new UserError("That format doesn't exist.");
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
