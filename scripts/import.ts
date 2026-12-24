// Usage: npm run import (every game) or npm run import -- ygo
import { mkdir, writeFile } from "node:fs/promises";
import { saveCatalog } from "@/core/catalog";
import { savePlayedWith } from "@/core/played-with";
import { saveRules } from "@/core/rule-files";
import { db } from "@/db";
import { games, getGame } from "@/games";

for (const game of process.argv[2] ? [getGame(process.argv[2])] : games) {
  const dir = `.data/catalog/${game.id}`;
  await mkdir(dir, { recursive: true });
  console.log(`Loading ${game.name}: cards, printings, prices and banlists. The first run takes several minutes.`);
  const catalog = await game.loadCatalog(dir);
  const saved = await saveCatalog(db, game, catalog);
  await writeFile(`${dir}/unmatched.txt`, catalog.unmatched.join("\n"));
  console.log(`Saved ${saved.cards} cards and ${saved.printings} printings.`);
  console.log(`${saved.unmatched} products matched no card; see ${dir}/unmatched.txt`);
  if (game.referee) {
    console.log("Loading the rules for automatic duels.");
    try {
      const files = await (await game.referee()).loadRules(dir, catalog.cards);
      console.log(`${await saveRules(db, game, files)} of ${files.length} rule files are new or changed.`);
    } catch (error) {
      console.error("The rules didn't load, so the old ones stay.", error);
      process.exitCode = 1;
    }
  }
  if (!game.loadDecks) continue;
  console.log("Loading recent tournament decks. The first run takes about 10 minutes.");
  try {
    const decks = await game.loadDecks(dir);
    console.log(`Saved what is played together with ${await savePlayedWith(db, game.id, decks)} cards, from ${decks.length} decks.`);
  } catch (error) {
    console.error("The decks didn't load, so the old ones stay. Everything else is up to date.", error);
    process.exitCode = 1;
  }
}
process.exit();
