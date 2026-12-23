import type { GameModule } from "./types";
import { ygo } from "./ygo";

export const games: GameModule[] = [ygo];

export function getGame(id: string): GameModule {
  const game = games.find((g) => g.id === id);
  if (!game) throw new Error(`Unknown game "${id}"`);
  return game;
}
