"use client";

import { CardImage } from "@/components/card-image";
import type { DeckCard } from "@/core/deck-rules";
import type { Hover, HoverControl } from "./use-hover";

/** The banlist or point label a format puts on a card. Cubes have no such rules, so there `format` is null. */
export function RuleLabel({ card, format, className = "" }: { card: DeckCard; format: string | null; className?: string }) {
  if (format === null) return null;
  const rule = card.formats[format];
  const base = `inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-bold tabular-nums ${className}`;
  if (!rule) return <span className={`${base} bg-danger text-bg`} title="Not allowed in this format">✕<span className="sr-only">Not allowed</span></span>;
  if (rule.points) return <span className={`${base} bg-[#1d4f91] text-white`} title={`${rule.points} points each`}>{rule.points}<span className="sr-only"> points</span></span>;
  if (rule.limit >= 3) return null;
  const name = ["Forbidden", "Limited to 1", "Semi-limited to 2"][rule.limit];
  return <span className={`${base} border-2 border-[#d3372b] bg-[#1c1a1f] text-[#ffd34d]`} title={name}>{rule.limit}<span className="sr-only"> {name}</span></span>;
}

/**
 * The small window by the card the mouse is on. The mouse can move into it to scroll. Beside a list it opens to
 * the left, and in the deck it opens above or below, so moving along either never runs into it. `said` is for where
 * nothing else tells a screen reader about the card.
 */
export function HoverWindow({ hover, control, format, era, flags, said = false }: { hover: Hover; control: HoverControl; format: string | null; era?: string | null; flags: string[]; said?: boolean }) {
  const { card, at } = hover;
  const [gap, edge] = [4, 8];
  const { innerWidth, innerHeight } = window;
  const width = Math.min(340, innerWidth - 2 * edge);
  const roomLeft = at.left - width - gap >= edge;
  const beside = hover.beside && (roomLeft || at.width > 1.6 * width); // over the far end of a long row, away from its name
  const down = at.top + at.bottom < innerHeight; // towards the side with more room
  const start = beside ? (down ? at.top : innerHeight - at.bottom) : down ? at.bottom + gap : innerHeight - at.top + gap;
  const left = beside ? (roomLeft ? at.left - width - gap : at.right - width) : Math.max(edge, Math.min((at.left + at.right - width) / 2, innerWidth - width - edge));
  return (
    <div
      data-hover
      role={said ? "status" : undefined}
      aria-hidden={!said}
      tabIndex={-1}
      className="fixed z-[999] overflow-y-auto overscroll-contain rounded-xl border border-line bg-panel p-3 text-sm shadow-xl"
      style={{ left, width, [down ? "top" : "bottom"]: start, maxHeight: innerHeight - start - edge }}
      onPointerEnter={control.keep}
      onPointerLeave={(e) => { if (e.pointerType === "mouse") control.leave(); }} // a finger leaves whenever it is lifted
      onPointerDown={(e) => e.stopPropagation()} // pressing elsewhere closes the window
    >
      <CardFacts card={card} format={format} era={era} />
      {flags.length > 0 && <p className="mt-2 border-t border-line pt-2 text-muted">{flags.join(" · ")}</p>}
    </div>
  );
}

const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

/** `era` is the format whose text to show, if the card said something else then. It can be known where no banlist applies. `lit` is a part of that text to highlight. */
export function CardFacts({ card, format, era = format, lit }: { card: DeckCard; format: string | null; era?: string | null; lit?: [number, number] | null }) {
  const { note, text = card.text } = (era !== null && card.formats[era]) || {};
  return (
    <>
      <p className="flex items-start justify-between gap-2 font-semibold"><span>{card.name}</span><RuleLabel card={card} format={format} /></p>
      {card.icons.length > 0 && (
        <ul className="my-1.5 flex flex-wrap gap-x-3 gap-y-1 font-medium">
          {card.icons.map((i) => <li key={i.src} className="flex items-center gap-1"><img src={i.src} alt="" className="size-5" />{i.text}</li>)}
        </ul>
      )}
      {!card.icons.some((i) => i.text === card.typeLine) && <p className="text-muted">{card.typeLine}</p>}
      <dl className="my-1.5 flex flex-wrap gap-x-3">
        {card.stats.filter((s) => !card.icons.some((i) => i.name === s.label)).map((s) => <div key={s.label} className="flex gap-1"><dt className="text-muted">{s.label}</dt><dd className="font-medium">{s.value}</dd></div>)}
        <div className="flex gap-1"><dt className="text-muted">Price</dt><dd className="font-medium">{card.price === null ? "unknown" : `from $${card.price.toFixed(2)}`}</dd></div>
      </dl>
      <p className="whitespace-pre-line leading-snug">{lit ? <>{text.slice(0, lit[0])}<mark key={`${card.id} ${lit[0]}`} ref={intoView} className="rounded-sm bg-accent/30 box-decoration-clone px-0.5 text-ink">{text.slice(...lit)}</mark>{text.slice(lit[1])}</> : text}</p>
      {note && <p className="mt-2 text-accent">{note}</p>}
    </>
  );
}

export function TileFace({ card, format, flags, showIcons }: { card: DeckCard; format: string | null; flags: string[]; showIcons: boolean }) {
  return (
    <>
      <CardImage cardId={card.id} sizes="(min-width: 64rem) 9vw, 21vw" />
      <RuleLabel card={card} format={format} className="absolute top-0.5 left-0.5 h-[max(1.25rem,16cqw)]! min-w-[max(1.25rem,16cqw)]! text-[length:max(0.75rem,9.5cqw)]!" />
      <span aria-hidden className="absolute inset-x-0 bottom-0">
        {showIcons && <CardIcons card={card} />}
        {flags.length > 0 && <span className="block truncate rounded-b-[4%] bg-black/75 px-1 text-[length:max(0.65rem,7cqw)] leading-normal text-white">{flags.join(", ")}</span>}
      </span>
    </>
  );
}

/** The card's facts as pictures along its bottom edge. They grow with the card. */
export const CardIcons = ({ card }: { card: DeckCard }) => (
  <span className="@container flex gap-[2%] p-[2%]">
    {card.icons.map((i) => (
      <span key={i.src} className="relative max-w-[24%] min-w-0 flex-1">
        <img src={i.src} alt="" className="block w-full drop-shadow" />
        {i.count !== undefined && <span className="absolute inset-0 grid place-items-center text-[17cqw] leading-none font-extrabold text-white [paint-order:stroke] [-webkit-text-stroke:0.22em_#000]">{i.count}</span>}
      </span>
    ))}
  </span>
);
