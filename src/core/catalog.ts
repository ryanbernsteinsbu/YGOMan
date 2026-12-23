import { sql } from "drizzle-orm";
import type { Db } from "@/db";
import { card, printing } from "@/db/schema";
import type { Catalog, GameModule } from "@/games/types";
import { toSearchName } from "./cards";
import { cheapest } from "./conditions";

const BATCH = 1000;
const excluded = (column: string) => sql.raw(`excluded.${column}`);

/** Adds new cards and printings and updates known ones. Never deletes: people may own them. */
export async function saveCatalog(db: Db, game: GameModule, catalog: Catalog<unknown>) {
  const cards = new Map(catalog.cards.map((c) => [c.externalId, c]));
  const printings = new Map(catalog.printings.map((p) => [p.productId, p]));
  if (!cards.size || !printings.size) throw new Error("The catalogue is empty; keeping the old one.");

  const prices = new Map<string, number>();
  for (const p of printings.values()) {
    prices.set(p.cardExternalId, Math.min(cheapest(p.prices), prices.get(p.cardExternalId) ?? Infinity));
  }

  await db.transaction(async (tx) => {
    const ids = new Map<string, number>();
    for (const batch of batches([...cards.values()])) {
      const rows = await tx.insert(card).values(batch.map((c) => ({
        ...c,
        game: game.id,
        searchName: toSearchName(c.name),
        attributes: game.attributes.parse(c.attributes),
        typeLine: game.describe(c.attributes).typeLine,
        rulesText: game.describe(c.attributes).text,
        price: Number.isFinite(prices.get(c.family)) ? prices.get(c.family) : null,
      }))).onConflictDoUpdate({
        target: [card.game, card.externalId],
        set: {
          name: excluded("name"),
          searchName: excluded("search_name"),
          copyKey: excluded("copy_key"),
          attributes: excluded("attributes"),
          typeLine: excluded("type_line"),
          listIds: excluded("list_ids"),
          family: excluded("family"),
          rulesText: excluded("rules_text"),
          formats: excluded("formats"),
          price: excluded("price"),
          imageUrl: excluded("image_url"),
          thumbUrl: excluded("thumb_url"),
        },
      }).returning({ id: card.id, externalId: card.externalId });
      for (const row of rows) ids.set(row.externalId, row.id);
    }

    for (const batch of batches([...printings.values()])) {
      await tx.insert(printing).values(batch.map(({ cardExternalId, ...p }) => {
        const cardId = ids.get(cardExternalId);
        if (!cardId) throw new Error(`Printing ${p.code} points to unknown card ${cardExternalId}`);
        return { ...p, cardId };
      })).onConflictDoUpdate({
        target: printing.productId,
        set: {
          cardId: excluded("card_id"),
          code: excluded("code"),
          setName: excluded("set_name"),
          variant: excluded("variant"),
          label: excluded("label"),
          url: excluded("url"),
          prices: excluded("prices"),
        },
      });
    }
  });
  return { cards: cards.size, printings: printings.size, unmatched: catalog.unmatched.length };
}

const batches = <T>(rows: T[]) =>
  Array.from({ length: Math.ceil(rows.length / BATCH) }, (_, i) => rows.slice(i * BATCH, (i + 1) * BATCH));
