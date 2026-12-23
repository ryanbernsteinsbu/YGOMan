import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cachedFile } from "../download";
import type { CatalogCard, FormatRule } from "../types";
import type { YgoproCard } from "./catalog";
import { EDISON_LIMITS, EDISON_NOTED, EDISON_OLD_VERSIONS } from "./edison";
import { type Errata, textOn } from "./errata";
import type { YgoAttributes } from "./index";

/** Passcode to copies allowed. GOAT's names the exact version of each card, old or current. */
export type CardLimits = Map<string, number>;
/** The text a card had before it was changed. `of` is a passcode of today's card. */
export interface OldText { id: string; of: string; name: string; text: string }

/** EDOPro's list for a format. GOAT's holds every card, the others only cards with a limit. */
export async function loadLimits(name: "GOAT" | "0TCG" | "OCG", cacheDir: string): Promise<CardLimits> {
  const url = `https://raw.githubusercontent.com/ProjectIgnis/LFLists/master/${name}.lflist.conf`;
  const list = parseLimits((await cachedFile(url, path.join(cacheDir, `${name.toLowerCase()}.conf`))).toString());
  if (list.size < (name === "GOAT" ? 1000 : 50)) throw new Error(`The ${name} list looks incomplete.`);
  return list;
}

export const parseLimits = (text: string): CardLimits =>
  new Map([...text.matchAll(/^(\d+)\s+(-?\d)/gm)].map((m) => [String(Number(m[1])), Math.max(0, Number(m[2]))]));

/** EDOPro's public databases keep the old versions of cards whose text changed how they work. */
export const loadOldTexts = async (cacheDir: string): Promise<OldText[]> =>
  (await Promise.all(["cards-unofficial.cdb", "goat-entries.cdb"].map((name) => readOldTexts(name, cacheDir)))).flat();

async function readOldTexts(name: string, cacheDir: string): Promise<OldText[]> {
  const file = path.resolve(cacheDir, name);
  await cachedFile(`https://raw.githubusercontent.com/ProjectIgnis/BabelCDB/master/${name}`, file, (bytes) => {
    if (!bytes.subarray(0, 15).equals(Buffer.from("SQLite format 3"))) throw new Error("The old card texts aren't a database.");
  });
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare(`select t.id, t.name, t.desc, d.alias from texts t join datas d on d.id = t.id
      where (t.name like '%(Pre-Errata)' or t.name like '%(GOAT)') and d.alias <> 0 order by t.id`).all();
    return rows.map((r) => ({ id: String(r.id), of: String(r.alias), name: String(r.name), text: String(r.desc) }));
  } finally {
    db.close();
  }
}

const LIMITS: Record<string, number> = { Forbidden: 0, Limited: 1, "Semi-Limited": 2 };

/** Banlists for cards whose status YGOPRODeck leaves out, such as Maliss <Q> White Binder. */
export interface Backup { tcg: CardLimits; ocg: CardLimits }

/** Today's card, plus each old version some format still plays. A format only ever allows one of them. */
export function withVersions(
  card: Omit<CatalogCard<YgoAttributes>, "formats">, source: YgoproCard, inEnglish: boolean, goat: CardLimits, oldTexts: OldText[], backup: Backup,
): CatalogCard<YgoAttributes>[] {
  const formats: Record<string, FormatRule> = {};
  if (source.frameType === "token" || source.frameType === "skill") return [{ ...card, formats }];
  const limit = (status: string | undefined, list: CardLimits) =>
    status === undefined ? list.get(card.listIds.find((id) => list.has(id)) ?? "") ?? 3 : LIMITS[status] ?? 0;
  const { formats: pools = [], genesys_points: points = 0 } = source.misc_info?.[0] ?? {};
  // YGOPRODeck forgets to mark some cards as TCG, such as most of Duelist's Advance.
  if (inEnglish || pools.includes("TCG")) {
    formats.tcg = { limit: limit(source.banlist_info?.ban_tcg, backup.tcg) };
    if (!/link|pendulum/.test(source.frameType)) formats.genesys = { limit: 3, points };
  }
  if (pools.includes("OCG")) formats.ocg = { limit: limit(source.banlist_info?.ban_ocg, backup.ocg) };
  if (pools.includes("Edison")) {
    formats.edison = {
      limit: EDISON_LIMITS.get(source.id) ?? 3,
      ...(EDISON_NOTED.has(source.id) && { note: "This card worked differently in Edison. The text here is today's; see edisonformat.com for the old rulings." }),
    };
  }
  const goatId = card.listIds.find((id) => goat.has(id));
  if (goatId) formats.goat = { limit: goat.get(goatId)! };

  const versions: CatalogCard<YgoAttributes>[] = [{ ...card, formats }];
  for (const old of oldTexts.filter((o) => card.listIds.includes(o.of))) {
    const played: Record<string, FormatRule> = {};
    if (formats.edison && EDISON_OLD_VERSIONS.get(source.id) === Number(old.id)) {
      played.edison = formats.edison;
      delete formats.edison;
    }
    // Two old versions can share one text; the first one in the list stands for both.
    if (goat.has(old.id) && !versions.some((v) => v.formats.goat)) played.goat = { limit: goat.get(old.id)! };
    if (Object.keys(played).length) {
      versions.push({
        ...card, externalId: old.id, listIds: [old.id], name: old.name, formats: played, attributes: { ...card.attributes, text: old.text },
      });
    }
  }
  return versions;
}

/** The last day a card could be printed and still count for these formats. */
const LAST_DAY = { goat: "2005-09-30", edison: "2010-05-10" };

/** Gives the cards of old formats the text they had then. `names` are today's, by passcode. */
export function addPrintedTexts(cards: CatalogCard<YgoAttributes>[], names: Map<string, string>, errata: Errata, released: Map<string, string>) {
  for (const card of cards) {
    for (const [format, day] of Object.entries(LAST_DAY)) {
      const rule = card.formats[format];
      const text = rule && textOn(errata.get(names.get(card.family) ?? "") ?? [], day, released);
      if (!text || text === card.attributes.text) continue;
      card.formats[format] = { ...rule, text, ...(rule.note && { note: "This card worked differently in Edison. See edisonformat.com for the old rulings." }) };
    }
  }
}
