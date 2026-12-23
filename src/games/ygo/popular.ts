import { readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { MAX_AGE_MS } from "../download";

// Decks people played at tournaments, from the list behind YGOPRODeck's own deck search. It isn't part of their
// documented API, so it may change without notice. The import carries on without it.

/** The newest decks to look at, which is more than a year of them. */
const KEEP = 8000;
const PAGE = 20; // they never send more at a time
const PAUSE_MS = 600;

const Ids = z.string().nullish().transform((text) => (text?.startsWith("[") ? z.array(z.string()).parse(JSON.parse(text)) : []));
const Page = z.array(z.object({ deckNum: z.coerce.number().int(), main_deck: Ids, extra_deck: Ids, side_deck: Ids }));
const Saved = z.array(z.object({ n: z.number(), cards: z.array(z.string()) }));
type Deck = z.infer<typeof Saved>[number];

const ask = async (offset: number) => {
  const query = new URLSearchParams({ format: "tournament meta decks", offset: String(offset), limit: String(PAGE) });
  const res = await fetch(`https://ygoprodeck.com/api/decks/getDecks.php?${query}`, { headers: { "User-Agent": "card-collection-app/0.1" }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`The deck list answered ${res.status}`);
  return res.json();
};

/** Adds the decks that came since last time, newest first, until it meets one it knows. */
export async function newDecks(known: Deck[], page: (offset: number) => Promise<unknown>, keep = KEEP): Promise<Deck[]> {
  const decks = new Map<number, Deck>();
  const old = new Set(known.map((d) => d.n));
  for (let offset = 0; decks.size < keep; offset += PAGE) {
    const found = Page.parse(await page(offset));
    for (const d of found) decks.set(d.deckNum, { n: d.deckNum, cards: [...new Set([...d.main_deck, ...d.extra_deck, ...d.side_deck])] });
    if (!found.length || found.some((d) => old.has(d.deckNum))) break;
  }
  for (const d of known) decks.set(d.n, d);
  return [...decks.values()].sort((a, b) => b.n - a.n).slice(0, keep);
}

export async function loadDecks(cacheDir: string): Promise<string[][]> {
  const file = path.join(cacheDir, "decks.json");
  const age = await stat(file).then((s) => Date.now() - s.mtimeMs, () => Infinity);
  let decks: Deck[] = age === Infinity ? [] : Saved.parse(JSON.parse(await readFile(file, "utf8")));
  if (age >= MAX_AGE_MS) {
    decks = await newDecks(decks, async (offset) => {
      await sleep(PAUSE_MS);
      if (offset && offset % 1000 === 0) console.log(`  ${offset} decks`);
      return ask(offset).catch(async () => { await sleep(10_000); return ask(offset); }); // one hiccup shouldn't cost the whole load
    });
    await writeFile(`${file}.tmp`, JSON.stringify(decks));
    await rename(`${file}.tmp`, file);
  }
  return decks.map((d) => d.cards);
}
