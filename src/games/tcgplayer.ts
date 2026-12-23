import path from "node:path";
import { z } from "zod";
import { cachedJson } from "./download";

const BASE = "https://tcgcsv.com/tcgplayer"; // public daily copy of TCGplayer's catalogue

const Groups = z.object({ results: z.array(z.object({ groupId: z.number(), name: z.string(), abbreviation: z.string().nullish(), publishedOn: z.string() })) });
const Products = z.object({
  results: z.array(z.object({
    productId: z.number(),
    name: z.string(),
    url: z.string(),
    extendedData: z.array(z.object({ name: z.string(), value: z.string() })),
  })),
});
const Prices = z.object({
  results: z.array(z.object({ productId: z.number(), subTypeName: z.string(), marketPrice: z.number().nullable() })),
});

const loadGroups = async (categoryId: number, cacheDir: string) => Groups.parse(await cachedJson(`${BASE}/${categoryId}/groups`, path.join(cacheDir, "groups.json"))).results;

/** The day each set came out, by the start of its card numbers. Some starts were used twice; the first one counts. */
export const loadSetDays = async (categoryId: number, cacheDir: string) =>
  new Map((await loadGroups(categoryId, cacheDir)).flatMap((g) => (g.abbreviation ? [[g.abbreviation, g.publishedOn.slice(0, 10)] as const] : [])).sort((a, b) => b[1].localeCompare(a[1])));

export interface TcgProduct {
  productId: number;
  name: string;
  url: string;
  setName: string;
  /** Whether its set is out yet. */
  released: boolean;
  number: string;
  rarity: string;
  prices: Record<string, number | null>;
}

/** Every single card TCGplayer lists for a game. Sealed products have no number and are left out. */
export async function loadTcgplayer(categoryId: number, cacheDir: string): Promise<TcgProduct[]> {
  const get = (route: string) =>
    cachedJson(`${BASE}/${categoryId}/${route}`, path.join(cacheDir, `${route.replace("/", "-")}.json`));

  const now = new Date().toISOString();
  const products: TcgProduct[] = [];
  for (const group of await loadGroups(categoryId, cacheDir)) {
    const list = Products.parse(await get(`${group.groupId}/products`)).results;
    const prices = Map.groupBy(Prices.parse(await get(`${group.groupId}/prices`)).results, (p) => p.productId);
    for (const p of list) {
      const data = Object.fromEntries(p.extendedData.map((d) => [d.name, d.value]));
      if (!data.Number) continue;
      products.push({
        productId: p.productId,
        name: p.name,
        url: p.url,
        setName: group.name,
        released: group.publishedOn <= now,
        number: data.Number,
        rarity: data.Rarity ?? "Unknown",
        prices: Object.fromEntries((prices.get(p.productId) ?? []).map((x) => [x.subTypeName, x.marketPrice])),
      });
    }
  }
  return products;
}
