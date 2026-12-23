"use client";

import { Check, LogIn, LogOut, UserPlus, X } from "lucide-react";
import { useState } from "react";
import { CardImage } from "@/components/card-image";
import { CopyLink } from "@/components/copy-link";
import type { Cards } from "@/core/deck-rules";
import type { RoomView } from "@/core/duels";
import type { DeckSettings } from "@/games/types";
import type { Option } from "./duel-room";
import type { Act } from "./use-duel";

/** Before each game: choose a deck, swap side deck cards, and say you're ready. */
export function Lobby({ view, cards, game, friends, decks, act }: { view: RoomView; cards: Cards; game: DeckSettings; friends: Option<string>[]; decks: Option[]; act: Act }) {
  const mine = view.players[view.seats[0]];
  const full = view.players.length > 1;
  const free = friends.filter((f) => !view.invited.some((i) => i.id === f.id));
  return (
    <div className="mt-3 grid items-start gap-4 lg:grid-cols-[22rem_1fr]">
      <div className="grid gap-4">
        <section className="panel p-4">
          <h2 className="font-semibold">Players</h2>
          <p className="text-sm text-muted">Format: {game.formats.find((f) => f.id === view.format)?.name ?? "No banlist"}</p>
          <ul className="mt-2 divide-y divide-line">
            {view.players.map((p, i) => (
              <li key={i} className="flex min-h-12 items-center justify-between gap-2">
                <span>{p.name}<span className="text-sm text-muted">{p === mine && " · You"}{!p.online && " · Away"}{p.wins > 0 && ` · ${p.wins} won`}</span></span>
                <span className="text-sm text-muted">{p.ready ? "Ready" : p.hasDeck ? "Not ready" : "Choosing a deck"}</span>
              </li>
            ))}
            {view.invited.map((i) => <li key={i.id} className="flex min-h-12 items-center text-muted">{i.name} · Invited</li>)}
          </ul>
          {!mine && !full && <button className="btn-main mt-3" onClick={() => act({ type: "join" })}><LogIn />Join this duel</button>}
          {!mine && full && <p className="mt-3 text-sm text-muted">Both seats are taken. You can watch as soon as they start.</p>}
        </section>
        {!full && mine && (
          <section className="panel grid gap-3 p-4">
            <h2 className="font-semibold">Invite someone</h2>
            <CopyLink path="" />
            <p className="text-sm text-muted">Anyone with the link can join, or watch once it&apos;s full. Without an account they are asked to sign up first.</p>
            {free.length > 0 && <div className="flex flex-wrap gap-2">{free.map((f) => <button key={f.id} className="btn" onClick={() => act({ type: "invite", userId: f.id })}><UserPlus />Invite {f.name}</button>)}</div>}
          </section>
        )}
        {view.watch && (
          <section className="panel grid gap-3 p-4">
            <h2 className="font-semibold">Let people watch</h2>
            <CopyLink path={`/watch/${view.watch}`} label="Copy watch link" />
            <p className="text-sm text-muted">Anyone with this link can watch live, without an account. They can&apos;t join, and hands and face-down cards stay hidden.</p>
          </section>
        )}
        {mine && (view.isHost
          ? <button className="btn justify-self-start" onClick={() => window.confirm("Close this duel for everyone?") && act({ type: "close" })}><X />Close duel</button>
          : <button className="btn justify-self-start" onClick={() => act({ type: "leave" })}><LogOut />Leave</button>)}
      </div>
      {mine && (
        <section className="panel p-4" aria-label="Deck and side deck">
          <div className="flex flex-wrap items-end gap-3">
            <label className="label min-w-56 flex-1">Your deck
              <select className="field w-full" value="" disabled={mine.ready} onChange={(e) => act({ type: "deck", deck: Number(e.target.value) })}>
                <option value="" disabled>{view.deck?.name ?? "Choose a deck"}</option>
                {decks.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <button className={mine.ready ? "btn min-h-12!" : "btn-main min-h-12! px-8!"} disabled={!view.deck} onClick={() => act({ type: "ready", ready: !mine.ready })}>{mine.ready ? <X /> : <Check />}{mine.ready ? "Not ready after all" : "Ready"}</button>
          </div>
          <p className="mt-2 text-sm text-muted">{mine.ready ? (full ? "Waiting for the other player." : "The game starts when someone joins and is ready.") : "The game starts when both players are ready."}</p>
          {view.deck && <Siding zones={view.deck.zones} cards={cards} game={game} disabled={mine.ready} onSwap={(into, out) => act({ type: "side", into, out })} />}
        </section>
      )}
    </div>
  );
}

/** Choose a side deck card and the card it replaces, in either order. The saved deck stays as it is. */
function Siding({ zones, cards, game, disabled, onSwap }: { zones: Record<string, number[]>; cards: Cards; game: DeckSettings; disabled: boolean; onSwap: (into: number, out: number) => void }) {
  const [picked, setPicked] = useState<{ zone: string; index: number } | null>(null);
  const side = game.zones.find((z) => z.any)?.id;
  if (!side || !zones[side]?.length) return null;
  const chosen = picked && !disabled ? zones[picked.zone]?.[picked.index] ?? null : null;
  /** The part of the deck a card is in, or would go to from the side deck. */
  const home = (zone: string, id: number) => (zone === side ? cards[id]?.zone : zone);
  const partner = (zone: string, id: number) => chosen !== null && (zone === side) !== (picked!.zone === side) && home(zone, id) === home(picked!.zone, chosen);
  function click(zone: string, index: number) {
    const id = zones[zone][index];
    if (!partner(zone, id)) { setPicked(picked?.zone === zone && picked.index === index ? null : { zone, index }); return; }
    setPicked(null);
    if (zone === side) onSwap(id, chosen!); else onSwap(chosen!, id);
  }
  return (
    <details className="mt-4 border-t border-line pt-4" open>
      <summary className="cursor-pointer font-semibold">Swap side deck cards <span className="font-normal text-muted">for this duel only</span></summary>
      <p role="status" className="mt-2 text-sm text-muted">{chosen === null ? "Choose a card, then the card it changes places with. Every part of your deck keeps its size." : <>Now choose the card that changes places with <b className="text-ink">{cards[chosen]?.name}</b>.</>}</p>
      {[side, ...game.zones.map((z) => z.id).filter((id) => id !== side)].map((zone) => (
        <div key={zone} className="mt-3">
          <h3 className="mb-1 text-sm">{game.zones.find((z) => z.id === zone)!.name} <span className="text-muted tabular-nums">{zones[zone]?.length ?? 0}</span></h3>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-1">
            {zones[zone]?.map((id, i) => {
              const isPicked = chosen !== null && picked!.zone === zone && picked!.index === i;
              return (
                <li key={`${id}-${i}`}><button
                  className={`block w-full cursor-pointer rounded-[4%] disabled:cursor-default ${isPicked ? "outline-3 outline-offset-1 outline-accent" : chosen !== null && !partner(zone, id) ? "opacity-35" : ""}`}
                  disabled={disabled} aria-pressed={isPicked} title={cards[id]?.name} aria-label={cards[id]?.name} onClick={() => click(zone, i)}
                ><CardImage cardId={id} /></button></li>
              );
            })}
          </ul>
        </div>
      ))}
    </details>
  );
}
