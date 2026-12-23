import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

/** Sources are asked again after this long. */
export const MAX_AGE_MS = 20 * 60 * 60 * 1000;

/** Downloads through a disk cache, so a failed import resumes and sources aren't hit twice a day. */
export async function cachedFile(url: string, file: string, check: (bytes: Buffer) => void = () => {}): Promise<Buffer> {
  const age = await stat(file).then((s) => Date.now() - s.mtimeMs, () => Infinity);
  if (age < MAX_AGE_MS) return readFile(file);

  await sleep(150); // both sources ask for a slow, steady rate
  const res = await fetch(url, {
    headers: { "User-Agent": "card-collection-app/0.1" },
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  check(bytes);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, bytes);
  await rename(`${file}.tmp`, file);
  return bytes;
}

export const cachedJson = async (url: string, file: string): Promise<unknown> =>
  JSON.parse((await cachedFile(url, file, (bytes) => JSON.parse(bytes.toString()))).toString());
