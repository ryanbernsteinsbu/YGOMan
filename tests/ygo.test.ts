import { expect, test } from "vitest";
import { games } from "@/games";
import { buildCatalog, type YgoproCard } from "@/games/ygo/catalog";
import type { TcgProduct } from "@/games/tcgplayer";

const card = (id: number, name: string, codes: string[] = [], more: Partial<YgoproCard> = {}): YgoproCard => ({
  id, name, humanReadableCardType: "Effect Monster", frameType: "effect", desc: "Text", race: "Dragon", attribute: "DARK",
  atk: -1, def: 0, level: 8, card_sets: codes.map((set_code) => ({ set_code })),
  card_images: [{ image_url: "full", image_url_small: "small" }], ...more,
});
const product = (name: string, number: string, rarity = "Common"): TcgProduct =>
  ({ productId: 1, name, number, rarity, url: "", setName: "Set", prices: {} });

const source = [
  card(1, "Raigeki", ["LOB-EN053"]),
  card(2, "Mariña, Princess of Sunflowers"),
  card(3, "Hero Flash!!", ["OLD-EN001"]),
  card(4, "H.E.R.O. Flash!", ["BLZD-EN068"]),
  card(5, "Shaddoll Example", ["BLGG-EN022"]),
  card(6, "Harpie Lady 1", [], { misc_info: [{ treated_as: "Harpie Lady" }] }),
  card(7, "Twin A", ["TWIN-EN001"]),
  card(8, "Twin B", ["TWIN-EN001"]),
];
const match = (p: TcgProduct) => {
  const { printings: [found] } = buildCatalog(source, [p]);
  return found && [found.cardExternalId, found.label];
};

test("TCGplayer products find their card", () => {
  expect(match(product("Raigeki", "LOB-EN053"))).toEqual(["1", null]);
  expect(match(product("Raigeki (Alternate Art) (Secret Rare)", "X-1", "Secret Rare"))).toEqual(["1", "Alternate Art"]);
  expect(match(product("Raigeki - LC06-EN002", "LC06-EN002"))).toEqual(["1", null]);
  expect(match(product("Marina, Princess of Sunflowers", "SESL-EN053"))).toEqual(["2", null]);
  expect(match(product("H.E.R.O. Flash!", "BLZD-EN068"))).toEqual(["4", null]); // same letters, the code decides
  expect(match(product("El Shaddoll Mistyped", "BLGG-EN022"))).toEqual(["5", null]); // only the code matches
});

test("unclear products are reported, not guessed", () => {
  const { printings, unmatched } = buildCatalog(source, [product("Token: Kaiba", "N/A"), product("Twin", "TWIN-EN001")]);
  expect(printings).toEqual([]);
  expect(unmatched).toHaveLength(2);
});

test("cards that count as another share its copy key", () => {
  expect(buildCatalog(source, []).cards.find((c) => c.externalId === "6")?.copyKey).toBe("Harpie Lady");
});

test("every registered game can describe the cards it produces", () => {
  const [ygo] = games;
  const { attributes } = buildCatalog(source, []).cards[0];
  expect(ygo.describe(attributes)).toMatchObject({
    typeLine: "Dragon Effect Monster",
    stats: expect.arrayContaining([{ label: "ATK", value: "?" }, { label: "Level", value: "8" }]),
  });
  expect(new Set(games.map((g) => g.id)).size).toBe(games.length);
});
