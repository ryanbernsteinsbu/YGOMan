import { createHash } from "node:crypto";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { card, ruleFile } from "@/db/schema";
import type { GameModule, RuleFile, RuleLibrary } from "@/games/types";

const CHUNK = 500;

/** The newest release of a game's rules, or null if none were ever loaded. */
export async function latestRelease(db: Db, game: string): Promise<number | null> {
  const [row] = await db.select({ release: sql<number | null>`max(${ruleFile.release})` }).from(ruleFile).where(eq(ruleFile.game, game));
  return row.release;
}

/** Adds what is new or changed as the next release. Old files stay, because duels go on with the rules they began with. */
export async function saveRules(db: Db, game: GameModule, files: RuleFile[]): Promise<number> {
  const hash = sql<string>`md5(${ruleFile.body})`;
  const old = new Map((await db.selectDistinctOn([ruleFile.name], { name: ruleFile.name, hash }).from(ruleFile).where(eq(ruleFile.game, game.id)).orderBy(ruleFile.name, sql`${ruleFile.release} desc`)).map((r) => [r.name, r.hash]));
  const changed = files.filter((f) => old.get(f.name) !== createHash("md5").update(f.body).digest("hex"));
  const release = (await latestRelease(db, game.id) ?? 0) + 1;
  await db.transaction(async (tx) => {
    for (let i = 0; i < changed.length; i += CHUNK) await tx.insert(ruleFile).values(changed.slice(i, i + CHUNK).map((f) => ({ ...f, game: game.id, release })));
  });
  return changed.length;
}

export const libraryOf = (db: Db, game: string, release: number): RuleLibrary => ({
  async read(names) {
    if (!names.length) return new Map();
    const rows = await db.selectDistinctOn([ruleFile.name], { name: ruleFile.name, body: ruleFile.body }).from(ruleFile)
      .where(and(eq(ruleFile.game, game), inArray(ruleFile.name, names), lte(ruleFile.release, release))).orderBy(ruleFile.name, sql`${ruleFile.release} desc`);
    return new Map(rows.map((r) => [r.name, r.body]));
  },
  async cardIds(externalIds) {
    if (!externalIds.length) return new Map();
    return new Map((await db.select({ id: card.id, externalId: card.externalId }).from(card).where(and(eq(card.game, game), inArray(card.externalId, externalIds)))).map((r) => [r.externalId, r.id]));
  },
  async externalId(id) {
    return (await db.select({ externalId: card.externalId }).from(card).where(and(eq(card.game, game), eq(card.id, id))))[0]?.externalId ?? null;
  },
});
