"use client";

import { Check, Eye, EyeOff, X } from "lucide-react";
import { useState } from "react";
import { CardImage } from "@/components/card-image";
import { CardSearch } from "@/components/card-search";
import type { Cards } from "@/core/deck-rules";
import type { Ask } from "@/core/duel-rules";
import { Back } from "./tiles";

const count = (ask: Ask, picked: number) => (ask.max > 1 ? ` ${picked} of ${ask.min === ask.max ? ask.min : `${ask.min} to ${ask.max}`}` : "");

/** What to decide when it is chosen on the table itself, with the buttons that end it. */
export function AskBar({ ask, title, picked, low, onAnswer }: { ask: Ask; title: string; picked: number[]; low: boolean; onAnswer: (picks: number[]) => void }) {
  return (
    // On large screens it lies over the hand where nothing has to be chosen, so the board doesn't move.
    <div role="status" className={`flex min-h-10 flex-wrap items-center justify-center gap-2 rounded-lg border border-accent bg-panel px-3 py-1 text-sm lg:absolute ${low ? "lg:bottom-2" : "lg:top-1"} lg:right-0 lg:left-(--strip) lg:z-30 lg:mx-auto lg:w-fit lg:shadow-2xl`}>
      <b>{title}</b>
      {ask.max > 1 && <button className="btn-main min-h-8!" disabled={picked.length < ask.min} onClick={() => onAnswer(picked)}><Check />Confirm{count(ask, picked.length)}</button>}
      {ask.none && <button className="btn min-h-8!" onClick={() => onAnswer([])}><X />{ask.none}</button>}
    </div>
  );
}

/** What to decide when it isn't on the table: cards from anywhere, options, or the name of a card. */
export function Asking({ ask, title, cards, placeName, picked, onPick, onAnswer, onLook }: {
  ask: Ask; title: string; cards: Cards; placeName: (key: string) => string; picked: number[]; onPick: (index: number) => void; onAnswer: (picks: number[], name?: number) => void; onLook: (id: number | null) => void;
}) {
  const [small, setSmall] = useState(false);
  const [filter, setFilter] = useState("");
  const wanted = filter.trim().toLowerCase();
  const several = ask.max > 1;
  const mark = (i: number) => (ask.picks[i].chosen || picked.includes(i) ? "bg-accent/25 ring-3 ring-accent" : "");
  return (
    <section aria-label={title} className="fixed inset-x-2 top-2 z-30 mx-auto flex max-h-[60dvh] w-fit max-w-4xl flex-col lg:right-[20rem] lg:left-[16rem] gap-2 rounded-xl border-2 border-accent bg-panel p-3 shadow-2xl">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">{title}</h2>
        {ask.kind === "cards" && ask.picks.length > 12 && !small && <input aria-label="Find a card" placeholder="Find a card" className="filter max-w-48" value={filter} onChange={(e) => setFilter(e.target.value)} />}
        <div className="ml-auto flex flex-wrap gap-2 text-sm">
          {several && <button className="btn-main min-h-8!" disabled={picked.length < ask.min} onClick={() => onAnswer(picked)}><Check />Confirm{count(ask, picked.length)}</button>}
          {ask.none && <button className="btn min-h-8!" onClick={() => onAnswer([])}><X />{ask.none}</button>}
          <button className="btn min-h-8!" aria-expanded={!small} onClick={() => setSmall(!small)}>{small ? <Eye /> : <EyeOff />}{small ? "Show the choices" : "See the table"}</button>
        </div>
      </div>
      {small ? null : ask.kind === "name" ? <div className="w-[min(32rem,90vw)] overflow-y-auto p-1"><CardSearch autoFocus onPick={(hit) => onAnswer([], hit.cardId)} /></div>
        : ask.kind === "options" ? (
          <div className="flex min-h-0 flex-wrap items-start gap-3 overflow-y-auto">
            {ask.picks[0]?.id ? <span className="w-24 shrink-0" onPointerEnter={() => onLook(ask.picks[0].id!)}><CardImage cardId={ask.picks[0].id} size="full" /></span> : null}
            <div className={`flex min-w-0 flex-1 gap-2 ${ask.picks.length > 6 ? "flex-wrap" : "flex-col"}`}>
              {ask.picks.map((p, i) => <button key={i} className={`btn justify-start! text-left ${mark(i)}`} aria-pressed={several ? picked.includes(i) : undefined} onClick={() => onPick(i)}>{p.label}</button>)}
            </div>
          </div>
        ) : (
          <ul className="flex min-h-0 flex-wrap justify-center gap-2 overflow-y-auto p-1">
            {ask.picks.map((p, i) => (!wanted || (p.id && cards[p.id]?.name.toLowerCase().includes(wanted)) ? (
              <li key={i} className="w-20 sm:w-28">
                <button className={`relative block w-full cursor-pointer rounded-lg p-1 hover:bg-accent/15 ${mark(i)}`} aria-pressed={p.chosen || picked.includes(i)} aria-label={[p.id ? cards[p.id]?.name : "Face-down card", p.label, p.zone && placeName(p.zone)].filter(Boolean).join(", ")} onPointerEnter={() => onLook(p.id ?? null)} onFocus={() => onLook(p.id ?? null)} onClick={() => onPick(i)}>
                  {p.id ? <CardImage cardId={p.id} /> : <Back className="w-full" />}
                  {ask.ordered && picked.includes(i) && <span className="absolute top-0 left-0 grid size-7 place-items-center rounded-full bg-accent font-bold text-white">{picked.indexOf(i) + 1}</span>}
                  <span className="mt-1 block text-center text-xs leading-tight">{p.label && <b className="block">{p.label}</b>}{p.zone && <span className="text-muted">{placeName(p.zone)}</span>}</span>
                </button>
              </li>
            ) : null))}
          </ul>
        )}
    </section>
  );
}
