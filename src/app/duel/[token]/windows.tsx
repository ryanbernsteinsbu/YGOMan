"use client";

import { X } from "lucide-react";
import { type DragEvent, type MouseEvent, type ReactNode, useState } from "react";
import { CardImage } from "@/components/card-image";
import type { Cards } from "@/core/deck-rules";
import type { SeenCard } from "@/core/duel-rules";
import { Back, HandCard } from "./tiles";

/** The cards of one pile, above the table. The table stays usable, so a card can be dragged out. */
export function PileWindow({ title, cards, list, marks, unseen, hidden, canDrag, onOpen, onLook, onDrag, onClose, children }: {
  /** How many more cards there are that this player may not see. */
  unseen: number; marks: Record<number, "target">;
  title: string; cards: Cards; list: SeenCard[]; hidden: boolean; canDrag: boolean; onClose: () => void; children?: ReactNode;
  onOpen: (e: MouseEvent<HTMLElement>, card: SeenCard) => void; onLook: (id: number | null) => void; onDrag: (e: DragEvent<HTMLElement>, card: SeenCard) => void;
}) {
  const [filter, setFilter] = useState("");
  const wanted = filter.trim().toLowerCase();
  const shown = list.filter((c) => !wanted || (c.id !== null && cards[c.id]?.name.toLowerCase().includes(wanted)));
  return (
    <section
      aria-label={title} hidden={hidden}
      className="fixed inset-x-2 top-2 z-30 flex max-h-[55dvh] flex-col gap-2 rounded-xl border border-accent bg-panel p-3 shadow-2xl [&[hidden]]:hidden lg:right-[20rem] lg:left-[16rem]"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">{title} <span className="font-normal text-muted tabular-nums">{list.length + unseen}</span></h2>
        {list.length > 10 && <input aria-label="Find a card" placeholder="Find a card" className="filter max-w-48" value={filter} onChange={(e) => setFilter(e.target.value)} />}
        <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">{children}<button className="btn min-h-8!" onClick={onClose}><X />Close</button></div>
      </div>
      {shown.length || (unseen && !wanted) ? (
        <ul className="grid min-h-0 grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-1.5 overflow-y-auto">
          {shown.map((c) => (
            <li key={c.uid} className={c.up || c.id === null ? "" : "opacity-90"}>
              <HandCard card={c} cards={cards} target={c.uid in marks} draggable={canDrag} className="w-full" onOpen={(e) => onOpen(e, c)} onLook={() => onLook(c.id)} onDragStart={(e) => onDrag(e, c)} />
            </li>
          ))}
          {!wanted && Array.from({ length: unseen }, (_, i) => <li key={`unseen-${i}`} aria-label="Face-down card"><Back className="w-full" /></li>)}
        </ul>
      ) : <p className="py-4 text-center text-muted">{list.length ? "No card has that name." : "Empty"}</p>}
    </section>
  );
}

/** Cards someone shows to everyone. */
export function Shown({ title, ids, cards, canPoint, onPoint, onLook, onClose }: { title: string; ids: number[]; cards: Cards; canPoint: boolean; onPoint: (index: number) => void; onLook: (id: number) => void; onClose: () => void }) {
  return (
    <section role="status" aria-label={title} className="fixed inset-x-2 top-2 z-40 mx-auto w-fit max-w-[min(56rem,calc(100vw-1rem))] rounded-xl border-2 border-accent bg-panel p-3 shadow-2xl">
      <div className="mb-2 flex items-center justify-between gap-4"><h2 className="font-semibold">{title}</h2><button className="btn min-h-8!" onClick={onClose}><X />Close</button></div>
      <ul className="flex max-h-[45dvh] flex-wrap justify-center gap-2 overflow-y-auto">
        {ids.map((id, i) => (
          <li key={i} className="w-24 sm:w-32">
            <button className="block w-full cursor-pointer disabled:cursor-default" disabled={!canPoint} aria-label={`Point at ${cards[id]?.name}`} title={canPoint ? "Click to point at it" : undefined} onPointerEnter={() => onLook(id)} onClick={() => onPoint(i)}><CardImage cardId={id} size="full" /></button>
            <span className="mt-1 block text-center text-xs">{cards[id]?.name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
