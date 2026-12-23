"use client";

import type { PointerEvent } from "react";
import { CardImage } from "@/components/card-image";
import type { DeckCard } from "@/core/deck-rules";

/** The banlist or point label a format puts on a card. */
export function RuleLabel({ card, format, className = "" }: { card: DeckCard; format: string; className?: string }) {
  const rule = card.formats[format];
  const base = `inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-bold tabular-nums ${className}`;
  if (!rule) return <span className={`${base} bg-danger text-bg`} title="Not allowed in this format">✕<span className="sr-only">Not allowed</span></span>;
  if (rule.points) return <span className={`${base} bg-[#1d4f91] text-white`} title={`${rule.points} points each`}>{rule.points}<span className="sr-only"> points</span></span>;
  if (rule.limit >= 3) return null;
  const name = ["Forbidden", "Limited to 1", "Semi-limited to 2"][rule.limit];
  return <span className={`${base} border-2 border-[#d3372b] bg-[#1c1a1f] text-[#ffd34d]`} title={name}>{rule.limit}<span className="sr-only"> {name}</span></span>;
}

export interface Hover { card: DeckCard; at: DOMRect }

/** Mouse only: touch has no hover, so it opens the details instead. */
export const hoverProps = (card: DeckCard, onHover: (hover: Hover | null) => void) => ({
  onPointerEnter: (e: PointerEvent<HTMLElement>) => { if (e.pointerType === "mouse") onHover({ card, at: e.currentTarget.getBoundingClientRect() }); },
  onPointerLeave: () => onHover(null),
});

/** The small window beside a card the mouse is on. */
export function HoverWindow({ hover, format, flags }: { hover: Hover; format: string; flags: string[] }) {
  const { card, at } = hover;
  const width = 320;
  const left = at.right + width + 16 < window.innerWidth ? at.right + 8 : Math.max(8, at.left - width - 8);
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed z-40 max-h-[70dvh] overflow-hidden rounded-xl border border-line bg-panel p-3 text-sm shadow-xl"
      style={{ left, width, top: Math.max(8, Math.min(at.top, window.innerHeight * 0.45)) }}
    >
      <CardFacts card={card} format={format} />
      {flags.length > 0 && <p className="mt-2 border-t border-line pt-2 text-muted">{flags.join(" · ")}</p>}
    </div>
  );
}

export function CardFacts({ card, format }: { card: DeckCard; format: string }) {
  const note = card.formats[format]?.note;
  return (
    <>
      <p className="flex items-start justify-between gap-2 font-semibold"><span>{card.name}</span><RuleLabel card={card} format={format} /></p>
      <p className="text-muted">{card.typeLine}</p>
      <dl className="my-1.5 flex flex-wrap gap-x-3">
        {card.stats.map((s) => <div key={s.label} className="flex gap-1"><dt className="text-muted">{s.label}</dt><dd className="font-medium">{s.value}</dd></div>)}
        <div className="flex gap-1"><dt className="text-muted">Price</dt><dd className="font-medium">{card.price === null ? "unknown" : `from $${card.price.toFixed(2)}`}</dd></div>
      </dl>
      <p className="whitespace-pre-line leading-snug">{card.text}</p>
      {note && <p className="mt-2 text-accent">{note}</p>}
    </>
  );
}

export function TileFace({ card, format }: { card: DeckCard; format: string }) {
  return (
    <>
      <CardImage cardId={card.id} />
      <RuleLabel card={card} format={format} className="absolute top-0.5 left-0.5" />
    </>
  );
}
