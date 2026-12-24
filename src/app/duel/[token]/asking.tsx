"use client";

import { Ban, BellOff, Check, Eye, EyeOff, Hand, Layers, LayoutGrid, type LucideIcon, Skull, WalletCards, X } from "lucide-react";
import { type PointerEvent, type ReactNode, type SyntheticEvent, useEffect, useRef, useState } from "react";
import { HoverWindow } from "@/app/(app)/decks/[id]/card-tile";
import { useHover } from "@/app/(app)/decks/[id]/use-hover";
import { CardImage } from "@/components/card-image";
import { CardSearch } from "@/components/card-search";
import type { Cards } from "@/core/deck-rules";
import { addsUp, type Ask, type ChainLink, firstAlike, type Pile, readKey, type Seat, totalsOf } from "@/core/duel-rules";
import { Floating, Grip } from "./floating";
import { Back } from "./tiles";

/** Prompts let the table show through. */
const SHEER = "bg-panel/60";
/** For words in it, which cards behind them would make hard to read. */
const SOLID = "rounded bg-panel/85 px-1";
/** Where a card is. */
export const PLACE_ICONS: Record<Pile | "field", LucideIcon> = { hand: Hand, deck: WalletCards, extra: Layers, grave: Skull, banished: Ban, field: LayoutGrid };
/** The card a question is about. An option can name another one than the effect it comes from. */
export const aboutOf = (ask: Ask) => (ask.kind === "options" ? ask.picks[0]?.id : undefined) ?? ask.source;

const count = (ask: Ask, picked: number) => (ask.max > 1 ? ` ${picked} of ${ask.min === ask.max ? ask.min : `${ask.min} to ${ask.max}`}` : "");

/** What every question about cards needs to say. */
interface Told { cards: Cards; names: [string, string]; onLook: (id: number | null) => void }
/** What reading a card in a prompt needs. */
export interface Reading { cards: Cards; format: string | null; era: string | null; onLook: (id: number | null) => void }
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
    {(ask.max > 1 || ask.when) && <button className="btn-main min-h-9!" disabled={picked.length < ask.min || (ask.total && !addsUp(ask.total, picked))} onClick={() => onAnswer(picked)}><Check />Confirm{ask.total ? "" : count(ask, picked.length)}</button>}
    {ask.none && <button className="btn min-h-9!" onClick={() => onAnswer([])} ref={no} aria-keyshortcuts="Escape"><X />{ask.none}<kbd aria-hidden className="ml-1 rounded border border-line px-1 text-[0.65rem] text-muted pointer-coarse:hidden">Esc</kbd></button>}
  </>;
}

const [ROOM, BUTTONS] = [150, 52];
/**
 * Lets cards in a prompt be read. Large screens show them beside the table. Elsewhere a window opens when the mouse is on one
 * or a finger taps it. It never covers the buttons: it lies next to the whole prompt, or if that is too tall, on it above them.
 */
function useReading({ cards, format, era, onLook }: Reading) {
  const { hover, control } = useHover();
  const open = hover !== null;
  useEffect(() => {
    if (!open) return;
    const press = (e: Event) => { if (!(e.target as Element).closest("[data-hover]")) control.close(); };
    document.addEventListener("pointerdown", press, true);
    return () => document.removeEventListener("pointerdown", press, true);
  }, [open, control]);
  const read = (id: number | undefined, el: Element) => {
    onLook(id ?? null);
    if (!id || !cards[id] || window.innerWidth >= 1024) return;
    const prompt = el.closest("section")!.getBoundingClientRect();
    control.show({ card: cards[id], beside: false, at: Math.max(prompt.top, window.innerHeight - prompt.bottom) >= ROOM ? prompt : new DOMRect(prompt.left, prompt.bottom - BUTTONS, prompt.width, BUTTONS) });
  };
  return {
    on: (id: number | undefined) => ({
      onPointerEnter: (e: PointerEvent) => { if (e.pointerType === "mouse") read(id, e.currentTarget); },
      onPointerLeave: (e: PointerEvent) => { if (e.pointerType === "mouse") control.leave(); },
      onFocus: () => onLook(id ?? null),
      onClick: (e: SyntheticEvent) => read(id, e.currentTarget),
    }),
    window: hover && <HoverWindow key={hover.card.id} hover={hover} control={control} format={format} era={era} flags={[]} said />,
  };
}

/** The card a question is for. */
const Source = ({ id, cards, on, className }: { id: number; className: string; cards: Cards } & Pick<ReturnType<typeof useReading>, "on">) => (
  <button type="button" aria-label={cards[id]?.name} className={`shrink-0 cursor-pointer ${className}`} {...on(id)}><CardImage cardId={id} /></button>
);

/** What to decide when it is chosen on the table itself, with the buttons that end it. */
export function AskBar({ ask, title, picked, low, onAnswer, ...reading }: { ask: Ask; title: string; picked: number[]; low: boolean; onAnswer: (picks: number[]) => void } & Reading) {
  const { on, window: facts } = useReading(reading);
  // On large screens it lies over the hand where nothing has to be chosen, so the board doesn't move.
  return <>
    <Floating
      kind={low ? "bar-low" : "bar"} label={title} role="status" place={`lg:absolute ${low ? "lg:bottom-2" : "lg:top-1"} lg:right-0 lg:left-(--strip) lg:mx-auto lg:w-fit`}
      className={`relative z-30 flex min-h-10 flex-wrap items-center justify-center gap-2 rounded-lg border border-accent px-3 py-1 text-sm lg:shadow-2xl ${SHEER}`}
    >
      <Grip />
      {ask.source !== undefined && <Source id={ask.source} cards={reading.cards} on={on} className="w-10 lg:hidden" />}
      <b className={SOLID}>{title}</b>
      <Buttons ask={ask} picked={picked} onAnswer={onAnswer} />
    </Floating>
    {facts}
  </>;
}

/** The effects that wait to resolve, in the order they were activated. */
export function Chain({ chain, nameOf, cards, names, onLook }: { chain: ChainLink[]; nameOf: NameOf } & Told) {
  return (
    <ol aria-label="Chain" className="grid gap-1">
      {chain.map((link, i) => (
        <li key={i}>
          <button type="button" className={`flex w-full cursor-pointer items-center gap-2 rounded-lg p-1 text-left text-sm hover:bg-accent/15 ${link.off ? "opacity-60 grayscale" : ""} ${i === chain.length - 1 ? "bg-accent/15" : ""}`} onPointerEnter={() => onLook(link.id)} onFocus={() => onLook(link.id)} onClick={() => onLook(link.id)}>
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-(--on-accent)">{i + 1}</span>
            <span className="w-8 shrink-0"><CardImage cardId={link.id} /></span>
            <span className="min-w-0"><b>{cards[link.id]?.name ?? "A card"}</b><span className="text-muted"> · {names[link.by]}{link.off && " · Negated"}</span>{link.text && <span className="line-clamp-2 text-xs text-muted">{link.text}</span>}{link.on?.some(nameOf) && <span className="block text-xs"><b className="font-medium text-accent">Targets</b> {link.on.map(nameOf).filter(Boolean).join(", ")}</span>}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** What to decide when it isn't on the table: effects, cards from anywhere, options, or the name of a card. */
export function Asking({ ask, late, me, title, placeName, noteOf, reads, picked, onPick, onAnswer, onPoint, onQuiet, ...reading }: {
  /** Points at a pick, so its card and effect can be shown. */
  onPoint: (index: number | null) => void;
  /** Doesn't activate anything, and isn't asked again this turn. */
  onQuiet: () => void;
  /** What an effect is called, if the text of its card can't show which one it is. */
  noteOf: (index: number) => string | undefined;
  /** The text to read for this question. Large screens have it beside the table. */
  reads: string | undefined;
  /** Whose side of the table is shown. The place of the other player's cards has another colour. */
  me: Seat;
  ask: Ask; title: string; /** Waits until the title of a chain was seen. */ late: boolean; placeName: (key: string) => string; picked: number[]; onPick: (index: number) => void; onAnswer: (picks: number[], name?: number) => void;
} & Reading) {
  const { cards } = reading;
  const { on, window: facts } = useReading(reading);
  const [small, setSmall] = useState(false);
  const [filter, setFilter] = useState("");
  /** The card touched last. A finger can't point at a card to read it first, so there a tap shows it and a button chooses it. */
  const [held, setHeld] = useState<number | null>(null);
  const several = ask.max > 1;
  const tap = (i: number) => {
    if (ask.when || several || !window.matchMedia("(pointer: coarse)").matches) return onPick(i);
    setHeld(i);
  };
  const wanted = filter.trim().toLowerCase();
  const alike = firstAlike(ask);
  const shown = alike.filter((first, i) => first === i);
  const has = (i: number) => ask.picks[i].chosen || picked.some((p) => alike[p] === i);
  const mark = (i: number) => (has(i) || held === i ? "bg-accent/25 ring-3 ring-accent" : "");
  /** Where all the cards are, if that is one place: then it is said once. */
  const place = ask.kind === "cards" && !ask.when && ask.picks.length > 1 && ask.picks.every((p) => p.zone && p.zone === ask.picks[0].zone) ? placeName(ask.picks[0].zone!) : null;
  const about = aboutOf(ask);

  let body: ReactNode;
  if (ask.kind === "name") body = <div className="w-[min(28rem,90vw)] overflow-y-auto p-1"><CardSearch autoFocus onPick={(hit) => onAnswer([], hit.cardId)} /></div>;
  else if (ask.kind === "options") body = (
    <div className="grid min-h-0 justify-items-center gap-1.5 overflow-y-auto p-1">
      {about !== undefined && <Source id={about} cards={cards} on={on} className="w-24" />}
      <div className="flex flex-wrap justify-center gap-1.5">{ask.picks.map((p, i) => <button key={i} className={`${p.label === "Yes" ? "btn-main" : "btn"} min-h-9! text-left ${mark(i)}`} aria-pressed={several ? picked.includes(i) : undefined} onClick={() => onPick(i)}>{p.label}</button>)}</div>
    </div>
  );
  else body = (
    <ul className="flex min-h-0 flex-wrap content-center-safe justify-center gap-1 overflow-y-auto p-2">
      {shown.map((i) => {
        const p = ask.picks[i];
        const at = p.zone && !place ? readKey(p.zone) : null;
        const Place = at && PLACE_ICONS[at.pile ?? "field"];
        const name = p.id ? cards[p.id]?.name : "Face-down card";
        const note = ask.when ? noteOf(i) : p.label;
        const hovers = on(p.id);
        return !wanted || name?.toLowerCase().includes(wanted) ? (
          <li key={i} className={ask.when ? "w-24" : "w-20"}>
            <button className={`relative block w-full cursor-pointer rounded-lg p-1 hover:bg-accent/15 ${mark(i)}`} aria-pressed={has(i)} aria-label={[name, p.label, p.zone && placeName(p.zone)].filter(Boolean).join(", ")} onPointerEnter={(e) => { hovers.onPointerEnter(e); onPoint(i); }} onPointerLeave={(e) => { hovers.onPointerLeave(e); onPoint(null); }} onFocus={() => { hovers.onFocus(); onPoint(i); }} onBlur={() => onPoint(null)} onClick={(e) => { hovers.onClick(e); tap(i); }}>
              <span className="relative block">
                {p.id ? <CardImage cardId={p.id} /> : <Back className="w-full" />}
                {Place && <span title={placeName(p.zone!)} data-place={at.seat === null || at.seat === me ? "mine" : "theirs"} className={`absolute right-0.5 bottom-0.5 grid size-7 place-items-center rounded-md border border-line bg-panel/90 ${at.seat === null || at.seat === me ? "" : "text-danger"}`}><span data-sign={at.pile ?? "field"} className="size-4.5"><Place aria-hidden className="size-full" /></span></span>}
              </span>
              {ask.ordered && picked.includes(i) && <span className="absolute top-0 left-0 grid size-6 place-items-center rounded-full bg-accent text-sm font-bold text-white">{picked.indexOf(i) + 1}</span>}
              <span className={`mt-0.5 block text-center text-[0.65rem] leading-tight empty:hidden ${SOLID}`}>{note && <b className="line-clamp-3">{note}</b>}</span>
            </button>
          </li>
        ) : null;
      })}
    </ul>
  );

  return <>
    <Floating kind="ask" label={title} className={`fx-window ${late ? "[animation-delay:1.1s]" : ""} flex max-h-[65dvh] flex-col gap-1.5 rounded-xl border-2 border-accent p-2 shadow-2xl sm:max-w-xl ${SHEER}`}>
      <header className="flex items-center gap-2 text-sm max-sm:flex-wrap">
        <Grip />
        <h2 className={`min-w-0 font-semibold max-sm:max-w-[calc(100%-9rem)] ${SOLID}`}>{title}</h2>
        {about !== undefined && ask.kind !== "options" && <Source id={about} cards={cards} on={on} className="w-10 max-sm:order-last lg:hidden" />}
        {place && <span className="shrink-0 rounded bg-line px-1.5 text-xs first-letter:uppercase max-sm:order-last">{place}</span>}
        {ask.kind === "cards" && shown.length > 12 && !small && <input aria-label="Find a card" placeholder="Find a card" className="filter w-32 min-w-0 max-sm:order-last" value={filter} onChange={(e) => setFilter(e.target.value)} />}
        <button className="chip ml-auto shrink-0" aria-expanded={!small} title={small ? "Show the choices" : "Hide the choices to see the table"} onClick={() => setSmall(!small)}>{small ? <Eye /> : <EyeOff />}{small ? "Show" : "Hide"}</button>
      </header>
      <div className={`flex min-h-0 gap-2 ${ask.when ? "" : "flex-col"}`}>
        {!small && body}
        {(several || ask.when || ask.none || held !== null) && <footer className={`flex shrink-0 justify-center gap-1.5 ${ask.when && !small ? "ml-auto flex-col self-center" : "flex-wrap"}`}>{held !== null && <button className="btn-main min-h-9!" onClick={() => onPick(held)}><Check />{ask.picks[held].chosen ? "Take back" : "Choose"}</button>}<Buttons ask={ask} picked={picked} onAnswer={onAnswer} />{ask.when === "respond" && <button className="btn min-h-9!" title="Don't ask me to respond again this turn. Effects of yours that trigger are always asked about." onClick={onQuiet}><BellOff />Not this turn</button>}</footer>}
      </div>
      {!small && reads && <p className={`max-h-28 max-w-md overflow-y-auto text-xs whitespace-pre-line lg:hidden ${SOLID}`}>{reads}</p>}
    </Floating>
    {facts}
  </>;
}
