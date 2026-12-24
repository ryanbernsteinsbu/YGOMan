"use client";

import { Hourglass, Send, ThumbsUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Cards } from "@/core/deck-rules";
import type { SeenEntry } from "@/core/duel-rules";

/** What a player says without words. Thinking stays until they are done, and each OK shows once. */
export const Signal = ({ thinking, ok }: { thinking: boolean; ok: number | null }) => (thinking ? <span role="img" aria-label="Thinking" data-sign="hourglass" className="size-10 shrink-0 animate-pulse text-[#d08700]"><Hourglass className="size-full" /></span>
  : ok !== null && <span key={ok} role="img" aria-label="OK" data-sign="thumb" className="fx-ok h-10 shrink-0 text-[#1f9d4c]"><ThumbsUp className="size-full" /></span>);

/** Shows for a moment by how much life points changed. */
export function LifeChange({ life }: { life: number }) {
  const [last, setLast] = useState({ life, by: 0, n: 0 });
  if (last.life !== life) setLast({ life, by: life - last.life, n: last.n + 1 });
  return last.by !== 0 && <span key={last.n} aria-hidden className={`fx-fade pointer-events-none font-bold tabular-nums ${last.by < 0 ? "text-danger" : "text-[#1f9d4c]"}`}>{last.by < 0 ? "−" : "+"}{Math.abs(last.by)}</span>;
}

/** One player's name, life points and what they are signalling. */
export function PlayerBox({ name, wins, online, life, lifeName, active, thinking, ok, canChange, showChange, onLife }: {
  showChange: boolean;
  name: string; wins: number; online: boolean; life: number; lifeName: string; active: boolean; thinking: boolean; ok: number | null; canChange: boolean; onLife: (by: number) => void;
}) {
  const [amount, setAmount] = useState("");
  const n = Math.abs(Math.trunc(Number(amount))) || 0;
  const change = (by: number) => { onLife(by); setAmount(""); };
  return (
    <div className="relative flex items-center gap-2">
    <span role="status" className="z-30 flex shrink-0 empty:hidden lg:absolute lg:right-full lg:mr-3"><Signal thinking={thinking} ok={ok} /></span>
    <section aria-label={name} className={`life panel min-w-0 flex-1 p-2.5 ${active ? "border-accent" : ""}`} style={{ "--life": life / 8000 } as React.CSSProperties}>
      <div className="flex min-h-10 items-center gap-2">
        <h2 className="min-w-0 truncate font-semibold">{name}<span className="text-xs font-normal text-muted">{wins > 0 && ` · ${wins} won`}{!online && " · Away"}</span></h2>
        {showChange && <span className="ml-auto text-lg"><LifeChange life={life} /></span>}
        <p className="ml-auto shrink-0 text-2xl font-bold tabular-nums" aria-label={`${life} ${lifeName}`}>{life}<span className="ml-1 text-xs font-normal text-muted">{lifeName}</span></p>
      </div>
      {canChange && (
        <form className="mt-1.5 flex gap-1" onSubmit={(e) => { e.preventDefault(); if (n) change(-n); }}>
          <input aria-label={`${lifeName} to add or take from ${name}`} inputMode="numeric" placeholder="1000" className="field min-h-8! w-full min-w-0 py-0! text-sm" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, "").slice(0, 6))} />
          <button className="chip" disabled={!n} title="Take this many">−</button>
          <button type="button" className="chip" disabled={!n} title="Add this many" onClick={() => change(n)}>+</button>
          <button type="button" className="chip" disabled={life < 1} title="Halve" onClick={() => change(-Math.floor(life / 2))}>½</button>
        </form>
      )}
    </section>
    </div>
  );
}

export function Line({ entry, names, cards, onLook }: { entry: SeenEntry; names: string[]; cards: Cards; onLook: (id: number) => void }) {
  if (entry.chat) return <p className="rounded-md bg-accent/15 px-2 py-1 break-words"><b>{names[entry.by]}:</b> {entry.text}</p>;
  const ids = entry.ids ?? [];
  const link = (id: number, i: number) => <button key={i} type="button" className="link cursor-pointer text-left text-ink" onPointerEnter={() => onLook(id)} onClick={() => onLook(id)}>{cards[id]?.name ?? "a card"}</button>;
  const parts = entry.text.replace(/@([01])/g, (_, seat) => names[Number(seat)]).split("%");
  // With one % it stands for all the cards; with more, each stands for one.
  const shown = (i: number) => (!entry.ids ? (entry.count === 1 || !entry.count ? "a card" : `${entry.count} cards`)
    : parts.length > 2 ? link(ids[i], i) : ids.flatMap((id, j) => (j ? [", ", link(id, j)] : [link(id, j)])));
  return <p className="text-muted"><b className="font-medium text-ink">{names[entry.by]}</b> {parts.map((text, i) => <span key={i}>{i > 0 && shown(i - 1)}{text}</span>)}</p>;
}

export function Log({ log, names, cards, canTalk, newAfter = Infinity, onLook, onSay }: {
  /** Lines after this one get a mark. */
  newAfter?: number;
  log: SeenEntry[]; names: [string, string]; cards: Cards; canTalk: boolean; onLook: (id: number) => void; onSay: (text: string) => void }) {
  const list = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const last = log.at(-1)?.n;
  useEffect(() => { const el = list.current; if (el) el.scrollTop = el.scrollHeight; }, [last]);
  return (
    <section aria-label="Log and chat" className="panel flex min-h-0 flex-1 flex-col p-2.5 max-lg:h-80 max-lg:flex-none">
      <div ref={list} role="log" className="grid min-h-0 flex-1 content-start gap-1 overflow-y-auto text-[0.8rem] leading-snug">
        {log.filter((entry, i) => entry.effect?.do !== "resolve" && (entry.effect?.do !== "shuffle" || entry.text !== log[i + 1]?.text || entry.by !== log[i + 1].by)).map((entry) => <div key={entry.n} className={entry.n > newAfter ? "border-l-2 border-accent pl-1.5" : ""}><Line entry={entry} names={names} cards={cards} onLook={onLook} /></div>)}
      </div>
      {canTalk && (
        <form className="mt-2 flex gap-1" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onSay(text); setText(""); } }}>
          <input aria-label="Message" placeholder="Say something" maxLength={300} className="field min-h-9! w-full min-w-0 text-sm" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn min-h-9! px-2.5!" aria-label="Send"><Send /></button>
        </form>
      )}
    </section>
  );
}
