"use client";

import { Table } from "@/app/duel/[token]/table";
import { useDuel } from "@/app/duel/[token]/use-duel";
import { ThemeButton } from "@/components/theme-button";
import { boardFor } from "@/core/duel-rules";
import type { DuelBoard } from "@/games/types";

export function WatchRoom({ token, board, guest }: { token: string; board: DuelBoard; guest: boolean }) {
  const { duel, connected, act } = useDuel(token, true);
  const status = connected ? null : "Connection lost. Trying again…";
  if (duel && duel !== "gone" && duel.view.table) {
    return <Table key={duel.view.table.start} duel={duel} table={duel.view.table} board={boardFor(board, duel.view.formats)} tokens={[]} status={status} act={act} guest={guest} />;
  }
  return (
    <main className="mx-auto max-w-[90rem] px-4 py-5">
      <div className="mb-4 flex justify-end"><ThemeButton /></div>
      <h1>Watch a duel</h1>
      <p role="status" className="min-h-5 text-sm text-danger">{status}</p>
      {duel === "gone" ? <p>This duel was closed.</p>
        : !duel ? <p className="text-muted">Connecting…</p>
          : <p>{duel.view.players.map((p) => p.name).join(" and ")} {duel.view.players.length > 1 ? "are" : "is"} getting ready. The game appears here as soon as it starts.</p>}
    </main>
  );
}
