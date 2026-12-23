"use client";

import { ArrowLeftRight, Info, Shapes } from "lucide-react";
import { useState } from "react";
import { CardDetails } from "@/app/(app)/decks/[id]/card-details";
import { HoverWindow, TileFace } from "@/app/(app)/decks/[id]/card-tile";
import { GRID, GroupCounts } from "@/app/(app)/decks/[id]/group-counts";
import { hoverProps, useHover } from "@/app/(app)/decks/[id]/use-hover";
import { useStoredFlag } from "@/components/use-stored-flag";
import type { Cards, DeckCard } from "@/core/deck-rules";
import type { DeckSettings } from "@/games/types";

/** The deck as the deckbuilder shows it. Choose side deck cards and as many cards for them to replace, then swap them all. The saved deck stays as it is. */
export function Siding({ deck, format, cards, game, disabled, onSwap }: {
  deck: { format: string; zones: Record<string, number[]> };
  /** Whose banlist to show, or null for none. */
  format: string | null;
  cards: Cards; game: DeckSettings; disabled: boolean; onSwap: (into: number[], out: number[]) => Promise<boolean>;
}) {
  const { zones } = deck;
  const [picked, setPicked] = useState<{ zone: string; index: number }[]>([]);
  const [swapping, setSwapping] = useState(false);
  const [open, setOpen] = useState<DeckCard | null>(null);
  const [showIcons, setShowIcons] = useStoredFlag("card-icons");
  const { hover, control } = useHover();
  const side = game.zones.find((z) => z.any)?.id ?? "";
  const canSwap = Boolean(zones[side]?.length);
  const idsOf = (of: (zone: string) => boolean) => picked.filter((p) => of(p.zone)).map((p) => zones[p.zone][p.index]);
  const [into, out] = [idsOf((zone) => zone === side), idsOf((zone) => zone !== side)];
  // Main deck cards only take the place of main deck cards, and extra deck cards of extra deck cards.
  const uneven = game.zones.filter((z) => !z.any).flatMap((z) => {
    const [come, go] = [into, out].map((ids) => ids.filter((id) => cards[id]?.zone === z.id).length);
    return come === go ? [] : [{ name: z.name.toLowerCase(), come, go }];
  });
  const isPicked = (zone: string, index: number) => picked.some((p) => p.zone === zone && p.index === index);
  const toggle = (zone: string, index: number) => setPicked(isPicked(zone, index) ? picked.filter((p) => p.zone !== zone || p.index !== index) : [...picked, { zone, index }]);
  async function swap() {
    setSwapping(true);
    await onSwap(into, out); // then this starts afresh with the new deck
    setSwapping(false);
  }

  return (
    <div data-wide className="mt-4 border-t border-line pt-4" onPointerDown={() => control.close()}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <GroupCounts ids={zones[game.zones[0].id] ?? []} cards={cards} groups={game.groups} />
        <button className="btn aria-pressed:border-accent aria-pressed:bg-accent/15" aria-pressed={showIcons} onClick={() => setShowIcons(!showIcons)}><Shapes />Card icons</button>
      </div>
      {canSwap && !disabled && (
        <div className="sticky top-0 z-20 mt-3 flex min-h-14 flex-wrap items-center gap-3 rounded-xl border border-line bg-panel px-3 py-2 shadow-sm">
          <button className="btn-main min-h-11! px-6! text-base" disabled={!picked.length || uneven.length > 0 || swapping} onClick={swap}><ArrowLeftRight />Swap{into.length > 0 && !uneven.length && ` ${into.length}`}</button>
          {picked.length > 0 && <button className="btn" onClick={() => setPicked([])}>Clear</button>}
          <p role="status" className="text-sm text-muted">
            {!picked.length ? "Choose cards in your side deck, and as many to take out. Your saved deck doesn't change."
              : uneven.length ? uneven.map((u) => `${u.come} in and ${u.go} out of the ${u.name}`).join(", ") + ". Choose as many in as out." : "Ready to swap."}
          </p>
        </div>
      )}
      {game.zones.map((zone) => {
        const ids = zones[zone.id] ?? [];
        return (
          <section key={zone.id} aria-label={zone.name} className="panel mt-2 p-3">
            <h2 className="mb-2 flex items-center gap-3 font-semibold">{zone.name}<span className="text-sm font-normal text-muted tabular-nums">{ids.length}</span></h2>
            {ids.length ? (
              <ul className={GRID}>
                {ids.map((id, index) => (
                  <li key={`${index}-${id}`} className="@container relative">
                    <button
                      className={`relative block w-full cursor-pointer rounded-[4%] disabled:cursor-default ${isPicked(zone.id, index) ? "outline-4 outline-offset-1 outline-accent" : ""}`}
                      // Not disabled, so the card can still be read with the mouse.
                      aria-disabled={disabled || !canSwap} aria-pressed={isPicked(zone.id, index)} aria-label={cards[id].name}
                      {...hoverProps(cards[id], control)} onClick={() => { if (!disabled && canSwap) toggle(zone.id, index); }}
                    >
                      <TileFace card={cards[id]} format={format} flags={[]} showIcons={showIcons} />
                    </button>
                    <button
                      className="absolute top-0.5 right-0.5 hidden size-7 cursor-pointer place-items-center rounded-full bg-black/75 text-white focus-visible:grid pointer-coarse:grid [&>svg]:size-4"
                      aria-label={`Read ${cards[id].name}`} onClick={() => { control.close(); setOpen(cards[id]); }}
                    ><Info /></button>
                  </li>
                ))}
              </ul>
            ) : <p className="py-4 text-center text-sm text-muted">Empty</p>}
          </section>
        );
      })}
      {hover && !open && <HoverWindow key={hover.card.id} hover={hover} control={control} format={format} era={deck.format} flags={[]} />}
      {open && (
        <CardDetails
          card={open} place={null} doc={{ format: deck.format, pointCap: 0, flags: {}, zones }} game={game} readOnly onClose={() => setOpen(null)}
          onAdd={() => null} onRemove={() => {}} onMove={() => null} onFlags={() => {}}
        />
      )}
    </div>
  );
}
