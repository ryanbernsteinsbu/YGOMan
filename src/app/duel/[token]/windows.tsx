"use client";

import { X } from "lucide-react";
import { type DragEvent, type MouseEvent, type ReactNode, useEffect, useState } from "react";
import { CardImage } from "@/components/card-image";
import type { Cards, DeckCard } from "@/core/deck-rules";
import type { Related } from "@/core/deck-search";
import type { SeenCard, SeenEntry } from "@/core/duel-rules";
import { Floating, Grip } from "./floating";
import { Back, HandCard, type Mark } from "./tiles";

/** The cards of one pile, above the table. The table stays usable, so a card can be dragged out. */
export function PileWindow({ title, cards, list, unseen, hidden, canDrag, onOpen, onLook, onDrag, onClose, caption, empty = "Empty", markOf, floating = false, children }: {
  /** Opens in the middle and can be moved, as in automatic duels. */
  floating?: boolean;
  markOf?: (uid: number) => Mark | undefined;
  /** Written under a card. */
  caption?: (id: number | null) => string | undefined;
  /** What it says without any cards. */
  empty?: string;
  /** How many more cards there are that this player may not see. */
  unseen: number;
  title: string; cards: Cards; list: SeenCard[]; hidden: boolean; canDrag: boolean; onClose: () => void; children?: ReactNode;
  onOpen: (e: MouseEvent<HTMLElement>, card: SeenCard) => void; onLook: (id: number | null) => void; onDrag: (e: DragEvent<HTMLElement>, card: SeenCard) => void;
}) {
  const [filter, setFilter] = useState("");
  const wanted = filter.trim().toLowerCase();
  const shown = list.filter((c) => !wanted || (c.id !== null && cards[c.id]?.name.toLowerCase().includes(wanted)));
  const look = "flex flex-col gap-2 rounded-xl border border-accent bg-panel p-3 shadow-2xl";
  const inside = (
    <>
      <header className="flex flex-wrap items-center gap-2">
        {floating && <Grip />}
        <h2 className="font-semibold">{title} <span className="font-normal text-muted tabular-nums">{list.length + unseen}</span></h2>
        {list.length > 10 && <input aria-label="Find a card" placeholder="Find a card" className="filter max-w-48" value={filter} onChange={(e) => setFilter(e.target.value)} />}
        <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">{children}<button className="btn min-h-8!" onClick={onClose}><X />Close</button></div>
      </header>
      {shown.length || (unseen && !wanted) ? (
        <ul className="grid min-h-0 grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-1.5 overflow-y-auto p-1">
          {shown.map((c) => (
            <li key={c.uid} className={c.up || c.id === null ? "" : "opacity-90"}>
              <HandCard card={c} cards={cards} mark={markOf?.(c.uid)} draggable={canDrag} className="w-full" onOpen={(e) => onOpen(e, c)} onLook={() => onLook(c.id)} onDragStart={(e) => onDrag(e, c)} />
              {caption && <span className="block text-center text-xs tabular-nums">{caption(c.id)}</span>}
            </li>
          ))}
          {!wanted && Array.from({ length: unseen }, (_, i) => <li key={`unseen-${i}`} aria-label="Face-down card"><Back className="w-full" /></li>)}
        </ul>
      ) : <p className="py-4 text-center text-muted">{list.length ? "No card has that name." : empty}</p>}
    </>
  );
  return floating ? <Floating kind="pile" label={title} className={`${look} max-h-[70dvh] w-[min(40rem,calc(100vw-1rem))]!`}>{inside}</Floating>
    : <section aria-label={title} hidden={hidden} className={`${look} fixed inset-x-2 top-2 z-30 max-h-[55dvh] [&[hidden]]:hidden lg:right-[20rem] lg:left-[16rem]`}>{inside}</section>;
}

/** Cards that belong with one card: from its archetypes, and from the decks it is played in. */
export function RelatedWindow({ card, format, floating, onOpen, onLook, onClose }: {
  floating: boolean;
  card: DeckCard; format: string | null; onOpen: (e: MouseEvent<HTMLElement>, card: DeckCard) => void; onLook: (card: DeckCard) => void; onClose: () => void;
}) {
  const [found, setFound] = useState<Related | string | null>(null);
  const [group, setGroup] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    fetch(`/api/cards/${card.id}/related?${new URLSearchParams(format ? { format } : {})}`, { signal: abort.signal })
      .then(async (res) => setFound(res.ok ? await res.json() : res.status === 401 ? "Sign in to look up related cards." : "The related cards didn't load. Close this and try again."))
      .catch(() => { if (!abort.signal.aborted) setFound("The related cards didn't load. Close this and try again."); });
    return () => abort.abort();
  }, [card.id, format]);
  const { groups, cards } = found && typeof found !== "string" ? found : { groups: [], cards: {} };
  const { ids = [], shares, decks } = groups[group] ?? {};
  const list = ids.map((id): SeenCard => ({ uid: id, id, by: 0, up: true, turned: false, counters: 0 }));
  const percent = (id: number | null) => (shares && id !== null ? `${Math.round(shares[id] * 100)}%` : undefined);
  return (
    <PileWindow
      floating={floating} title={`Related to ${card.name}`} cards={cards} list={list} unseen={0} hidden={false} canDrag={false} onClose={onClose} onDrag={() => {}}
      onOpen={(e, c) => onOpen(e, cards[c.id!])} onLook={(id) => { if (id !== null) onLook(cards[id]); }} caption={percent} empty={found === null ? "Loading…" : typeof found === "string" ? found : groups.length ? "No other cards" : "It has no archetype, and too few recent tournament decks play it."}
    >
      {shares && <span className="text-muted">Share of {decks} tournament decks with it</span>}
      {groups.map((g, i) => <button key={g.name} className="chip" aria-pressed={i === group} onClick={() => setGroup(i)}>{g.name} <span className="text-muted tabular-nums">{g.ids.length}</span></button>)}
    </PileWindow>
  );
}

/** Lets shown cards flash over the table, one line of the log after the other. */
export function Reveal({ entries }: { entries: SeenEntry[] }) {
  const [done, setDone] = useState(0);
  const now = entries.find((entry) => entry.n > done);
  const ids = now?.ids ?? [];
  return now && (
    <ul key={now.n} aria-hidden data-fx="show" style={{ animationDuration: `${Math.min(4, 1.6 + ids.length * 0.3)}s` }} onAnimationEnd={() => setDone(now.n)} className="fx-fade pointer-events-none absolute inset-x-0 top-[22%] z-40 flex flex-wrap justify-center gap-2 lg:left-(--strip)">
      {ids.map((id, i) => <li key={i} className={`rounded-[4%] shadow-[0_0_1.5rem_0.3rem_#3b9cff] ${ids.length > 8 ? "w-(--cw)" : "w-[calc(var(--cw)*1.6)]"}`}><CardImage cardId={id} size={ids.length > 8 ? "thumb" : "full"} /></li>)}
    </ul>
  );
}

/** Cards someone holds up on the manual table. */
export function Shown({ title, ids, cards, canPoint, onPoint, onLook, onClose }: { title: string; ids: number[]; cards: Cards; canPoint: boolean; onPoint: (index: number) => void; onLook: (id: number) => void; onClose: () => void }) {
  return (
    <section role="status" aria-label={title} className="fixed inset-x-2 top-2 z-40 mx-auto w-fit max-w-[min(56rem,calc(100vw-1rem))] rounded-xl border-2 border-accent bg-panel p-3 shadow-2xl">
      <header className="mb-2 flex items-center justify-between gap-4"><h2 className="font-semibold">{title}</h2><button className="btn min-h-8!" onClick={onClose}><X />Close</button></header>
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
