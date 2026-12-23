// Usage: npm run import -- ygo
import { mkdir, writeFile } from "node:fs/promises";
import { saveCatalog } from "@/core/catalog";
import { db } from "@/db";
import { getGame } from "@/games";

const game = getGame(process.argv[2] ?? "ygo");
const dir = `.data/catalog/${game.id}`;
await mkdir(dir, { recursive: true });
console.log(`Loading ${game.name}. The first run takes several minutes.`);
const catalog = await game.loadCatalog(dir);
const saved = await saveCatalog(db, game, catalog);
await writeFile(`${dir}/unmatched.txt`, catalog.unmatched.join("\n"));
console.log(`Saved ${saved.cards} cards and ${saved.printings} printings.`);
console.log(`${saved.unmatched} products matched no card; see ${dir}/unmatched.txt`);
process.exit();
