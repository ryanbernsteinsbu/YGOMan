import { writeFile } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { cachedFile } from "../download";
import type { RuleFile } from "../types";

// The rules come from Project Ignis, which makes EDOPro: one script per card (AGPL-3.0), and the values and texts the
// scripts count on. Everything becomes a named file: "c123.lua" is a script, "card:123" the values of a card,
// "base" the scripts every duel needs, and "strings" the general texts.

/** A card as the engine wants it, except that JSON has no big numbers. */
export interface RuleCard {
  code: number;
  alias: number;
  setcodes: number[];
  type: number;
  level: number;
  attribute: number;
  race: string;
  attack: number;
  defense: number;
  lscale: number;
  rscale: number;
  link_marker: number;
  name: string;
  /** Texts of its effects and choices. */
  strings: string[];
  /** The app's list id for it, if that isn't the code. */
  as?: string;
}
export interface Strings { system: Record<string, string>; victory: Record<string, string>; counter: Record<string, string> }

const LINK = 0x4000000;
const archive = (repo: string) => `https://codeload.github.com/ProjectIgnis/${repo}/tar.gz/refs/heads/master`;

/** The files in a .tar.gz, without the folder around them. */
export function* untar(bytes: Buffer): Generator<{ name: string; body: Buffer }> {
  const tar = gunzipSync(bytes);
  const text = (from: number, length: number) => tar.toString("utf8", from, from + length).replace(/\0.*$/s, "");
  for (let at = 0; at + 512 <= tar.length && tar[at] !== 0;) {
    const size = parseInt(text(at + 124, 12), 8) || 0;
    const name = [text(at + 345, 155), text(at, 100)].filter(Boolean).join("/");
    if (text(at + 156, 1) === "0") yield { name: name.replace(/^[^/]*\//, ""), body: tar.subarray(at + 512, at + 512 + size) };
    at += 512 + Math.ceil(size / 512) * 512;
  }
}

const load = async (repo: string, cacheDir: string) => {
  const files = new Map<string, Buffer>();
  for (const { name, body } of untar(await cachedFile(archive(repo), path.join(cacheDir, `${repo}.tar.gz`)))) files.set(name, body);
  return files;
};

/** Scripts in folders that come first win. */
const FOLDERS = ["official", "pre-release", "goat", "pre-errata", "unofficial"];
/** Databases that come first win. The others hold cards of other games. */
const databases = (names: string[]) => {
  const rest = names.filter((n) => /^(pre)?release-.*\.cdb$/.test(n) && !n.includes("rush")).sort();
  return ["cards.cdb", ...rest, "goat-entries.cdb", "cards-unofficial.cdb"];
};

export function readCards(file: string): RuleCard[] {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = db.prepare("select d.*, t.* from datas d join texts t on t.id = d.id");
    rows.setReadBigInts(true);
    return rows.all().map((r) => {
      const [type, level, def] = [Number(r.type), Number(r.level), Number(r.def)];
      const sets = BigInt.asUintN(64, r.setcode as bigint);
      const strings = Array.from({ length: 16 }, (_, i) => String(r[`str${i + 1}`] ?? ""));
      while (strings.at(-1) === "") strings.pop();
      return {
        code: Number(r.id), alias: Number(r.alias), setcodes: [0n, 16n, 32n, 48n].map((by) => Number((sets >> by) & 0xffffn)).filter(Boolean),
        type, level: level & 0xff, attribute: Number(r.attribute), race: String(BigInt.asUintN(64, r.race as bigint)), attack: Number(r.atk), defense: type & LINK ? 0 : def,
        lscale: (level >> 24) & 0xff, rscale: (level >> 16) & 0xff, link_marker: type & LINK ? def : 0, name: String(r.name), strings,
      };
    });
  } finally {
    db.close();
  }
}

export function readStrings(text: string): Strings {
  const strings: Strings = { system: {}, victory: {}, counter: {} };
  for (const [, kind, number, value] of text.matchAll(/^!(system|victory|counter) (\S+) (.*?)\r?$/gm)) strings[kind as keyof Strings][Number(number)] = value;
  return strings;
}

export async function loadRules(cacheDir: string, ours: { externalId: string; listIds: string[]; name: string }[]): Promise<RuleFile[]> {
  const [scripts, data] = await Promise.all([load("CardScripts", cacheDir), load("BabelCDB", cacheDir)]);
  const strings = (await cachedFile("https://raw.githubusercontent.com/ProjectIgnis/Distribution/master/config/strings.conf", path.join(cacheDir, "strings.conf"))).toString();

  const base: Record<string, string> = {};
  const files = new Map<string, string>();
  for (const [name, body] of scripts) if (/^[^/]+\.lua$/.test(name)) base[name] = body.toString();
  for (const folder of FOLDERS) {
    for (const [name, body] of scripts) {
      const file = name.slice(folder.length + 1);
      if (name.startsWith(`${folder}/`) && /^c\d+\.lua$/.test(file) && !files.has(file)) files.set(file, body.toString());
    }
  }
  const cards = new Map<number, RuleCard>();
  for (const name of databases([...data.keys()])) {
    const file = path.resolve(cacheDir, "rules.cdb"); // only files can be opened
    await writeFile(file, data.get(name)!);
    for (const card of readCards(file)) if (!cards.has(card.code)) cards.set(card.code, card);
  }
  if (cards.size < 14_000 || files.size < 13_000 || !base["utility.lua"]) throw new Error("The rules look incomplete.");

  // Most cards have the same number here and there. Some have another one of the same card, for other art.
  const known = new Set(ours.map((c) => c.externalId));
  const byName = new Map([...cards.values()].filter((c) => !c.alias).map((c) => [c.name, c.code]));
  for (const card of ours) {
    if (cards.has(Number(card.externalId))) continue;
    const code = card.listIds.map(Number).find((id) => cards.has(id)) ?? byName.get(card.name);
    if (code === undefined) continue;
    files.set(`card:${card.externalId}`, JSON.stringify({ code }));
    if (!known.has(String(code))) cards.get(code)!.as = card.externalId;
  }
  for (const card of cards.values()) {
    if (!known.has(String(card.code)) && known.has(String(card.alias))) card.as ??= String(card.alias);
    files.set(`card:${card.code}`, JSON.stringify(card));
  }
  files.set("base", JSON.stringify(base));
  files.set("strings", JSON.stringify(readStrings(strings)));
  return [...files].map(([name, body]) => ({ name, body }));
}
