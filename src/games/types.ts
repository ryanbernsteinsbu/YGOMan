import type { ZodType } from "zod";

export interface CatalogCard<Attrs> {
  externalId: string;
  name: string;
  copyKey: string;
  attributes: Attrs;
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
}

/** Checks stored JSON before a module reads it, so callers needn't know its type. */
export const defineGame = <Attrs>(game: GameModule<Attrs>): GameModule => ({
  ...game,
  describe: (attributes) => game.describe(game.attributes.parse(attributes)),
});
