import path from "node:path";
import { z } from "zod";
import { cachedFile, cachedJson } from "../download";
import { loadSetDays, loadTcgplayer, type TcgProduct } from "../tcgplayer";
import type { Catalog, CatalogCard } from "../types";
import { archetypeFinder } from "./archetypes";
import { type Errata, loadErrata } from "./errata";
import { addPrintedTexts, type Backup, type CardLimits, loadLimits, loadOldTexts, type OldText, withVersions } from "./formats";
import type { YgoAttributes } from "./index";
import { readCards, type RuleCard } from "./rules";

const Cards = z.object({
  data: z.array(z.object({
    id: z.number(),
    name: z.string(),
    humanReadableCardType: z.string(),
    frameType: z.string(),
    desc: z.string(),
    race: z.string(),
    typeline: z.array(z.string()).nullish(),
    attribute: z.string().nullish(),
    archetype: z.string().nullish(),
    atk: z.number().nullish(),
    def: z.number().nullish(),
    level: z.number().nullish(),
    scale: z.number().nullish(),
    linkval: z.number().nullish(),
    linkmarkers: z.array(z.string()).nullish(),
    card_sets: z.array(z.object({ set_code: z.string() })).nullish(),
    card_images: z.array(z.object({ id: z.number(), image_url: z.string(), image_url_small: z.string() })),
    misc_info: z.array(z.object({ treated_as: z.string().optional(), beta_id: z.number().optional(), formats: z.array(z.string()).optional(), genesys_points: z.number().optional() })).optional(),
    banlist_info: z.object({ ban_tcg: z.string().optional(), ban_ocg: z.string().optional() }).optional(),
  })),
});
export type YgoproCard = z.infer<typeof Cards>["data"][number];

export async function loadCatalog(cacheDir: string): Promise<Catalog<YgoAttributes>> {
  const cards = Cards.parse(
    await cachedJson("https://db.ygoprodeck.com/api/v7/cardinfo.php?misc=yes&format=genesys", path.join(cacheDir, "genesys-cards.json")),
  ).data;
  const file = path.resolve(cacheDir, "cards.cdb");
  await cachedFile("https://raw.githubusercontent.com/ProjectIgnis/BabelCDB/master/cards.cdb", file);
  cards.push(...missingTokens(cards, readCards(file)));
  const [goat, tcg, ocg, oldTexts] = await Promise.all([loadLimits("GOAT", cacheDir), loadLimits("0TCG", cacheDir), loadLimits("OCG", cacheDir), loadOldTexts(cacheDir)]);
  const shops = path.join(cacheDir, "tcgplayer");
  const catalog = buildCatalog(cards, await loadTcgplayer(2, shops), goat, oldTexts, { tcg, ocg });
  const names = new Map(cards.map((c) => [String(c.id), c.name]));
  const played = catalog.cards.filter((c) => c.formats.edison || c.formats.goat).map((c) => names.get(c.family)!);
  const errata: Errata = await loadErrata(played, cacheDir);
  addPrintedTexts(catalog.cards, names, errata, await loadSetDays(2, shops));
  return catalog;
}

const TOKEN = 0x4000;
const RACES = [
  "Warrior", "Spellcaster", "Fairy", "Fiend", "Zombie", "Machine", "Aqua", "Pyro", "Rock", "Winged Beast", "Plant", "Insect", "Thunder", "Dragon", "Beast", "Beast-Warrior",
  "Dinosaur", "Fish", "Sea Serpent", "Reptile", "Psychic", "Divine-Beast", "Creator-God", "Wyrm", "Cyberse", "Illusion",
];
/** YGOPRODeck lists only some of the tokens that cards make, but has pictures of nearly all. Project Ignis has them all. */
export function missingTokens(cards: YgoproCard[], all: RuleCard[]): YgoproCard[] {
  const known = new Set(cards.flatMap((c) => [c.id, ...c.card_images.map((i) => i.id)]));
  const picture = (id: number, folder: string) => `https://images.ygoprodeck.com/images/${folder}/${id}.jpg`;
  return all.filter((c) => c.type & TOKEN && !c.alias && c.name.endsWith("Token") && !known.has(c.code)).map((c) => ({
    id: c.code, name: c.name, humanReadableCardType: "Token", frameType: "token", desc: "This card can be used as a Token.", race: RACES[BigInt(c.race).toString(2).length - 1] ?? "",
    card_images: [{ id: c.code, image_url: picture(c.code, "cards"), image_url_small: picture(c.code, "cards_small") }],
  }));
}

const normalise = (s: string) =>
  s.normalize("NFKD").replace(/&#0?39;|&apos;/g, "").replace(/&amp;/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** DUAD-EN078 or MRD-060, but not Japanese promos (WJMP-JP018) or Speed Duel cards (SS02-ENCS1). */
const ENGLISH_CODE = /-(EN)?\d+$/;

/** Joins TCGplayer's printings to YGOPRODeck's cards. */
export function buildCatalog(
  source: YgoproCard[], products: TcgProduct[], goat: CardLimits = new Map(), oldTexts: OldText[] = [],
  backup: Backup = { tcg: new Map(), ocg: new Map() },
): Catalog<YgoAttributes> {
  const byName = Map.groupBy(source, (c) => normalise(c.name));
  const byCode = new Map<string, Set<YgoproCard>>();
  for (const c of source) {
    for (const { set_code } of c.card_sets ?? []) byCode.set(set_code, (byCode.get(set_code) ?? new Set()).add(c));
  }

  function match(p: TcgProduct): { card: YgoproCard; label: string | null } | undefined {
    const sameCode = byCode.get(p.number) ?? new Set();
    // TCGplayer adds notes to names: "Raigeki (Alternate Art)", "The King of D. - LC06-EN002".
    const notes: string[] = [];
    let name = p.name;
    for (;;) {
      const named = byName.get(normalise(name));
      if (named) {
        const card = named.find((c) => sameCode.has(c)) ?? named[0];
        return { card, label: notes.filter((n) => n !== p.rarity && n !== p.number).join(", ") || null };
      }
      const note = name.match(/^(.+?)\s*(?:\(([^()]*)\)| - ([A-Z0-9]+-[A-Z0-9]+))$/);
      if (!note) break;
      name = note[1];
      notes.unshift(note[2] ?? note[3]);
    }
    return sameCode.size === 1 ? { card: [...sameCode][0], label: null } : undefined;
  }

  const catalog: Catalog<YgoAttributes> = { cards: [], printings: [], unmatched: [] };
  const inEnglish = new Set<YgoproCard>();
  for (const p of products) {
    const found = match(p);
    if (!found) {
      catalog.unmatched.push(`${p.number}  ${p.name}  (${p.setName})`);
      continue;
    }
    if (p.released && ENGLISH_CODE.test(p.number)) inEnglish.add(found.card);
    catalog.printings.push({
      cardExternalId: String(found.card.id),
      productId: p.productId,
      code: p.number,
      setName: p.setName,
      variant: p.rarity,
      label: found.label,
      url: p.url,
      prices: p.prices,
    });
  }
  const archetypesOf = archetypeFinder(source);
  catalog.cards = source.flatMap((c) => withVersions(toCard(c, archetypesOf(c)), c, inEnglish.has(c), goat, oldTexts, backup));
  return catalog;
}

const toCard = (c: YgoproCard, archetypes: string[]): Omit<CatalogCard<YgoAttributes>, "formats"> => ({
  family: String(c.id),
  externalId: String(c.id),
  name: c.name,
  copyKey: c.misc_info?.[0]?.treated_as || c.name,
  // Alternate art and pre-release cards have passcodes of their own.
  listIds: [...new Set([c.id, ...c.card_images.map((i) => i.id), ...(c.misc_info ?? []).flatMap((m) => m.beta_id ?? [])])].map(String),
  imageUrl: c.card_images[0]?.image_url ?? null,
  thumbUrl: c.card_images[0]?.image_url_small ?? null,
  attributes: {
    type: c.humanReadableCardType,
    frame: c.frameType,
    race: c.race,
    text: c.desc,
    kind: c.attribute ? "Monster" : c.frameType === "spell" ? "Spell" : c.frameType === "trap" ? "Trap" : "Other",
    tags: c.attribute ? (c.typeline ?? []).slice(1) : [],
    attribute: c.attribute ?? null,
    archetypes,
    atk: c.atk ?? null,
    def: c.def ?? null,
    level: c.level ?? null,
    scale: c.scale ?? null,
    link: c.linkval ?? null,
    linkMarkers: c.linkmarkers ?? [],
  },
});
