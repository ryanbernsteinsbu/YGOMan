import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const MAX_AGE_MS = 20 * 60 * 60 * 1000;

/** Fetches JSON through a disk cache, so a failed import resumes and sources aren't hit twice a day. */
export async function cachedJson(url: string, file: string): Promise<unknown> {
  const age = await stat(file).then((s) => Date.now() - s.mtimeMs, () => Infinity);
  if (age < MAX_AGE_MS) return JSON.parse(await readFile(file, "utf8"));

  await sleep(150); // both sources ask for a slow, steady rate
  const res = await fetch(url, {
    headers: { "User-Agent": "card-collection-app/0.1" },
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const text = await res.text();
  const json = JSON.parse(text);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, text);
  await rename(`${file}.tmp`, file);
  return json;
}
