"use client";

import { Check, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CardFacts } from "@/app/(app)/decks/[id]/card-tile";
import { CardImage } from "@/components/card-image";
import type { Cards } from "@/core/deck-rules";
import type { DraftView } from "@/core/drafts";
import type { DeckSettings } from "@/games/types";
import { useSecondsLeft } from "./countdown";
import type { Act } from "./use-draft";

type Event = NonNullable<DraftView["event"]>;
type Entry = Event["log"][number];

const ASK = { player: "Choose an opponent", own: "Choose a card from your deck", cards: "Choose what to keep" };

/** Names what happened to some cards. "you" as `who` means it came from the player's own deck. */
function describe({ how, who, ids }: Entry): { title: string; good: boolean } {
  const them = ids.length === 1 ? "it" : "them";
  switch (how) {
    case "got": return { title: "Added to your deck", good: true };
    case "copy": return { title: who === "you" ? "Copied in your deck" : `Copied from ${who} into your deck`, good: true };
    case "from": return { title: `You got ${them} from ${who}`, good: true };
    case "pack": return { title: who === "you" ? "Taken from your pack" : `Taken from ${who}'s pack`, good: true };
    case "inPack": return { title: "Added to the pack you pick from next", good: true };
    case "hit": return { title: `Destroyed in ${who}'s deck`, good: true };
    case "lost": return { title: "Destroyed in your deck", good: false };
    case "lostBy": return { title: `${who} destroyed ${them} in your deck`, good: false };
    case "lostTo": return { title: `${who} got ${them} from your deck`, good: false };
  }
}

export const CardRow = ({ ids, cards }: { ids: number[]; cards: Cards }) => (
  <ul className="flex flex-wrap gap-3">
    {ids.map((id, i) => <li key={i} className="w-28 text-center text-xs sm:w-36"><CardImage cardId={id} size="full" className="mb-1 w-full" />{cards[id]?.name}</li>)}
  </ul>
);

/** What an event did to this player, with a picture of every card. */
export function EventLog({ event, cards }: { event: Event; cards: Cards }) {
  return (
    <div className="grid gap-4">
      {event.late && <p className="text-sm text-danger">Your time ran out, so your choice was made at random.</p>}
      {event.target && <p className="text-sm">{event.late ? "Opponent" : "You chose"}: <b>{event.target}</b></p>}
      {event.chosen.some((id) => !event.log.some((l) => l.ids.includes(id))) && (
        <section><h3 className="mb-2 text-sm font-semibold">The card chosen from your deck</h3><CardRow ids={event.chosen} cards={cards} /></section>
      )}
      {event.log.map((entry, i) => {
        const { title, good } = describe(entry);
        return (
          <section key={i}>
            <h3 className={`mb-2 text-sm font-semibold ${good ? "" : "text-danger"}`}>{title}</h3>
            <CardRow ids={entry.ids} cards={cards} />
          </section>
        );
      })}
      {event.log.length === 0 && <p className="text-muted">Nothing changed in your deck.</p>}
    </div>
  );
}

/** Covers the draft while an event runs. It can't be closed before the choice is made. */
export function EventWindow({ event: e, by, cards, received, game, act }: {
  event: Event; by: string | null; cards: Cards; received: number; game: DeckSettings; act: Act;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  // Later answers from the server mustn't move the clock back and forth.
  const [deadline] = useState(received + e.msLeft);
  const left = useSecondsLeft(deadline, Math.ceil(e.msLeft / 1000));
  return (
    <dialog
      ref={dialog} aria-labelledby="event-name" onCancel={(event) => event.preventDefault()}
      className="m-auto flex max-h-[calc(100dvh-1rem)] w-[min(60rem,calc(100vw-1rem))] flex-col gap-4 rounded-2xl border border-accent bg-panel p-5 text-ink backdrop:bg-black/70"
    >
      <header className="flex items-start gap-4">
        <div>
          <p className="text-sm text-muted">{by}</p>
          <h2 id="event-name" className="text-2xl font-bold">{e.name}</h2>
          <p className="mt-1 text-balance">{e.text}</p>
        </div>
        <p role="timer" aria-label="Seconds left" className={`ml-auto text-3xl font-bold tabular-nums ${e.phase === "choose" && left <= 5 ? "text-danger" : ""}`}>{left}</p>
      </header>
      {e.phase === "show" ? (
        <>
          <div className="min-h-0 overflow-y-auto"><EventLog event={e} cards={cards} /></div>
          <button autoFocus className="btn-main self-end" onClick={() => act({ type: "seen", event: e.n })}><Check />Continue</button>
        </>
      ) : e.step ? <Choice key={e.step.n} event={e} step={e.step} cards={cards} game={game} act={act} />
        : <p role="status" className="py-8 text-center text-muted">{e.waitingFor > 0 ? `Waiting for ${e.waitingFor === 1 ? "1 player" : `${e.waitingFor} players`} to choose…` : "Everyone has chosen…"}</p>}
    </dialog>
  );
}

function Choice({ event, step, cards, game, act }: { event: Event; step: NonNullable<Event["step"]>; cards: Cards; game: DeckSettings; act: Act }) {
  /** Places in the options, since a cube can show the same card twice. */
  const [places, setPlaces] = useState<number[]>([]);
  const [sending, setSending] = useState(false);
  const value = (place: number) => step.options[place]?.value;
  const group = (id: number) => game.groups.findIndex((g) => g.id === cards[id]?.group);
  const order = step.options.map((_, i) => i);
  if (step.kind === "own") order.sort((a, b) => group(value(a)) - group(value(b)) || (cards[value(a)]?.name ?? "").localeCompare(cards[value(b)]?.name ?? ""));
  const chosen = places.filter((p) => p in step.options);
  const last = step.kind === "player" ? undefined : cards[value(chosen[chosen.length - 1])];

  async function send(of: number[]) {
    setSending(true);
    if (!(await act({ type: "choose", event: event.n, step: step.n, chosen: of.map(value) }))) { setSending(false); setPlaces([]); }
  }
  const choose = (place: number) => setPlaces(chosen.includes(place) ? chosen.filter((p) => p !== place) : [...chosen, place].slice(-step.keep));

  return (
    <>
      {event.target && <p>Opponent: <b>{event.target}</b></p>}
      <p className="font-semibold">{step.ask ?? ASK[step.kind]}{step.keep > 1 && ` (${chosen.length} of ${step.keep})`}</p>
      {step.kind === "player" ? (
        <div className="flex flex-wrap gap-2">
          {step.options.map((o, place) => <button key={o.value} className="btn min-h-12! px-5!" disabled={sending} onClick={() => void send([place])}><UserRound />{o.name}</button>)}
        </div>
      ) : (
        <>
          <ul className={`grid min-h-0 gap-2 overflow-y-auto p-1 ${step.options.length > 5 ? "grid-cols-4 sm:grid-cols-7" : "grid-cols-3 sm:grid-cols-5"}`}>
            {order.map((place) => (
              <li key={place}>
                <button
                  aria-pressed={chosen.includes(place)} disabled={sending} title={cards[value(place)]?.name} aria-label={cards[value(place)]?.name}
                  className="block w-full cursor-pointer rounded-[4%] aria-pressed:ring-4 aria-pressed:ring-accent" onClick={() => choose(place)}
                >
                  <CardImage cardId={value(place)} sizes="(min-width: 40rem) 11rem, 30vw" />
                </button>
              </li>
            ))}
          </ul>
          <div className="h-32 shrink-0 overflow-y-auto rounded-lg border border-line p-3 text-sm">
            {last ? <CardFacts card={last} format={null} /> : <p className="text-muted">Click a card to read it. If time runs out, the choice is random.</p>}
          </div>
          <button className="btn-main min-h-12! self-end px-8!" disabled={sending || chosen.length !== step.keep} onClick={() => void send(chosen)}><Check />Confirm</button>
        </>
      )}
    </>
  );
}
