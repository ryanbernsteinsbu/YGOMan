"use client";

import { type ReactNode, useState } from "react";
import type { Cards } from "@/core/deck-rules";
import type { DeckSettings } from "@/games/types";

/** Up to 10 cards in a row, which grow with the page. */
export const GRID = "grid grid-cols-[repeat(auto-fill,minmax(max(var(--least-card,4.25rem),(100%-9*0.375rem)/10-0.5px),1fr))] gap-1.5";

/** How many cards of each kind there are. Pressing one shows its parts. */
export function GroupCounts({ ids, cards, groups, children }: { ids: number[]; cards: Cards; groups: DeckSettings["groups"]; children?: ReactNode }) {
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const counted = groups.map((g) => ({ ...g, ids: ids.filter((id) => cards[id].group === g.id) }));
  const shown = counted.find((g) => g.id === openGroup && g.ids.length);
  const parts = shown ? [...Map.groupBy(shown.ids, (id) => cards[id].part ?? "Other")].sort((a, b) => b[1].length - a[1].length) : [];
  return (
    <div className="flex flex-wrap items-stretch gap-2">
      {counted.map((g) => (
        <button
          key={g.id} className="grid size-14 cursor-pointer content-center rounded-lg text-center text-white disabled:cursor-default" style={{ background: g.color }}
          aria-expanded={openGroup === g.id} disabled={!g.ids.length} onClick={() => setOpenGroup(openGroup === g.id ? null : g.id)}
        >
          <span className="text-xl leading-6 font-bold tabular-nums">{g.ids.length}</span><span className="text-[0.65rem]">{g.name}</span>
        </button>
      ))}
      <div className="panel grid size-14 content-center text-center"><span className="text-xl leading-6 font-bold tabular-nums">{ids.length}</span><span className="text-[0.65rem] text-muted">Total</span></div>
      {children}
      {shown && (
        <p className="flex basis-full flex-wrap gap-2 text-sm">
          {parts.map(([part, of]) => <span key={part} className="rounded-md border px-2 py-0.5" style={{ borderColor: shown.color }}><b className="tabular-nums">{of.length}</b> {part}</span>)}
        </p>
      )}
    </div>
  );
}
