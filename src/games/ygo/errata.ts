import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";

// What cards said when they were printed, from Yugipedia's errata pages. Printed texts never change, so each card is only asked for once.

/** One wording of a card in English, oldest first, and the set codes it was printed with. */
export interface Print { text: string; codes: string[] }
export type Errata = Map<string, Print[]>;

const AT_ONCE = 50; // the most titles their API takes in one request
const PAUSE_MS = 1000;
const PREFIX = "Card Errata:";

const Renamed = z.array(z.object({ from: z.string(), to: z.string() })).default([]);
const Answer = z.object({
  continue: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  query: z.object({
    normalized: Renamed, redirects: Renamed,
    pages: z.array(z.object({ title: z.string(), revisions: z.array(z.object({ slots: z.object({ main: z.object({ content: z.string() }) }) })).optional() })),
  }),
});
const Saved = z.record(z.string(), z.array(z.object({ text: z.string(), codes: z.array(z.string()) })));

const plain = (wiki: string) => wiki.replace(/<br\s*\/?>\s*/g, "\n").replace(/<[^>]*>/g, "").replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/'{2,}/g, "").replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').trim();

/** Reads the English table of an errata page. */
export function parseErrata(wiki: string): Print[] {
  const english = wiki.split(/^==\s*English\s*==\s*$/m)[1]?.split(/^==[^=]/m)[0] ?? "";
  const rows: Print[] = [];
  for (const [, field, n, value] of english.matchAll(/^\|\s*(lore|cap)(\d+)\s*=[ \t]*(.*(?:\n(?!\||\}\}).*)*)/gm)) {
    const row = rows[Number(n)] ??= { text: "", codes: [] };
    if (field === "lore") row.text = plain(value); else row.codes = [...value.matchAll(/\[\[([A-Z0-9]+-[A-Z0-9]+)/g)].map((m) => m[1]);
  }
  return rows.filter((row) => row?.text && !/[{}]/.test(row.text));
}

async function ask(names: string[]): Promise<Errata> {
  const pages = new Map<string, string>();
  const moved = new Map<string, string>();
  let more: Record<string, string | number> | undefined = {};
  while (more) {
    await sleep(PAUSE_MS);
    const query = new URLSearchParams({
      action: "query", prop: "revisions", rvprop: "content", rvslots: "main", redirects: "1", format: "json", formatversion: "2", titles: names.map((n) => PREFIX + n).join("|"),
      ...Object.fromEntries(Object.entries(more).map(([k, v]) => [k, String(v)])),
    });
    const res = await fetch(`https://yugipedia.com/api.php?${query}`, { headers: { "User-Agent": "card-collection-app/0.1" }, signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`Yugipedia answered ${res.status}`);
    const answer = Answer.parse(await res.json());
    for (const { from, to } of [...answer.query.normalized, ...answer.query.redirects]) moved.set(from, to);
    for (const { title, revisions } of answer.query.pages) if (revisions) pages.set(title, revisions[0].slots.main.content);
    more = answer.continue;
  }
  const follow = (title: string) => { for (let i = 0; i < 3 && moved.has(title); i++) title = moved.get(title)!; return title; };
  return new Map(names.map((name) => [name, parseErrata(pages.get(follow(PREFIX + name)) ?? "")]));
}

/** The printed texts of these cards. Without the wiki, the import carries on with the ones it has. */
export async function loadErrata(names: string[], cacheDir: string): Promise<Errata> {
  const file = path.join(cacheDir, "errata.json");
  const known: Errata = new Map(Object.entries(Saved.parse(JSON.parse(await readFile(file, "utf8").catch(() => "{}")))));
  const missing = [...new Set(names)].filter((name) => !known.has(name) && !/[#<>[\]{}|]/.test(name)); // titles can't have these
  try {
    for (let i = 0; i < missing.length; i += AT_ONCE) {
      for (const [name, prints] of await ask(missing.slice(i, i + AT_ONCE))) known.set(name, prints);
      await writeFile(`${file}.tmp`, JSON.stringify(Object.fromEntries(known)));
      await rename(`${file}.tmp`, file);
    }
  } catch (error) {
    console.error("Some old card texts didn't load. The next import tries again.", error);
  }
  return known;
}

/** The last wording printed up to a day, or null if it isn't known. `released` gives the day of a set by the start of its codes. */
export function textOn(prints: Print[], day: string, released: Map<string, string>): string | null {
  let text = prints[0]?.text ?? null;
  for (const print of prints.slice(1)) {
    const days = print.codes.flatMap((code) => released.get(code.split("-")[0]) ?? []).sort();
    if (!days.length) continue; // perhaps later than the day, so the one before it stands
    if (days[0] > day) break; // later rows can be reprints that carry an old set code
    text = print.text;
  }
  return text;
}
