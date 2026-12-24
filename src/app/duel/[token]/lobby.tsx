"use client";

import { Check, LogIn, LogOut, UserPlus, X } from "lucide-react";
import { CopyLink } from "@/components/copy-link";
import type { Cards } from "@/core/deck-rules";
import type { RoomView } from "@/core/duels";
import type { DeckSettings } from "@/games/types";
import type { Option } from "./duel-room";
import { Siding } from "./siding";
import type { Act } from "./use-duel";

/** Before each game: choose a deck, swap side deck cards, and say you're ready. */
export function Lobby({ view, cards, game, friends, decks, act }: { view: RoomView; cards: Cards; game: DeckSettings; friends: Option<string>[]; decks: Option[]; act: Act }) {
  const mine = view.players[view.seats[0]];
  const full = view.players.length > 1;
  const free = friends.filter((f) => !view.invited.some((i) => i.id === f.id));
  return (
    <div className="mt-3 grid items-start gap-4 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <div className="grid gap-4">
        <section className="panel p-4">
          <h2 className="font-semibold">Players</h2>
          <p className="text-sm text-muted">Format: {game.formats.find((f) => f.id === view.format)?.name ?? "No banlist"}{view.automatic && " · Plays by the rules automatically"}</p>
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
          {view.deck && <Siding key={JSON.stringify(view.deck.zones) /* what was chosen means nothing in another deck */} deck={view.deck} format={view.format} cards={cards} game={game} disabled={mine.ready} onSwap={(into, out) => act({ type: "side", into, out })} />}
        </section>
      )}
    </div>
  );
}
