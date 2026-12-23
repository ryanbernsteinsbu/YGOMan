"use client";

import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { cardsForFormat, readDeckList, shareDeck, writeDeckList } from "@/app/actions";
import { CardImage } from "@/components/card-image";
import { ListInput, type ListFormatInfo, saveListText } from "@/components/list-text";
import { useAction } from "@/components/use-action";
import { useStoredFlag } from "@/components/use-stored-flag";
import {
  addAt, addSuggestedFlags, allIds, type Cards, change, copies, type DeckCard, type DeckDoc, drawHand, findProblems, formatOf, type History, move, type Place, redo, removeAt,
  setFlags, sortDeck, start, switchFormat, totalPoints, totalPrice, undo, whyNotAdd, whyNotMove,
} from "@/core/deck-rules";
import type { DeckSave } from "@/core/decks";
import type { DeckSettings } from "@/games/types";
import { CardDetails } from "./card-details";
import { CardIcons, HoverWindow, TileFace } from "./card-tile";
import { DeckSearch } from "./deck-search";
import { SearchPanel } from "./search-panel";
import { useAutosave } from "./use-autosave";
import { hoverProps, useHover } from "./use-hover";
import { useLeaveWarning } from "./use-leave-warning";

type Step = { do: (doc: DeckDoc) => DeckDoc } | "undo" | "redo";
const reducer = (h: History<DeckDoc>, step: Step) => (step === "undo" ? undo(h) : step === "redo" ? redo(h) : change(h, step.do(h.now)));

export function DeckBuilder({ deck, viewing, gameId, game, lists, initialCards, sets, combos }: {
  deck: DeckSave & { id: number; version: number };
  /** What to say about a deck you can only look at, or null if it's yours to edit. */
  viewing: string | null;
  gameId: string;
  game: DeckSettings;
  lists: ListFormatInfo[];
  initialCards: Cards;
  sets: string[];
  combos: Record<string, string[][]>;
}) {
  const readOnly = viewing !== null;
  const [history, dispatch] = useReducer(reducer, deck.doc, start<DeckDoc>);
  const doc = history.now;
  const [cards, setCards] = useState(initialCards);
  const [name, setName] = useState(deck.name);
  const [notes, setNotes] = useState(deck.notes);
  const [shared, setShared] = useState(deck.shared);
  const [message, setMessage] = useState<string | null>(null);
  const { hover, control: hovering } = useHover();
  const [showIcons, setShowIcons] = useStoredFlag("card-icons");
  const [open, setOpen] = useState<{ card: DeckCard; place: Place | null } | null>(null);
  const [searching, setSearching] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [spotlight, setSpotlight] = useState<string | null>(null);
  const [hand, setHand] = useState<number[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [listText, setListText] = useState("");
  const dragged = useRef<{ card: DeckCard; from: Place | null } | null>(null);
  const touch = useRef(false);
  const server = useAction();

  const format = formatOf(doc, game);
  const usesPoints = format.pointCap !== undefined;
  const problems = useMemo(() => findProblems(doc, cards, game), [doc, cards, game]);
  const total = allIds(doc).length;
  const saving = useAutosave(deck.id, deck.version, useMemo(() => ({ name, notes, shared, doc }), [name, notes, shared, doc]), !readOnly);
  const saveError = typeof saving.state === "object";
  useLeaveWarning(useMemo(
    () => (readOnly ? [] : [...(saveError ? ["Your latest changes are NOT saved."] : []), ...(total ? problems.messages : [])]),
    [readOnly, saveError, total, problems],
  ));

  const edit = (step: (doc: DeckDoc) => DeckDoc) => { setMessage(null); dispatch({ do: step }); };
  const refuse = (reason: string) => { setMessage(reason); return reason; };

  function add(card: DeckCard, zone: string, index?: number): string | null {
    const known = { ...cards, [card.id]: card };
    const no = whyNotAdd(doc, known, game, card, zone);
    if (no) return refuse(no);
    if (!cards[card.id]) setCards(known);
    edit((d) => addAt(d, card.id, zone, index));
    return null;
  }
  const remove = (place: Place) => { hovering.close(); edit((d) => removeAt(d, place)); };
  function moveCard(from: Place, to: Place): string | null {
    const no = from.zone === to.zone ? null : whyNotMove(doc, game, cards[doc.zones[from.zone][from.index]], to.zone);
    if (no) return refuse(no);
    edit((d) => move(d, from, to));
    return null;
  }
  function drop(to: Place) {
    const item = dragged.current;
    dragged.current = null;
    if (!item || readOnly) return;
    if (item.from) moveCard(item.from, to); else add(item.card, to.zone, to.index);
  }

  function suggestFlags() {
    const { doc: next, added } = addSuggestedFlags(doc, cards);
    edit(() => next);
    setMessage(added ? `Added flags to ${added} ${added === 1 ? "card" : "cards"}. They are guesses from the card text, so check them.` : "Nothing to add: every card has flags already, or no guess fits.");
  }

  const changeFormat = (next: string) => server.run(() => cardsForFormat(gameId, [...new Set([...allIds(doc), ...Object.keys(doc.flags).map(Number)])], next), (found) => {
    setCards((old) => ({ ...old, ...found.cards }));
    edit((d) => switchFormat(d, game, next, found.swaps));
  });
  const importList = (text: string) => server.run(() => readDeckList(text, doc.format), (found) => {
    if (found.game !== gameId) { setMessage("That list is for another game."); return; }
    setCards((old) => ({ ...old, ...found.cards }));
    edit((d) => ({ ...d, zones: found.zones }));
    setImporting(false);
    setListText("");
    if (found.unknown.length) setMessage(`Imported, except these cards, which weren't found: ${found.unknown.join(", ")}`);
  });
  const exportList = (list: ListFormatInfo) => server.run(() => writeDeckList(gameId, list.id, doc.zones), async (text) => {
    await saveListText(text, name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "deck", list.extension);
    setMessage(list.extension ? `Downloaded ${list.name}.` : `Copied ${list.name}.`);
  });

  function share() {
    // Opened right away, because browsers block tabs that open later than the click.
    const tab = window.open("", "_blank");
    server.run(async () => {
      const result = await shareDeck(gameId, { name, doc });
      if (!result.ok) tab?.close();
      return result;
    }, (token) => {
      const url = `${window.location.origin}/share/${token}`;
      if (tab) { tab.opener = null; tab.location.replace(url); } else window.prompt("Copy this link:", url);
    });
  }

  useEffect(() => {
    if (readOnly) return;
    function onKey(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || (e.target as Element).closest?.("input, textarea, select")) return; // text boxes undo their own typing
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      e.preventDefault();
      setMessage(null);
      dispatch(key === "y" || e.shiftKey ? "redo" : "undo");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [readOnly]);

  const main = doc.zones[game.zones[0].id] ?? [];
  const groups = game.groups.map((g) => ({ ...g, ids: main.filter((id) => cards[id].group === g.id) }));
  const shownGroup = groups.find((g) => g.id === openGroup && g.ids.length);
  const parts = shownGroup ? [...Map.groupBy(shownGroup.ids, (id) => cards[id].part ?? "Other")].sort((a, b) => b[1].length - a[1].length) : [];
  const flagCounts = new Map<string, number>();
  for (const id of main) for (const f of doc.flags[id] ?? []) flagCounts.set(f, (flagCounts.get(f) ?? 0) + 1);
  const points = totalPoints(doc, cards);
  const { cost, unknown } = totalPrice(doc, cards);

  const tile = (id: number, place: Place) => {
    const card = cards[id];
    const flags = doc.flags[id] ?? [];
    const bad = problems.badCards.has(id);
    return (
      <li key={`${place.index}-${id}`} className={`group @container relative ${spotlight && !flags.includes(spotlight) ? "opacity-25" : ""}`}>
        <button
          draggable={!readOnly}
          aria-label={`${card.name}${bad ? ", breaks the format's rules" : ""}${flags.length ? `, flags: ${flags.join(", ")}` : ""}`}
          className={`relative block w-full cursor-pointer rounded-[4%] ${bad ? "ring-3 ring-[#e5281b]" : ""}`}
          {...hoverProps(card, hovering)}
          onPointerDown={(e) => { touch.current = e.pointerType !== "mouse"; }}
          onClick={(e) => { if (readOnly || (touch.current && e.detail)) setOpen({ card, place }); else add(card, place.zone, place.index + 1); }}
          // Holding a finger down also sends this event, and must not delete the card.
          onContextMenu={(e) => { if (readOnly) return; e.preventDefault(); if (!touch.current) remove(place); }}
          onKeyDown={(e) => { if (!readOnly && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); remove(place); } }}
          onDragStart={(e) => { e.dataTransfer.setData("text/plain", card.name); hovering.close(); dragged.current = { card, from: place }; }}
          onDragEnd={() => { dragged.current = null; }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const box = e.currentTarget.getBoundingClientRect();
            drop({ zone: place.zone, index: place.index + (e.clientX > box.left + box.width / 2 ? 1 : 0) });
          }}
        >
          <TileFace card={card} format={doc.format} flags={flags} showIcons={showIcons} />
        </button>
        <button
          className="absolute top-0.5 right-0.5 hidden size-6 cursor-pointer items-center justify-center rounded-full bg-black/75 text-xs text-white focus-visible:flex group-hover:flex pointer-coarse:hidden!"
          aria-label={`Details and flags for ${card.name}`}
          onClick={() => { hovering.close(); setOpen({ card, place }); }}
        >⚑</button>
      </li>
    );
  };

  return (
    <div data-wide onPointerDown={() => hovering.close()}>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label className="label">Format
          <select className="field" value={doc.format} disabled={readOnly || server.pending} onChange={(e) => changeFormat(e.target.value)}>
            {game.formats.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        {usesPoints && (
          <div className="label">Points
            <p className="flex min-h-10 items-center gap-2">
              <span className={`text-xl! font-semibold tabular-nums ${points > doc.pointCap ? "text-danger!" : ""}`}>{points}</span>
              <span className="text-muted">of</span>
              <input
                type="number" min={0} max={100_000} aria-label="Point cap" className="field w-24" disabled={readOnly} value={doc.pointCap}
                onChange={(e) => { const cap = Math.max(0, Math.min(100_000, Math.trunc(e.target.valueAsNumber) || 0)); edit((d) => ({ ...d, pointCap: cap })); }}
              />
            </p>
          </div>
        )}
        <label className="label min-w-48 flex-1">Deck name
          <input className="field w-full" maxLength={100} disabled={readOnly} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        {readOnly ? <p className="pb-2 text-muted">{viewing}</p> : (
          <div className="flex min-h-10 items-center gap-3">
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-accent" checked={shared} onChange={(e) => setShared(e.target.checked)} />Friends can view</label>
            <span role="status" className="text-muted">
              {saving.state === "saved" ? "Saved" : saving.state === "saving" ? "Saving…" : <span className="error">{saving.state.error} <button className="link cursor-pointer" onClick={saving.retry}>Try again</button></span>}
            </span>
          </div>
        )}
      </div>

      <div className={`mt-4 grid items-start gap-4 ${readOnly ? "" : `lg:grid-cols-[1fr_22rem] xl:grid-cols-[1fr_clamp(25rem,20vw,34rem)] ${searching ? "max-lg:pb-[80dvh]" : "max-lg:pb-16"}`}`}>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-stretch gap-2">
              {groups.map((g) => (
                <button
                  key={g.id} className="grid size-14 cursor-pointer content-center rounded-lg text-center text-white disabled:cursor-default" style={{ background: g.color }}
                  aria-expanded={openGroup === g.id} disabled={!g.ids.length} onClick={() => setOpenGroup(openGroup === g.id ? null : g.id)}
                >
                  <span className="text-xl leading-6 font-bold tabular-nums">{g.ids.length}</span><span className="text-[0.65rem]">{g.name}</span>
                </button>
              ))}
              <div className="panel grid size-14 content-center text-center"><span className="text-xl leading-6 font-bold tabular-nums">{main.length}</span><span className="text-[0.65rem] text-muted">Total</span></div>
              <div className="panel grid h-14 content-center px-3 text-center" title="The cheapest printing of every card in the main, extra and side deck">
                <span className="text-xl leading-6 font-bold tabular-nums">{cost.toLocaleString("en-US", { style: "currency", currency: "USD" })}</span>
                <span className="text-[0.65rem] text-muted">Total cost{unknown > 0 && `, ${unknown} without a price`}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {!readOnly && (
                <>
                  <button className="btn" disabled={!history.past.length} onClick={() => { setMessage(null); dispatch("undo"); }}>Undo</button>
                  <button className="btn" disabled={!history.future.length} onClick={() => { setMessage(null); dispatch("redo"); }}>Redo</button>
                </>
              )}
              <button className="btn aria-pressed:border-accent aria-pressed:bg-accent/15" aria-pressed={showIcons} onClick={() => setShowIcons(!showIcons)}>Card icons</button>
              {!readOnly && <button className="btn" disabled={!total} title="Guesses flags for cards that have none" onClick={suggestFlags}>Suggest flags</button>}
              <button className="btn" disabled={main.length < game.handSize} onClick={() => setHand(drawHand(main, game.handSize))}>Draw {game.handSize}</button>
              {!readOnly && <button className="btn" aria-expanded={importing} onClick={() => setImporting(!importing)}>Import</button>}
              {lists.map((l) => <button key={l.id} className="btn" disabled={!total || server.pending} onClick={() => exportList(l)}>{l.extension ? "Download" : "Copy"} {l.name}</button>)}
              {!readOnly && <button className="btn" disabled={!total || server.pending} onClick={share}>Share</button>}
            </div>
          </div>
          {shownGroup && (
            <p className="mt-2 flex flex-wrap gap-2 text-sm">
              {parts.map(([part, ids]) => <span key={part} className="rounded-md border px-2 py-0.5" style={{ borderColor: shownGroup.color }}><b className="tabular-nums">{ids.length}</b> {part}</span>)}
            </p>
          )}
          {importing && (
            <div className="panel mt-3 p-4">
              <p className="mb-3 text-sm text-muted">This replaces the cards in this deck. You can undo it.</p>
              <ListInput text={listText} onText={setListText} pending={server.pending} submit="Replace deck" onRead={importList} />
            </div>
          )}
          <p role="status" className="mt-2 min-h-5 text-sm text-danger">{message ?? server.error}</p>

          {game.zones.map((zone) => {
            const ids = doc.zones[zone.id] ?? [];
            return (
              <section
                key={zone.id} aria-label={zone.name}
                className={`panel mt-2 p-3 ${total && problems.badZones.has(zone.id) ? "border-danger" : ""}`}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); drop({ zone: zone.id, index: ids.length }); }}
              >
                <h2 className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold">
                  {zone.name}
                  <span className={`text-sm font-normal tabular-nums ${total && problems.badZones.has(zone.id) ? "text-danger" : "text-muted"}`}>{ids.length} of {zone.min ? `${zone.min}–${zone.max}` : zone.max}</span>
                  {zone === game.zones[0] && !readOnly && (
                    <span className="ml-auto flex flex-wrap items-center gap-1 text-sm font-normal text-muted">Sort
                      {[["type", "Type"], ["name", "Name"], ...game.filters.filter((f) => f.kind === "range" && ["level", "atk"].includes(f.id)).map((f) => [f.id, f.label]), ...(usesPoints ? [["points", "Points"]] : [])]
                        .map(([by, label]) => <button key={by} className="chip" disabled={!total} onClick={() => edit((d) => sortDeck(d, cards, game, by))}>{label}</button>)}
                    </span>
                  )}
                </h2>
                {ids.length
                  ? <ul className="grid grid-cols-[repeat(auto-fill,minmax(max(4.25rem,(100%-9*0.375rem)/10-0.5px),1fr))] gap-1.5">{ids.map((id, index) => tile(id, { zone: zone.id, index }))}</ul>
                  : <p className="py-4 text-center text-sm text-muted">{readOnly ? "Empty" : zone.any ? "Drag cards here, or hold Shift and click one in the search." : "Click a card in the search to add it."}</p>}
              </section>
            );
          })}

          {total > 0 && problems.messages.length > 0 && (
            <section className="mt-4 text-sm text-danger" aria-label="Problems">
              <h2 className="font-semibold">Not legal in {format.name} yet</h2>
              <ul className="mt-1 list-disc pl-5">{problems.messages.map((m) => <li key={m}>{m}</li>)}</ul>
            </section>
          )}
          {flagCounts.size > 0 && (
            <section className="mt-4 text-sm" aria-label="Flags">
              <h2 className="font-semibold">Flags in the main deck</h2>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {[...flagCounts].sort((a, b) => b[1] - a[1]).map(([f, n]) => <button key={f} className="chip" aria-pressed={spotlight === f} onClick={() => setSpotlight(spotlight === f ? null : f)}><b className="tabular-nums">{n}</b> {f}</button>)}
              </div>
            </section>
          )}
          {!(readOnly && !notes) && <label className="label mt-4">Notes
            <textarea className="field w-full" rows={6} maxLength={20_000} disabled={readOnly} placeholder={readOnly ? "" : "Combos, side deck plans, things to test…"} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>}
        </div>

        {!readOnly && (
          <SearchPanel open={searching} setOpen={setSearching} total={total} message={message}>
            <DeckSearch
              gameId={gameId} game={game} format={format} sets={sets} combos={combos}
              inDeck={(card) => copies(doc, cards, card.copyKey)}
              hover={hovering}
              onDrag={(card) => { dragged.current = card && { card, from: null }; }}
              onDropCard={() => { const from = dragged.current?.from; dragged.current = null; if (from) remove(from); }}
              onPick={(card, how) => {
                if (how === "details") setOpen({ card, place: null });
                else add(card, how === "side" ? game.zones.find((z) => z.any)?.id ?? card.zone! : card.zone!);
              }}
            />
          </SearchPanel>
        )}
      </div>

      {hover && !open && <HoverWindow key={hover.card.id} hover={hover} control={hovering} format={doc.format} flags={doc.flags[hover.card.id] ?? []} />}
      {open && (
        <CardDetails
          card={open.card} place={open.place} doc={doc} game={game} readOnly={readOnly} onClose={() => setOpen(null)}
          onAdd={(zone) => add(open.card, zone)}
          onRemove={(place) => { remove(place); setOpen({ card: open.card, place: null }); }}
          onMove={(from, to) => {
            const no = moveCard(from, to);
            // Keep following the same copy, so "Move later" can be pressed again.
            if (!no) setOpen({ card: open.card, place: { zone: to.zone, index: from.zone === to.zone && to.index > from.index ? to.index - 1 : to.index } });
            return no;
          }}
          onFlags={(flags) => edit((d) => setFlags(d, open.card.id, flags))}
        />
      )}
      {hand && <Hand showIcons={showIcons} cards={hand.map((id) => cards[id])} onDraw={() => setHand(drawHand(main, game.handSize))} onClose={() => setHand(null)} />}
    </div>
  );
}

function Hand({ cards, showIcons, onDraw, onClose }: { cards: DeckCard[]; showIcons: boolean; onDraw: () => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return (
    <dialog
      ref={dialog} aria-label="Test hand" onClose={onClose} onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
      className="m-auto w-[min(48rem,calc(100vw-1rem))] rounded-2xl border border-line bg-panel p-5 text-ink backdrop:bg-black/60"
    >
      <h2 className="text-lg font-semibold">Test hand</h2>
      <ul className="my-4 grid grid-cols-3 gap-2 sm:grid-cols-5">
        {cards.map((c, i) => <li key={i} className="text-center text-xs"><span className="relative mb-1 block"><CardImage cardId={c.id} size="full" className="w-full" />{showIcons && <span aria-hidden className="absolute inset-x-0 bottom-0"><CardIcons card={c} /></span>}</span>{c.name}</li>)}
      </ul>
      <div className="flex justify-end gap-2"><button className="btn" onClick={() => dialog.current?.close()}>Close</button><button className="btn-main" onClick={onDraw}>Draw again</button></div>
    </dialog>
  );
}
