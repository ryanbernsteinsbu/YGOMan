"use client";

import { Crosshair, Sword, Zap } from "lucide-react";
import type { DragEvent, MouseEvent } from "react";
import { CardImage } from "@/components/card-image";
import type { Cards } from "@/core/deck-rules";
import type { SeenCard } from "@/core/duel-rules";
import type { DuelBoard } from "@/games/types";

/** Cards on the table are small, so the small pictures do. Many large ones at once would hold up clicks. */
export const SMALL = "(max-width: 64rem) 4rem, 7rem";

export const Back = ({ className = "" }: { className?: string }) => (
  <span className={`block aspect-[59/86] rounded-[4%] border border-black/50 bg-[#6b3f1d] bg-[radial-gradient(ellipse_at_center,#1c1410_0_22%,#a5652c_24%_30%,#6b3f1d_60%,#3c2210)] ${className}`} />
);

export interface TileProps {
  card: SeenCard;
  cards: Cards;
  mark?: "target" | "effect";
  /** Part of the attack being shown. */
  fights?: boolean;
  draggable: boolean;
  onOpen: (e: MouseEvent<HTMLElement>) => void;
  onLook: () => void;
  onDragStart: (e: DragEvent<HTMLElement>) => void;
}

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

const Marks = ({ mark, fights }: { mark?: TileProps["mark"]; fights?: boolean }) => (!mark && !fights ? null : (
  <span className={`pointer-events-none absolute inset-0 z-10 m-auto grid size-8 place-items-center rounded-full text-white shadow-lg [&>svg]:size-5 ${mark === "effect" ? "bg-[#1d6fd1]" : "bg-[#c22a20]"}`}>
    {mark === "effect" ? <Zap /> : mark === "target" ? <Crosshair /> : <Sword />}
  </span>
));

/** A card in a hand, a pile or a list. Its owner sees its face even if it is face-down. */
export function HandCard({ card, cards, mark, draggable, onOpen, onLook, onDragStart, className = "" }: TileProps & { className?: string }) {
  return (
    <button
      type="button" data-uid={card.uid} draggable={draggable} aria-label={nameOf(card, cards)} className={`relative block cursor-pointer ${className}`}
      onClick={onOpen} onPointerEnter={onLook} onFocus={onLook} onDragStart={onDragStart}
    >
      {card.id === null ? <Back className="w-full" /> : <CardImage cardId={card.id} sizes={SMALL} />}
      <Marks mark={mark} />
    </button>
  );
}

/** A card in a zone, with its materials showing behind it. */
export function FieldCard({ card, materials, cards, board, mark, fights, draggable, onOpen, onLook, onDragStart, mine, stats }: TileProps & { materials: SeenCard[]; board: DuelBoard; mine: boolean; stats: boolean }) {
  const face = (c: SeenCard, down = false) => (c.id === null || down ? <Back className="w-full" /> : <CardImage cardId={c.id} sizes={SMALL} />);
  return (
    <button
      type="button" data-uid={card.uid} draggable={draggable} className="relative isolate grid size-full cursor-pointer place-items-center rounded-lg"
      aria-label={`${nameOf(card, cards)}${card.turned ? `, ${board.positions[1]}` : ""}${materials.length ? `, ${materials.length} materials` : ""}${mine ? "" : ", your opponent's"}`}
      onClick={onOpen} onPointerEnter={onLook} onFocus={onLook} onDragStart={onDragStart}
    >
      {materials.slice(0, 4).map((m, i) => (
        <span key={m.uid} className="absolute w-(--cw)" style={{ transform: `translate(${(i + 1) * 7}%, ${(i + 1) * -2}%)`, zIndex: -i - 1 }}>{face(m)}</span>
      ))}
      <span className={`block w-(--cw) shadow-md transition-transform ${card.turned ? "rotate-90 max-lg:scale-75" : ""}`}>
        {face(card, !card.up)}
        {/* Only its controller is sent the face of a set card, so they can tell theirs apart. */}
        {!card.up && card.id !== null && <CardImage cardId={card.id} className="absolute! inset-0 m-auto w-3/5 opacity-85" />}
      </span>
      {card.up && (stats || card.stats) && <Stats card={card} cards={cards} board={board} />}
      {card.counters > 0 && <span className="absolute top-0 left-0 z-10 grid size-6 place-items-center rounded-full bg-[#ffd34d] text-xs font-bold text-black shadow" title="Counters">{card.counters}</span>}
      {materials.length > 0 && <span className="absolute top-0 right-0 z-10 rounded bg-black/80 px-1 text-xs font-bold text-white" title="Materials">×{materials.length}</span>}
      <Marks mark={mark} fights={fights} />
    </button>
  );
}

/** Where a place is on the grid for someone sitting at the bottom. */
export function placeOf(board: DuelBoard, at: { col: number; row: number }, mirrored: boolean) {
  return mirrored ? { col: board.columns - 1 - at.col, row: board.rows - 1 - at.row } : { col: at.col, row: at.row };
}

/** An arrow from the attacker to its target, or to the other player. */
export function AttackArrow({ board, from, to }: { board: DuelBoard; from: { col: number; row: number }; to: { col: number; row: number } }) {
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 z-20 size-full" viewBox={`0 0 ${board.columns * 100} ${board.rows * 100}`} preserveAspectRatio="none">
      <defs><marker id="head" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="3" markerHeight="3" orient="auto"><path d="M0 0L10 5L0 10z" fill="#e0382c" /></marker></defs>
      <line x1={from.col * 100 + 50} y1={from.row * 100 + 50} x2={to.col * 100 + 50} y2={to.row * 100 + 50} stroke="#e0382c" strokeWidth="9" strokeLinecap="round" opacity="0.85" markerEnd="url(#head)" />
    </svg>
  );
}
