"use client";

import { BellOff, Check, Eye, EyeOff, X, Zap } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { CardImage } from "@/components/card-image";
import { CardSearch } from "@/components/card-search";
import type { Cards } from "@/core/deck-rules";
import { addsUp, type Ask, type ChainLink, totalsOf } from "@/core/duel-rules";
import { Floating, Grip } from "./floating";
import { Line } from "./side-panel";
import { Back } from "./tiles";

const count = (ask: Ask, picked: number) => (ask.max > 1 ? ` ${picked} of ${ask.min === ask.max ? ask.min : `${ask.min} to ${ask.max}`}` : "");

/** What every question about cards needs to say. */
interface Told { cards: Cards; names: [string, string]; onLook: (id: number | null) => void }
/** Says what a card on the table is and where, without giving a set card away. */
type NameOf = (uid: number) => string | null;

/** Escape says no. Not in the first moment, so a second press for the last question doesn't answer this one. */
const TOO_SOON_MS = 600;
function Buttons({ ask, picked, onAnswer }: { ask: Ask; picked: number[]; onAnswer: (picks: number[]) => void }) {
  const no = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const since = performance.now();
    const press = (e: globalThis.KeyboardEvent) => {
      const busy = e.repeat || performance.now() - since < TOO_SOON_MS || (e.target as Element).closest("input, select") || document.querySelector(":popover-open");
      if (e.key === "Escape" && !busy) no.current?.click();
    };
    window.addEventListener("keydown", press, true); // before the browser closes a menu with the same key
    return () => window.removeEventListener("keydown", press, true);
  }, [ask.n]);
  return <>
    {ask.total && <span role="status" className="self-center text-sm tabular-nums">Total <b>{totalsOf(ask.total, picked).join(" or ")}</b> of {ask.total.of}</span>}
    {ask.max > 1 && <button className="btn-main min-h-9!" disabled={picked.length < ask.min || (ask.total && !addsUp(ask.total, picked))} onClick={() => onAnswer(picked)}><Check />Confirm{ask.total ? "" : count(ask, picked.length)}</button>}
    {ask.none && <button className="btn min-h-9!" onClick={() => onAnswer([])} ref={no} aria-keyshortcuts="Escape"><X />{ask.none}<kbd aria-hidden className="ml-1 rounded border border-line px-1 text-[0.65rem] text-muted pointer-coarse:hidden">Esc</kbd></button>}
  </>;
}

/** The card a question is for. */
const Source = ({ id, cards, onLook }: { id: number } & Pick<Told, "cards" | "onLook">) => (
  <button type="button" className="chip" onPointerEnter={() => onLook(id)} onFocus={() => onLook(id)} onClick={() => onLook(id)}><span className="w-4"><CardImage cardId={id} /></span>{cards[id]?.name}</button>
);

/** What to decide when it is chosen on the table itself, with the buttons that end it. */
export function AskBar({ ask, title, picked, low, cards, onLook, onAnswer }: { ask: Ask; title: string; picked: number[]; low: boolean; onAnswer: (picks: number[]) => void } & Omit<Told, "names">) {
  return (
    // On large screens it lies over the hand where nothing has to be chosen, so the board doesn't move.
    <Floating
      kind={low ? "bar-low" : "bar"} label={title} role="status" place={`lg:absolute ${low ? "lg:bottom-2" : "lg:top-1"} lg:right-0 lg:left-(--strip) lg:mx-auto lg:w-fit`}
      className="relative z-30 flex min-h-10 flex-wrap items-center justify-center gap-2 rounded-lg border border-accent bg-panel px-3 py-1 text-sm lg:shadow-2xl"
    >
      <Grip />
      {ask.source !== undefined && <Source id={ask.source} cards={cards} onLook={onLook} />}
      <b>{title}</b>
      <Buttons ask={ask} picked={picked} onAnswer={onAnswer} />
    </Floating>
  );
}

/** The effects that wait to resolve, in the order they were activated. */
export function Chain({ chain, nameOf, cards, names, onLook }: { chain: ChainLink[]; nameOf: NameOf } & Told) {
  return (
    <ol aria-label="Chain" className="grid gap-1">
      {chain.map((link, i) => (
        <li key={i}>
          <button type="button" className={`flex w-full cursor-pointer items-center gap-2 rounded-lg p-1 text-left text-sm hover:bg-accent/15 ${i === chain.length - 1 ? "bg-accent/15" : ""}`} onPointerEnter={() => onLook(link.id)} onFocus={() => onLook(link.id)} onClick={() => onLook(link.id)}>
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-(--on-accent)">{i + 1}</span>
            <span className="w-8 shrink-0"><CardImage cardId={link.id} /></span>
            <span className="min-w-0"><b>{cards[link.id]?.name ?? "A card"}</b><span className="text-muted"> · {names[link.by]}</span>{link.text && <span className="line-clamp-2 text-xs text-muted">{link.text}</span>}{link.on?.some(nameOf) && <span className="block text-xs"><b className="font-medium text-accent">Targets</b> {link.on.map(nameOf).filter(Boolean).join(", ")}</span>}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

const WHEN = {
  respond: ["Do you want to respond?", "You can activate"],
  trigger: ["Your effects can trigger", "Choose the one to activate first. You are asked again about the others."],
  must: ["Your effects have to activate", "Choose which one goes first"],
};

/** What to decide when it isn't on the table: effects, cards from anywhere, options, or the name of a card. */
export function Asking({ ask, title, chain, nameOf, placeName, textOf, picked, onPick, onAnswer, onPoint, onQuiet, who, cards, names, onLook }: {
  /** Whose question it is, if one person plays both sides. */
  who: string | null;
  /** Points at a card, so it can be shown on the table which one it is. */
  onPoint: (uid: number | null) => void;
  /** Doesn't activate anything, and isn't asked again this turn. */
  onQuiet: () => void;
  ask: Ask; title: string; chain: ChainLink[]; nameOf: NameOf; placeName: (key: string) => string; textOf: (id: number) => string | undefined; picked: number[]; onPick: (index: number) => void; onAnswer: (picks: number[], name?: number) => void;
} & Told) {
  const [small, setSmall] = useState(false);
  const [filter, setFilter] = useState("");
  const [full, setFull] = useState(false);
  /** The card touched last. A finger can't point at a card to read it first, so there the first tap only shows it. */
  const [held, setHeld] = useState<number | null>(null);
  const tap = (i: number) => {
    if (!window.matchMedia("(pointer: coarse)").matches) return onPick(i);
    setHeld(i);
    if (ask.max > 1) onPick(i);
  };
  const heldId = held === null ? undefined : ask.picks[held].id;
  const wanted = filter.trim().toLowerCase();
  const several = ask.max > 1;
  const mark = (i: number) => (ask.picks[i].chosen || picked.includes(i) || (held === i && !several) ? "bg-accent/25 ring-3 ring-accent" : "");
  const [heading, offer] = !ask.when ? [title, ""] : ask.when === "trigger" && ask.picks.length === 1 ? ["Your effect can trigger", "You can activate"] : WHEN[ask.when];
  const point = (i: number) => { onLook(ask.picks[i].id ?? null); onPoint(ask.picks[i].uid ?? null); };
  /** Where all the cards are, if that is one place: then it is said once. */
  const place = ask.kind === "cards" && !ask.when && ask.picks.length > 1 && ask.picks.every((p) => p.zone && p.zone === ask.picks[0].zone) ? placeName(ask.picks[0].zone!) : null;
  const isYesNo = ask.kind === "options" && ask.picks[0]?.label === "Yes";

  let body: ReactNode;
  if (ask.when) body = (
    <>
      <div className="rounded-lg border border-line p-2">
        <h3 className="mb-1 text-xs font-semibold text-muted">{!chain.length ? "What just happened" : ask.when === "respond" ? "In response to" : "The chain so far"}{chain.length > 1 && " (the last effect resolves first)"}</h3>
        {chain.length ? <Chain chain={chain} nameOf={nameOf} cards={cards} names={names} onLook={onLook} />
          : ask.about && <div className="flex items-center gap-2 text-sm">{ask.about.ids?.[0] ? <span className="w-8 shrink-0"><CardImage cardId={ask.about.ids[0]} /></span> : null}<Line entry={{ n: 0, ...ask.about }} names={names} cards={cards} onLook={onLook} /></div>}
      </div>
      <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold">{offer}</h3><button className="chip shrink-0" aria-pressed={full} onClick={() => setFull(!full)}>{full ? "Short texts" : "Full texts"}</button></div>
      <ul className="grid min-h-0 gap-1.5 overflow-y-auto p-0.5">
        {ask.picks.map((p, i) => {
          const name = p.id ? cards[p.id]?.name : "Face-down card";
          return (
            <li key={i}>
              <button className="flex w-full cursor-pointer items-start gap-3 rounded-lg border border-line p-2 text-left hover:border-accent hover:bg-accent/15" aria-label={["Activate", name, p.zone && placeName(p.zone), p.label !== "Activate" && p.label].filter(Boolean).join(", ")} onPointerEnter={() => point(i)} onPointerLeave={() => onPoint(null)} onFocus={() => point(i)} onBlur={() => onPoint(null)} onClick={() => onPick(i)}>
                <span className="w-14 shrink-0 sm:w-16">{p.id ? <CardImage cardId={p.id} /> : <Back className="w-full" />}</span>
                <span className="min-w-0 flex-1 text-sm">
                  <span className="flex flex-wrap items-center gap-x-2"><b>{name}</b>{p.zone && <span className="inline-block rounded bg-line px-1.5 text-xs first-letter:uppercase">{placeName(p.zone)}</span>}</span>
                  {p.label && p.label !== "Activate" && <span className="block font-medium text-accent">{p.label}</span>}
                  {p.id ? <span className={`mt-0.5 text-xs leading-snug whitespace-pre-line text-muted ${full ? "block" : "line-clamp-3"}`}>{textOf(p.id)}</span> : null}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 self-center text-sm font-medium text-accent"><Zap className="size-4" /><span className="max-sm:sr-only">Activate</span></span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
  else if (ask.kind === "name") body = <div className="w-[min(32rem,90vw)] overflow-y-auto p-1"><CardSearch autoFocus onPick={(hit) => onAnswer([], hit.cardId)} /></div>;
  else if (ask.kind === "options") body = (
    <div className="flex min-h-0 flex-wrap items-start gap-3 overflow-y-auto">
      {ask.picks[0]?.id ? <span className="w-24 shrink-0" onPointerEnter={() => onLook(ask.picks[0].id!)}><CardImage cardId={ask.picks[0].id} size="full" /></span> : null}
      <div className="grid min-w-48 flex-1 gap-2">
        {isYesNo && ask.source !== undefined && <p className="line-clamp-6 max-w-lg text-xs leading-snug whitespace-pre-line text-muted">{textOf(ask.source)}</p>}
        <div className={`flex min-w-0 gap-2 ${ask.picks.length > 6 || isYesNo ? "flex-wrap" : "flex-col"}`}>
          {ask.picks.map((p, i) => <button key={i} className={`${isYesNo && !i ? "btn-main" : "btn"} justify-start! text-left ${mark(i)}`} aria-pressed={several ? picked.includes(i) : undefined} onClick={() => onPick(i)}>{p.label}</button>)}
        </div>
      </div>
    </div>
  );
  else body = (
    <ul className="flex min-h-0 flex-wrap justify-center gap-2 overflow-y-auto p-1">
      {ask.picks.map((p, i) => (!wanted || (p.id && cards[p.id]?.name.toLowerCase().includes(wanted)) ? (
        <li key={i} className="w-20 sm:w-28">
          <button className={`relative block w-full cursor-pointer rounded-lg p-1 hover:bg-accent/15 ${mark(i)}`} aria-pressed={p.chosen || picked.includes(i)} aria-label={[p.id ? cards[p.id]?.name : "Face-down card", p.label, p.zone && placeName(p.zone)].filter(Boolean).join(", ")} onPointerEnter={() => point(i)} onPointerLeave={() => onPoint(null)} onFocus={() => point(i)} onBlur={() => onPoint(null)} onClick={() => tap(i)}>
            {p.id ? <CardImage cardId={p.id} /> : <Back className="w-full" />}
            {ask.ordered && picked.includes(i) && <span className="absolute top-0 left-0 grid size-7 place-items-center rounded-full bg-accent font-bold text-white">{picked.indexOf(i) + 1}</span>}
            <span className="mt-1 block text-center text-xs leading-tight">{p.label && <b className="block">{p.label}</b>}{p.zone && !place && <span className="text-muted">{placeName(p.zone)}</span>}</span>
          </button>
        </li>
      ) : null))}
    </ul>
  );

  return (
    <Floating kind="ask" label={title} className={`fx-window flex max-h-[85dvh] flex-col gap-2.5 rounded-xl border-2 border-accent bg-panel p-3 shadow-2xl ${ask.when && !small ? "w-[min(34rem,calc(100vw-1rem))]!" : "sm:max-w-3xl"}`}>
      <header className="flex flex-wrap items-center gap-2 max-sm:relative max-sm:pr-10">
        <Grip />
        <h2 className="font-semibold max-sm:max-w-[calc(100%-2.5rem)]">{who && ask.when ? `${who}: ${heading}` : heading}</h2>
        {!ask.when && ask.source !== undefined && <Source id={ask.source} cards={cards} onLook={onLook} />}
        {place && <span className="inline-block rounded bg-line px-1.5 text-xs first-letter:uppercase">{place}</span>}
        {ask.kind === "cards" && ask.picks.length > 12 && !small && <input aria-label="Find a card" placeholder="Find a card" className="filter max-w-48" value={filter} onChange={(e) => setFilter(e.target.value)} />}
        <button className="chip ml-auto max-sm:absolute max-sm:top-0 max-sm:right-0" aria-expanded={!small} title={small ? "Show the choices" : "See the table"} onClick={() => setSmall(!small)}>{small ? <Eye /> : <EyeOff />}<span className="max-sm:sr-only">{small ? "Show the choices" : "See the table"}</span></button>
      </header>
      {!small && body}
      {!small && held !== null && (
        <div className="flex shrink-0 items-end gap-3 border-t border-line pt-2 text-xs">
          <p className="max-h-28 min-w-0 flex-1 overflow-y-auto whitespace-pre-line text-muted"><b className="block text-sm text-ink">{heldId ? cards[heldId]?.name : "Face-down card"}</b>{heldId && textOf(heldId)}</p>
          {!several && <button className="btn-main shrink-0" onClick={() => onPick(held)}><Check />{ask.picks[held].chosen ? "Take back" : "Choose"}</button>}
        </div>
      )}
      {(several || ask.none) && <footer className="flex flex-wrap justify-end gap-2">{ask.when === "respond" && <button className="btn min-h-9! text-muted" title="You are asked again next turn. Effects of yours that trigger are always asked about." onClick={onQuiet}><BellOff />Not again this turn</button>}<Buttons ask={ask} picked={picked} onAnswer={onAnswer} /></footer>}
    </Floating>
  );
}
