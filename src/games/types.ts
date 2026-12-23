import type { ZodType } from "zod";

export interface CatalogCard<Attrs> {
  externalId: string;
  name: string;
  copyKey: string;
  attributes: Attrs;
  /** Every id this card has in deck lists, preferred one first. */
  listIds: string[];
  imageUrl: string | null;
  thumbUrl: string | null;
}

export interface CatalogPrinting {
  cardExternalId: string;
  productId: number;
  code: string;
  setName: string;
  variant: string;
  label: string | null;
  url: string;
  prices: Record<string, number | null>;
}

export interface Catalog<Attrs> {
  cards: CatalogCard<Attrs>[];
  printings: CatalogPrinting[];
  /** Products that matched no card, for the import report. */
  unmatched: string[];
}

export interface CardFacts {
  typeLine: string;
  stats: { label: string; value: string }[];
  text: string;
}

/** Cards by zone, as a deck list holds them: one id per copy. */
export type CardList = Record<string, string[]>;

export interface ListFormat {
  id: string;
  name: string;
  /** File extension, or null for text that is copied and pasted. */
  extension: string | null;
  /** Returns null if the text isn't in this format. */
  parse(text: string): CardList | null;
  write(list: CardList): string;
}

/**
 * Everything the app needs to know about one game. To add a game, write a module
 * and list it in ./index.ts. Nothing else should need to change.
 */
export interface GameModule<Attrs = unknown> {
  id: string;
  name: string;
  attributes: ZodType<Attrs>;
  loadCatalog(cacheDir: string): Promise<Catalog<Attrs>>;
  describe(attributes: Attrs): CardFacts;
  listFormats: ListFormat[];
  /** Where a card goes in a list, or null if it can't be in one. */
  zoneOf(attributes: Attrs): string | null;
}

/** Checks stored JSON before a module reads it, so callers needn't know its type. */
export const defineGame = <Attrs>(game: GameModule<Attrs>): GameModule => ({
  ...game,
  describe: (attributes) => game.describe(game.attributes.parse(attributes)),
  zoneOf: (attributes) => game.zoneOf(game.attributes.parse(attributes)),
});
