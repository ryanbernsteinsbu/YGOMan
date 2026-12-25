"use client";

import { Ban, Swords, Zap } from "lucide-react";
import type { CSSProperties, DragEvent, MouseEvent, ReactNode } from "react";
import { CardImage } from "@/components/card-image";
import type { Cards } from "@/core/deck-rules";
import type { SeenCard } from "@/core/duel-rules";
import type { DuelBoard } from "@/games/types";

/** Cards on the table are small, so the small pictures do. Many large ones at once would hold up clicks. */
export const SMALL = "(max-width: 64rem) 4rem, 7rem";

/** Themes restyle `card-back`, and `slot` for a zone. */
export const BACK = "card-back block aspect-[59/86] rounded-[4%] border border-black/50 bg-[#6b3f1d] bg-[radial-gradient(ellipse_at_center,#1c1410_0_22%,#a5652c_24%_30%,#6b3f1d_60%,#3c2210)]";
export const Back = ({ className = "" }: { className?: string }) => <span className={`${BACK} ${className}`} />;

export interface TileProps {
  card: SeenCard;
  cards: Cards;
  draggable: boolean;
  onOpen: (e: MouseEvent<HTMLElement>) => void;
  onLook: () => void;
  onDragStart: (e: DragEvent<HTMLElement>) => void;
  /** Changes each time it is targeted. */
  target?: number;
  /** Something can be done with it right now, or it is already chosen for that. */
  mark?: Mark;
}
export type Mark = "can" | "chosen";
const MARKS = { can: "rounded-md ring-3 ring-accent shadow-[0_0_0.8rem_0.15rem_var(--color-accent)]", chosen: "rounded-md ring-4 ring-[#ffd34d] shadow-[0_0_0.8rem_0.2rem_#ffd34d]" };
const marked = (mark?: Mark) => (mark === "chosen" ? ", chosen" : mark ? ", can be chosen" : "");

const nameOf = (card: SeenCard, cards: Cards) => (card.id === null ? "Face-down card" : `${cards[card.id]?.name ?? "Card"}${card.up ? "" : ", face-down"}`);

/** The card's stats in play, with what was changed in colour. */
function Stats({ card, cards, board }: { card: SeenCard; cards: Cards; board: DuelBoard }) {
  const values = board.stats.map((s, i) => ({ id: s.id, now: card.stats?.[i] ?? (card.id === null ? null : cards[card.id]?.values[s.id]) ?? null, changed: card.stats?.[i] != null }));
  const known = values.filter((v) => v.now !== null);
  if (!known.length) return null;
  return (
    <span className="pointer-events-none absolute inset-x-0 bottom-0 z-10 mx-auto w-fit rounded bg-black/80 px-1 text-[length:clamp(0.5rem,calc(var(--h)*0.1),0.95rem)] max-sm:px-0.5 leading-tight font-bold whitespace-nowrap text-white tabular-nums">
      {known.map((v, i) => <span key={v.id}>{i > 0 && "/"}<span className={v.changed ? "text-[#ffd34d]" : ""}>{v.now === -1 ? "?" : v.now}</span></span>)}
    </span>
  );
}

const RED = "#c22a20", BLUE = "#1d6fd1";
/** A large sign for something that just happened. A theme can have its own picture for `data-sign`. */
const Sign = ({ sign, color, className = "", children }: { sign: string; color: string; className?: string; children: ReactNode }) => (
  <span data-sign={sign} className={`grid size-[calc(var(--cw)*0.8)] place-items-center rounded-full text-white shadow-lg bg-(--tone) [&>svg]:size-3/5 ${className}`} style={{ "--tone": color } as CSSProperties}>{children}</span>
);
/** Goes around a card that is targeted, so the card itself stays in sight. `n` changes each time it is targeted. */
const Target = ({ n }: { n: number }) => (
  <svg key={n} aria-hidden data-fx="target" data-sign="target" viewBox="-6 -6 71 98" preserveAspectRatio="none" fill="none" className="fx-target pointer-events-none absolute -inset-[7%] z-40 h-[114%] w-[114%] drop-shadow-[0_0_0.5rem_#ff3b2f]">
    <rect width="59" height="86" rx="3" stroke={RED} strokeWidth="3" />
    <path d="M0 22V0H20M39 0H59V22M59 64V86H39M20 86H0V64" stroke="#fff" strokeWidth="9" />
    <path d="M0 22V0H20M39 0H59V22M59 64V86H39M20 86H0V64" stroke={RED} strokeWidth="6" />
  </svg>
);

/** A card in a hand, a pile or a list. Its owner sees its face even if it is face-down. */
export function HandCard({ card, cards, draggable, onOpen, onLook, onDragStart, target, mark, className = "" }: TileProps & { className?: string }) {
  return (
    <button
      type="button" data-uid={card.uid} draggable={draggable} aria-label={nameOf(card, cards) + marked(mark)} className={`relative block cursor-pointer ${className} ${mark ? MARKS[mark] : ""}`}
      onClick={onOpen} onPointerEnter={onLook} onFocus={onLook} onDragStart={onDragStart}
    >
      {card.id === null ? <Back className="w-full" /> : <CardImage cardId={card.id} sizes={SMALL} />}
      {target && <Target n={target} />}
    </button>
  );
}

/** A card in a zone, with its materials showing behind it. */
export function FieldCard({ card, materials, cards, board, draggable, onOpen, onLook, onDragStart, target, mark, mine, stats }: TileProps & { materials: SeenCard[]; board: DuelBoard; mine: boolean; stats: boolean }) {
  const face = (c: SeenCard, down = false) => (c.id === null || down ? <Back className="w-full" /> : <CardImage cardId={c.id} sizes={SMALL} />);
  return (
    <button
      type="button" data-uid={card.uid} draggable={draggable} className="relative isolate grid size-full cursor-pointer place-items-center rounded-lg"
      aria-label={`${nameOf(card, cards)}${card.turned ? `, ${board.positions[1]}` : ""}${card.off ? ", negated" : ""}${materials.length ? `, ${materials.length} materials` : ""}${mine ? "" : ", your opponent's"}${marked(mark)}`}
      onClick={onOpen} onPointerEnter={onLook} onFocus={onLook} onDragStart={onDragStart}
    >
      {materials.slice(0, 4).map((m, i) => (
        <span key={m.uid} className="absolute w-(--cw)" style={{ transform: `translate(${(i + 1) * 7}%, ${(i + 1) * -2}%)`, zIndex: -i - 1 }}>{face(m)}</span>
      ))}
      <span className={`relative block w-(--cw) shadow-md transition-transform ${card.turned ? "rotate-90 max-lg:scale-75" : ""} ${mark ? MARKS[mark] : ""}`}>
        <span className={card.off ? "block brightness-60 grayscale" : "block"}>{face(card, !card.up)}</span>
        {/* Only its controller is sent the face of a set card, so they can tell theirs apart. Turned cards are shrunk to fit on small screens, but this picture isn't. */}
        {!card.up && card.id !== null && <CardImage cardId={card.id} className={`absolute! top-1/2 left-1/2 w-[calc(var(--cw)*0.7)] -translate-1/2 lg:w-[calc(var(--cw)*0.9)] opacity-50 ${card.turned ? "max-lg:scale-[1.333]" : ""}`} />}
        {target && <Target n={target} />}
      </span>
      {card.up && (stats || card.stats) && <Stats card={card} cards={cards} board={board} />}
      {card.counters > 0 && <span className="absolute top-0 left-0 z-10 grid size-6 place-items-center rounded-full bg-[#ffd34d] text-xs font-bold text-black shadow" title="Counters">{card.counters}</span>}
      {materials.length > 0 && <span className="absolute top-0 right-0 z-10 rounded bg-black/80 px-1 text-xs font-bold text-white" title="Materials">×{materials.length}</span>}
    </button>
  );
}

/** Where a place is on the grid for someone sitting at the bottom. */
export function placeOf(board: DuelBoard, at: { col: number; row: number }, mirrored: boolean) {
  return mirrored ? { col: board.columns - 1 - at.col, row: board.rows - 1 - at.row } : { col: at.col, row: at.row };
}

/** The cards under the top one of a pile, as edges. */
export function stack(count: number): CSSProperties {
  const layers = Math.min(7, Math.ceil((count - 1) / 6));
  const step = (n: number) => `calc(var(--h) * ${(n * 0.016).toFixed(3)})`;
  return {
    translate: `${step(-layers / 2)} ${step(-layers / 2)}`, borderRadius: "4%",
    boxShadow: Array.from({ length: layers }, (_, i) => `${step(i + 1)} ${step(i + 1)} 0 ${i % 2 ? "var(--pile, #a5652c)" : "#2b180c"}`).join() || undefined,
  };
}

interface Place { col: number; row: number }
const cell = (at: Place) => ({ gridColumn: at.col + 1, gridRow: at.row + 1 });

/** A declared or negated effect over the place where the card is, or a target that can't be framed where it lies, such as one in a pile. */
export const Declared = ({ n, kind, card, style, className = "" }: { n: number; kind: "effect" | "target" | "negated"; card?: number; style?: CSSProperties; className?: string }) => (
  <div aria-hidden data-fx={kind === "target" ? undefined : kind} style={style} className={`pointer-events-none z-40 grid place-items-center *:col-start-1 *:row-start-1 ${className}`}>
    {kind === "effect" && <span className="fx-ring aspect-square w-(--cw) rounded-full border-4 border-[#3b9cff] bg-[#3b9cff]/25" />}
    {card !== undefined && <span className={`${kind === "effect" ? "fx-declare shadow-[0_0_2rem_0.4rem_#3b9cff]" : kind === "negated" ? "fx-declare grayscale" : "fx-target"} relative w-(--cw) rounded-[4%]`}><CardImage cardId={card} sizes={SMALL} />{kind === "target" && <Target n={n} />}</span>}
    {kind === "effect" && <Sign sign="rune" color={BLUE} className="fx-declare"><Zap /></Sign>}
    {kind === "negated" && <Sign sign="broken" color="#4a4a4f" className="fx-declare"><Ban /></Sign>}
  </div>
);

/** A pile being shuffled. */
export const Riffle = ({ at }: { at: Place }) => (
  <div aria-hidden data-fx="shuffle" style={cell(at)} className="pointer-events-none z-20 grid place-items-center *:col-start-1 *:row-start-1">
    {[1, -1, 0.6, -0.6].map((way, i) => <span key={way} className="fx-riffle w-(--cw)" style={{ "--way": way, animationDelay: `${i * 60}ms` } as CSSProperties}><Back /></span>)}
  </div>
);

/** An attack, from one place to another: a flat arrow, or in the fantasy theme a spear in three dimensions. Attacks on a player go beyond the edge of the board. */
export function Strike({ n, board, from, to }: { n: number; board: DuelBoard; from: Place; to: Place }) {
  return (
    <>
      <div aria-hidden data-attack="plain" className="contents">
        <svg aria-hidden data-fx="attack" className="fx-fade pointer-events-none absolute inset-0 z-20 size-full" viewBox={`0 0 ${board.columns * 100} ${board.rows * 100}`} preserveAspectRatio="none">
          <defs><marker id={`head-${n}`} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="3" markerHeight="3" orient="auto"><path d="M0 0L10 5L0 10z" fill="#e0382c" /></marker></defs>
          <line x1={from.col * 100 + 50} y1={from.row * 100 + 50} x2={to.col * 100 + 50} y2={to.row * 100 + 50} stroke="#e0382c" strokeWidth="9" strokeLinecap="round" opacity="0.85" markerEnd={`url(#head-${n})`} />
        </svg>
        <span aria-hidden style={{ ...cell(from), "--dx": `calc(var(--w) * ${to.col - from.col})`, "--dy": `calc(var(--h) * ${to.row - from.row})` } as CSSProperties} className="fx-strike pointer-events-none z-30 grid place-items-center"><Sign sign="swords" color={RED}><Swords /></Sign></span>
      </div>
      <div aria-hidden data-attack="spear" className="hidden">
        <span style={cell(from)} className="pointer-events-none z-20 grid place-items-center"><Sign sign="swords" color={RED} className="fx-declare"><Swords /></Sign></span>
        <div className="fx-attack" style={{ "--x": from.col + 0.5, "--y": from.row + 0.5, "--dx": to.col - from.col, "--dy": to.row - from.row } as CSSProperties}>
          <span className="fx-path"><i className="fx-trail" /><i className="fx-hit" /><i className="fx-spear" /></span>
        </div>
      </div>
    </>
  );
}
