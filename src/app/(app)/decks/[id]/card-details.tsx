"use client";

import { ArrowLeft, ArrowRight, ArrowRightLeft, Minus, Plus, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { CardImage } from "@/components/card-image";
import type { DeckCard, DeckDoc, Place } from "@/core/deck-rules";
import type { DeckSettings } from "@/games/types";
import { CardFacts } from "./card-tile";

/** Everything you can do with one card, as buttons. This is how touch and keyboards get what the mouse does by dragging. */
export function CardDetails({ card, place, doc, game, readOnly, onClose, onAdd, onRemove, onMove, onFlags }: {
  card: DeckCard;
  /** Which copy was opened, or null from the search. */
  place: Place | null;
  doc: DeckDoc;
  game: DeckSettings;
  readOnly: boolean;
  onClose: () => void;
  onAdd: (zone: string) => string | null;
  onRemove: (place: Place) => void;
  onMove: (from: Place, to: Place) => string | null;
  onFlags: (flags: string[]) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [custom, setCustom] = useState("");
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const flags = doc.flags[card.id] ?? [];
  const known = game.flags.flatMap((g) => g.flags);
  const own = [...new Set(Object.values(doc.flags).flat())].filter((f) => !known.includes(f)).sort();
  const groups = own.length ? [...game.flags, { name: "Your own", flags: own }] : game.flags;
  const toggle = (flag: string) => onFlags(flags.includes(flag) ? flags.filter((f) => f !== flag) : [...flags, flag]);
  const zones = game.zones.filter((z) => z.any || z.id === card.zone);
  const count = (zone: string) => (doc.zones[zone] ?? []).filter((id) => id === card.id).length;
  const inDeck = zones.some((z) => count(z.id));

  return (
    <dialog
      ref={dialog}
      aria-label={card.name}
      className="m-auto max-h-[92dvh] w-[min(46rem,calc(100vw-1rem))] overflow-y-auto rounded-2xl border border-line bg-panel p-4 text-sm text-ink backdrop:bg-black/60"
      onClose={(e) => !e.currentTarget.open && onClose()}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
        <CardImage cardId={card.id} size="full" className="mx-auto w-32 self-start sm:w-full" />
        <div>
          <CardFacts card={card} format={game.kind ? null : doc.format} era={doc.format} />
          {!readOnly && (
            <div className="mt-4 grid gap-2 border-t border-line pt-3">
              {zones.map((z) => (
                <div key={z.id} className="flex items-center gap-2">
                  <span className="w-24">{z.name}</span>
                  <button className="btn min-w-10" aria-label={`Remove one from the ${z.name.toLowerCase()}`} disabled={!count(z.id)} onClick={() => { setMessage(null); onRemove({ zone: z.id, index: doc.zones[z.id].lastIndexOf(card.id) }); }}><Minus /></button>
                  <span className="w-5 text-center font-semibold tabular-nums">{count(z.id)}</span>
                  <button className="btn min-w-10" aria-label={`Add one to the ${z.name.toLowerCase()}`} onClick={() => setMessage(onAdd(z.id))}><Plus /></button>
                </div>
              ))}
              {place && (
                <div className="flex flex-wrap gap-2">
                  {zones.filter((z) => z.id !== place.zone).map((z) => (
                    <button key={z.id} className="btn" onClick={() => { const no = onMove(place, { zone: z.id, index: (doc.zones[z.id] ?? []).length }); if (no) setMessage(no); else onClose(); }}><ArrowRightLeft />Move to {z.name.toLowerCase()}</button>
                  ))}
                  <button className="btn" disabled={place.index === 0} onClick={() => onMove(place, { zone: place.zone, index: place.index - 1 })}><ArrowLeft />Move earlier</button>
                  <button className="btn" disabled={place.index >= doc.zones[place.zone].length - 1} onClick={() => onMove(place, { zone: place.zone, index: place.index + 2 })}><ArrowRight />Move later</button>
                </div>
              )}
              <p role="status" className="error">{message}</p>
            </div>
          )}
        </div>
      </div>
      {(inDeck || flags.length > 0) && !readOnly && (
        <section className="mt-3 border-t border-line pt-3">
          <h3 className="font-semibold">Flags in this {game.kind === "cube" ? "cube" : "deck"}</h3>
          <div className="mt-2 grid gap-2">
            {groups.map((g) => (
              <div key={g.name} role="group" aria-label={g.name} className="flex gap-1.5">
                <span className="w-20 shrink-0 pt-1 text-muted">{g.name}</span>
                <span className="flex flex-wrap gap-1.5">{g.flags.map((f) => <button key={f} className="chip" aria-pressed={flags.includes(f)} onClick={() => toggle(f)}>{f}</button>)}</span>
              </div>
            ))}
          </div>
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); const flag = custom.trim(); if (flag && !flags.includes(flag)) onFlags([...flags, flag]); setCustom(""); }}>
            <input aria-label="Your own flag" className="filter max-w-56" placeholder="Your own flag" maxLength={40} value={custom} onChange={(e) => setCustom(e.target.value)} />
            <button className="btn"><Plus />Add flag</button>
          </form>
        </section>
      )}
      {readOnly && flags.length > 0 && <p className="mt-3 border-t border-line pt-3 text-muted">{flags.join(" · ")}</p>}
      <div className="mt-4 text-right"><button className="btn" onClick={() => dialog.current?.close()}><X />Close</button></div>
    </dialog>
  );
}
