import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { eq } from "drizzle-orm";
import type { Db } from "@/db";
import { card } from "@/db/schema";

// Vercel only lets the app write to /tmp, which is often emptied. Its CDN keeps the pictures instead; see the image route.
const DIR = path.resolve(process.env.VERCEL ? "/tmp/images" : ".data/images");
const downloads = new Map<string, Promise<Buffer>>();
let gate: Promise<unknown> = Promise.resolve();

/** Serves card art from disk. Each image is fetched from its source once, at most ten a second. */
export async function cardImage(db: Db, cardId: number, size: "thumb" | "full"): Promise<Buffer | null> {
  const [found] = await db.select({ game: card.game, externalId: card.externalId, thumbUrl: card.thumbUrl, imageUrl: card.imageUrl }).from(card).where(eq(card.id, cardId));
  const url = size === "thumb" ? found?.thumbUrl : found?.imageUrl;
  if (!url) return null;
  const file = path.join(DIR, found.game, size, encodeURIComponent(found.externalId));
  return readFile(file).catch(() => {
    const running = downloads.get(file) ?? download(url, file).finally(() => downloads.delete(file));
    downloads.set(file, running);
    return running;
  });
}

/** Gets small pictures ready before many people ask for them at once. One at a time, so others can still load theirs. */
export async function warmImages(db: Db, cardIds: number[]) {
  for (const id of new Set(cardIds)) await cardImage(db, id, "thumb").catch(() => null); // a missing one is tried again when viewed
}

async function download(url: string, file: string) {
  await (gate = gate.then(() => sleep(100)));
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok || !res.headers.get("content-type")?.startsWith("image/")) throw new Error(`${url} answered ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, bytes);
  await rename(`${file}.tmp`, file);
  return bytes;
}
