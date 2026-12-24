"use client";

import { Link } from "@/components/link";
import type { DeckSettings, DuelBoard } from "@/games/types";
import { boardFor } from "@/core/duel-rules";
import { ThemeButton } from "@/components/theme-button";
import { Lobby } from "./lobby";
import { Table } from "./table";
import { useDuel } from "./use-duel";

export interface Option<Id = number> { id: Id; name: string }

export function DuelRoom({ token, board, game, tokens, friends, decks }: {
  token: string; board: DuelBoard; game: DeckSettings; tokens: Option[]; friends: Option<string>[]; decks: Option[];
}) {
  const { duel, connected, error, act } = useDuel(token);
  const status = !connected ? "Connection lost. Trying again…" : error;
  if (duel && duel !== "gone" && duel.view.table) {
    return <Table key={duel.view.table.start} duel={duel} table={duel.view.table} board={boardFor(board, duel.view.formats)} tokens={tokens} status={status} act={act} />;
  }
  return (
    <main className="mx-auto max-w-[90rem] px-4 py-5 has-data-wide:max-w-none">
      <div className="mb-4 flex items-center justify-between"><Link className="text-sm font-semibold" href="/duel">Back to duels</Link><ThemeButton /></div>
      <h1>Duel</h1>
      <p role="status" className="min-h-5 text-sm text-danger">{status}</p>
      {duel === "gone" ? <p>This duel was closed. <Link className="link" href="/duel">Leave</Link></p>
        : !duel ? <p className="text-muted">Connecting…</p>
          : <Lobby view={duel.view} cards={duel.cards} game={game} friends={friends} decks={decks} act={act} />}
    </main>
  );
}
