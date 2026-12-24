"use client";

import { ChartPie, Check, Copy, Download, LogIn, MousePointerClick, Pause, Play, Shapes, SquarePen, X } from "lucide-react";
import { Link } from "@/components/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { CardFacts, HoverWindow, TileFace } from "@/app/(app)/decks/[id]/card-tile";
import { GRID, GroupCounts } from "@/app/(app)/decks/[id]/group-counts";
import { TraitChart } from "@/app/(app)/decks/[id]/trait-chart";
import { hoverProps, useHover } from "@/app/(app)/decks/[id]/use-hover";
import { saveDraftedDeck } from "@/app/actions";
import { type ListFormatInfo, saveListText } from "@/components/list-text";
import { useAction } from "@/components/use-action";
import { useStoredFlag } from "@/components/use-stored-flag";
import { type DeckCard, emptyDeck, sortDeck } from "@/core/deck-rules";
import type { DraftView } from "@/core/drafts";
import type { DeckSettings } from "@/games/types";
import { CardRow, EventLog, EventWindow } from "./event-window";
import { useSecondsLeft } from "./countdown";
import type { Act, LiveDraft } from "./use-draft";

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The draft itself: the pack in hand above, and the cards you have below. */
export function DraftTable({ token, draft: { view, cards, received }, game, lists, signedIn, act }: {
  token: string; draft: LiveDraft; game: DeckSettings; lists: ListFormatInfo[]; signedIn: boolean; act: Act;
}) {
  const { turn, settings, round } = view;
  const { hover, control: hovering } = useHover();
  const [showIcons, setShowIcons] = useStoredFlag("card-icons");
  const [breakdown, setBreakdown] = useStoredFlag("draft-breakdown", true);
  const [choice, setChoice] = useState<{ turn: number; places: number[] } | null>(null);
  const [sending, setSending] = useState<number | null>(null);
  const [sort, setSort] = useState("picked");
  /** The card whose text shows at the bottom, for touch and keyboard. */
  const [look, setLook] = useState<DeckCard | null>(null);
  const touch = useRef(false);
  const dragged = useRef<number | null>(null);

  const chosen = !turn ? [] : choice?.turn === turn.n ? choice.places : turn.selected;
  const size = turn ? turn.take + turn.burn : 0;
  const busy = view.paused || (turn !== null && sending === turn.n);
  const ready = !busy && size > 0 && chosen.length === size;

  async function take(places: number[]) {
    if (!turn || busy) return;
    hovering.close();
    setLook(null);
    setSending(turn.n);
    if (!(await act({ type: "pick", turn: turn.n, chosen: places }))) setSending(null);
  }
  function choose(place: number) {
    if (!turn || busy) return;
    if (size === 1 && chosen[0] === place) { void take([place]); return; }
    const places = size === 1 ? [place] : chosen.includes(place) ? chosen.filter((p) => p !== place) : chosen.length < size ? [...chosen, place] : chosen;
    setChoice({ turn: turn.n, places });
    if (settings.timeout === "selected") void act({ type: "select", turn: turn.n, chosen: places });
  }
  function drop() {
    const place = dragged.current;
    dragged.current = null;
    if (place === null) return;
    if (size === 1) void take([place]); else if (!chosen.includes(place)) choose(place);
  }

  const zones = game.zones.filter((z) => !z.any);
  const unsorted = { ...emptyDeck(game), zones: Object.fromEntries(zones.map((z) => [z.id, view.picked.filter((id) => cards[id]?.zone === z.id)])) };
  const mine = sort === "picked" ? unsorted : sortDeck(unsorted, cards, game, sort);
  const sorts = [["picked", "Picked"], ["type", "Type"], ["name", "Name"], ...game.filters.filter((f) => ["level", "atk"].includes(f.id)).map((f) => [f.id, f.label])];
  const press = { onPointerDown: (e: React.PointerEvent) => { touch.current = e.pointerType !== "mouse"; } };
  const showText = (e: React.MouseEvent, card: DeckCard) => { if (touch.current || !e.detail) setLook(card); };
  const tags = (id: number) => game.traits.flatMap((t) => (t.tag ? cards[id].traits[t.id] ?? [] : []));
  const each = turn ? turn.take + turn.burn : settings.take + settings.burn;

  return (
    <div className={look ? "pb-[45dvh]" : ""} onPointerDown={() => hovering.close()}>
      {view.status === "done"
        ? <Finished token={token} lists={lists} signedIn={signedIn} mainMin={settings.mainMin} />
        : <Seats view={view} act={act} />}
      {view.refill.length > 0 && <section className="panel mt-3 p-4"><h2 className="mb-3 font-semibold">Events left your deck too small, so you got these random cards</h2><CardRow ids={view.refill} cards={cards} /></section>}
      {view.event && view.event.phase !== "over" && !view.event.seen && !view.paused && (
        <EventWindow key={`${view.event.n}-${view.event.phase}`} event={view.event} by={view.eventsBy} cards={cards} received={received} game={game} act={act} />
      )}

      {view.status === "drafting" && round && (
        <section aria-label="Pack" className="panel mt-3 p-3">
          <div className="mb-2 flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2">
            <h2 className="font-semibold">
              Pack {round.n} of {round.of}{round.extra && ` (${zones[1]?.name.toLowerCase()})`}
              {turn && round.size > 0 && <span className="font-normal text-muted"> · Pick {Math.max(1, Math.floor((round.size - turn.pack.length) / each) + 1)} of {Math.ceil(round.size / each)}</span>}
            </h2>
            {turn && turn.msLeft !== null && !view.paused && <Countdown key={turn.n} deadline={received + turn.msLeft} of={settings.timer} />}
            {turn && view.eventIn !== null && <p className="text-sm text-muted">{view.eventsBy} in {count(view.eventIn, "pick")}</p>}
            {turn && <p className="text-sm text-muted">{turn.burn ? `Choose ${count(turn.take, "card")} to keep, then ${count(turn.burn, "card")} to throw away.` : turn.take > 1 ? `Choose ${turn.take} cards.` : ""}</p>}
            {turn && <button className="btn-main ml-auto min-h-12! px-8!" disabled={!ready} onClick={() => take(chosen)}><Check />{size === 1 ? "Take card" : `Confirm ${chosen.length} of ${size}`}</button>}
          </div>
          {view.paused && <p className="py-3 text-center font-semibold">The host paused the draft.</p>}
          {turn ? (
            <ul className={`${GRID} ${busy ? "opacity-50" : ""}`}>
              {turn.pack.map((id, place) => {
                const at = chosen.indexOf(place);
                const burnt = at >= turn.take;
                return (
                  <li key={`${turn.n}-${place}`} className="@container relative">
                    <button
                      draggable={!busy} aria-pressed={at >= 0} aria-label={`${[cards[id].name, ...tags(id)].join(", ")}${burnt ? ", throw away" : ""}`} disabled={busy}
                      className={`relative block w-full cursor-pointer rounded-[4%] ${at < 0 ? "" : burnt ? "ring-4 ring-[#e5281b]" : "ring-4 ring-accent"}`}
                      {...hoverProps(cards[id], hovering)} {...press}
                      onClick={(e) => { showText(e, cards[id]); choose(place); }}
                      onDragStart={(e) => { e.dataTransfer.setData("text/plain", cards[id].name); hovering.close(); dragged.current = place; }}
                      onDragEnd={() => { dragged.current = null; }}
                    >
                      <TileFace card={cards[id]} format={null} flags={burnt ? ["Throw away"] : tags(id)} showIcons={showIcons} />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : <p className="py-10 text-center text-muted">{view.event && view.event.phase !== "over" ? "Waiting for everyone to see the event…" : view.eventIn === 0 ? `Waiting for the others. Then ${view.eventsBy} has something planned…` : "Waiting for the next pack…"}</p>}
        </section>
      )}

      <div className="mt-4 flex flex-wrap items-start justify-between gap-3">
        <GroupCounts ids={mine.zones[zones[0].id]} cards={cards} groups={game.groups} />
        <div className="flex flex-wrap items-center gap-1 text-sm text-muted">Sort
          {sorts.map(([by, label]) => <button key={by} className="chip" aria-pressed={sort === by} onClick={() => setSort(by)}>{label}</button>)}
          <button className="btn ml-2 aria-pressed:border-accent aria-pressed:bg-accent/15" aria-pressed={showIcons} onClick={() => setShowIcons(!showIcons)}><Shapes />Card icons</button>
          <button className="btn" aria-expanded={breakdown} onClick={() => setBreakdown(!breakdown)}><ChartPie />{breakdown ? "Hide breakdown" : "Breakdown"}</button>
        </div>
      </div>
      {breakdown && <div className="mt-3 grid gap-2 lg:grid-cols-3">{game.traits.map((t) => <TraitChart key={t.id} trait={t} ids={view.picked} cards={cards} />)}</div>}
      {zones.map((zone) => (
        <section key={zone.id} aria-label={zone.name} className="panel mt-2 p-3" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); drop(); }}>
          <h2 className="mb-2 font-semibold">{zone.name} <span className="text-sm font-normal text-muted tabular-nums">{mine.zones[zone.id].length}</span></h2>
          {mine.zones[zone.id].length
            ? (
              <ul className={GRID}>
                {mine.zones[zone.id].map((id, i) => (
                  <li key={`${i}-${id}`} className="@container">
                    <button className="relative block w-full rounded-[4%]" aria-label={[cards[id].name, ...tags(id)].join(", ")} {...hoverProps(cards[id], hovering)} {...press} onClick={(e) => showText(e, cards[id])}>
                      <TileFace card={cards[id]} format={null} flags={tags(id)} showIcons={showIcons} />
                    </button>
                  </li>
                ))}
              </ul>
            )
            : <p className="py-4 text-center text-sm text-muted">No cards yet</p>}
        </section>
      ))}

      {view.event?.phase === "over" && (
        <details className="panel mt-2 p-3">
          <summary className="cursor-pointer font-semibold">Last event: {view.event.name}</summary>
          <p className="mt-2 mb-3 text-sm text-muted">{view.event.text}</p>
          <EventLog event={view.event} cards={cards} />
        </details>
      )}

      {hover && !look && <HoverWindow key={hover.card.id} hover={hover} control={hovering} format={null} flags={[]} />}
      {look && (
        <section aria-label="Card text" className="fixed inset-x-0 bottom-0 z-30 flex max-h-[42dvh] flex-col gap-3 border-t border-line bg-panel p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-sm shadow-[0_-8px_30px_rgb(0_0_0/0.25)]">
          <div className="min-h-0 overflow-y-auto"><CardFacts card={look} format={null} /></div>
          <div className="flex justify-end gap-2">
            <button className="btn" onClick={() => setLook(null)}><X />Close</button>
            {ready && turn && chosen.some((p) => turn.pack[p] === look.id) && <button className="btn-main" onClick={() => take(chosen)}><Check />{size === 1 ? "Take card" : "Confirm"}</button>}
          </div>
        </section>
      )}
    </div>
  );
}

/** Everyone in passing order, with how many packs wait for them. */
function Seats({ view, act }: { view: DraftView; act: Act }) {
  const { players, round, isHost, me } = view;
  const mine = players.find((p) => p.id === me)!;
  return (
    <div className="grid gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <ol aria-label={`Packs go ${round && round.n % 2 ? "right" : "left"} along this list`} className="flex flex-wrap items-center gap-2">
          {players.map((p, i) => (
            <li key={p.id} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden className="text-muted">{round && round.n % 2 ? "→" : "←"}</span>}
              <span className={`panel flex min-h-10 items-center gap-2 px-3 ${p.id === me ? "border-accent" : ""} ${p.online || p.auto ? "" : "opacity-60"}`}>
                <b>{p.name}</b>
                <span className="text-muted">{p.guest && "guest · "}{p.auto ? "automatic" : !p.online ? "away" : p.packs ? count(p.packs, "pack") : "waiting"}</span>
                {isHost && !p.bot && p.id !== me && <button className="link cursor-pointer" onClick={() => act({ type: "auto", player: p.id, auto: !p.auto })}>{p.auto ? "Stop automatic" : "Pick for them"}</button>}
              </span>
            </li>
          ))}
        </ol>
        {isHost && (
          <span className="ml-auto flex gap-2">
            <button className="btn" onClick={() => act({ type: "pause", paused: !view.paused })}>{view.paused ? <Play /> : <Pause />}{view.paused ? "Continue" : "Pause"}</button>
            <button className="btn" onClick={() => window.confirm("End this draft for everyone? All picks are lost.") && act({ type: "close" })}><X />End draft</button>
          </span>
        )}
      </div>
      {mine.auto && <p className="panel flex flex-wrap items-center gap-3 border-accent p-3">Cards are being picked for you. <button className="btn-main" onClick={() => act({ type: "auto", player: mine.id, auto: false })}><MousePointerClick />Pick myself</button></p>}
    </div>
  );
}

function Countdown({ deadline, of }: { deadline: number; of: number }) {
  const left = useSecondsLeft(deadline, of);
  return <p role="timer" aria-label="Seconds left" className={`text-2xl font-bold tabular-nums ${left <= 10 ? "text-danger" : ""}`}>{left}</p>;
}

function Finished({ token, lists, signedIn, mainMin }: { token: string; lists: ListFormatInfo[]; signedIn: boolean; mainMin: number }) {
  const router = useRouter();
  const { run, pending, error } = useAction();
  const [message, setMessage] = useState<string | null>(null);
  async function exportList(list: ListFormatInfo) {
    const res = await fetch(`/api/drafts/${token}/list?format=${encodeURIComponent(list.id)}`).catch(() => null);
    if (!res?.ok) { setMessage(res?.status === 409 ? await res.text() : "Couldn't reach the server. Try again."); return; }
    await saveListText(await res.text(), "draft", list.extension);
    setMessage(list.extension ? `Downloaded ${list.name}.` : `Copied ${list.name}.`);
  }
  return (
    <section className="panel mt-2 p-4">
      <h2 className="text-lg font-semibold">The draft is finished</h2>
      <p className="mt-1 text-sm text-muted">Now build a deck of at least {mainMin} main cards. Only you can see your cards.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {signedIn
          ? <button className="btn-main" disabled={pending} onClick={() => run(() => saveDraftedDeck(token), (id) => router.push(`/decks/${id}`))}><SquarePen />Open in the deckbuilder</button>
          : <Link className="btn-main" href={`/login?next=/draft/${token}`}><LogIn />Sign in to open it in the deckbuilder</Link>}
        {lists.map((l) => <button key={l.id} className="btn" onClick={() => exportList(l)}>{l.extension ? <Download /> : <Copy />}{l.extension ? "Download" : "Copy"} {l.name}</button>)}
      </div>
      <p role="status" className="mt-2 text-sm">{error ?? message}</p>
    </section>
  );
}
