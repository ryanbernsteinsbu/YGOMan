"use client";

import {
  ArrowBigDown, ArrowBigUp, ArrowDownToLine, ArrowLeft, ArrowUpToLine, Ban, Bell, Clapperboard, Coins, Crosshair, Dices, Eye, EyeOff, Flag, FolderOpen, Gem, Gift, Hand, HeartCrack, Hourglass, Layers, Layers2, Library, Link2,
  type LucideIcon, Move, Play, RotateCcw, Shield, Shuffle, Skull, SlidersHorizontal, Sparkles, SquareArrowDown, SquarePlus, StepForward, Sword, Swords, ThumbsUp, Trash2, Volume2, VolumeX, X, Zap,
} from "lucide-react";
import { Link } from "@/components/link";
import { type CSSProperties, type DragEvent, type MouseEvent, type ReactNode, useRef, useState } from "react";
import { CardFacts } from "@/app/(app)/decks/[id]/card-tile";
import { CardImage } from "@/components/card-image";
import { CopyLink } from "@/components/copy-link";
import { ThemeButton } from "@/components/theme-button";
import { useStoredFlag } from "@/components/use-stored-flag";
import type { DeckCard } from "@/core/deck-rules";
import { type AskPick, type DuelMove, eraOf, firstAlike, isOver, keyOf, other, RESPOND, type Pile, readKey, type Seat, type SeenCard, slotKeys, type TableView } from "@/core/duel-rules";
import type { DuelBoard, DuelPlay } from "@/games/types";
import { aboutOf, AskBar, Asking, Chain, PLACE_ICONS } from "./asking";
import type { Option } from "./duel-room";
import { DiceRoll } from "./dice";
import { findEffect } from "./effect-text";
import { Floating } from "./floating";
import { Amount, type Group, type Item, Menu, Popup, StatsForm, TokenForm } from "./popup";
import { LifeChange, Log, PlayerBox, Signal } from "./side-panel";
import { Back, Declared, FieldCard, HandCard, placeOf, Riffle, SMALL, stack, Strike } from "./tiles";
import type { Act, LiveDuel } from "./use-duel";
import { useFlights } from "./use-flights";
import { useSounds } from "./use-sounds";
import { PileWindow, RelatedWindow, Reveal, Shown } from "./windows";

/** While someone chooses a place or a card for something. */
interface Picking { prompt: string; fits: (key: string, card: SeenCard | null) => boolean; run: (key: string, card: SeenCard | null) => void }
interface Pop { n: number; at: DOMRect; title: string; node: ReactNode }
type Send = Extract<DuelMove, { do: "move" }>;

const PLAY_ICONS: Record<DuelPlay["icon"], LucideIcon> = { summon: ArrowBigUp, attack: Sword, defense: Shield, set: ArrowBigDown, stack: Layers2, link: Link2, activate: Sparkles, scale: Gem, place: SquareArrowDown };
const PILE_ICONS: Record<Pile, LucideIcon> = { ...PLACE_ICONS, deck: Shuffle };
/** Longest time between the two clicks of a double click. */
const DOUBLE_MS = 500;

/** What the choices of an automatic duel are called, and their pictures. */
const PICK_ICONS: Record<string, LucideIcon> = { "Normal Summon": ArrowBigUp, "Special Summon": Sparkles, "Flip Summon": Eye, Set: ArrowBigDown, Attack: Swords };
const RESPOND_NAMES = { auto: "When it matters", on: "Always", off: "Only for my own triggers" };

type Box = { label: string; className: string; children: ReactNode };
/** A box in the middle of the table, for before and after a game. */
const FixedBox = ({ className, children }: Box) => <div className={`absolute inset-0 z-20 m-auto h-fit w-fit ${className}`}>{children}</div>;
const MovableBox = ({ label, className, children }: Box) => <Floating kind="box" label={label} className={className}>{children}</Floating>;

const EMPTY = { count: 0, cards: [] as SeenCard[] };

/** What a replay puts on the table: who sits at the bottom, from which line on things are shown happening, and its buttons. */
interface Playback { seat: Seat; since: number; controls: ReactNode; actions: ReactNode }

export function Table({ duel, table, board, tokens, status, act, guest = false, playback }: {
  duel: LiveDuel; table: TableView; board: DuelBoard; tokens: Option[]; status: string | null; act: Act; playback?: Playback;
  /** Has no account, so nothing is offered that needs one. */
  guest?: boolean;
}) {
  const { view, cards, log } = duel;
  const { seats, solo } = view;
  const [me, setMe] = useState<Seat>(playback?.seat ?? (solo && !table.alone ? table.active : seats[0] ?? 0));
  const them = other(me);
  const plays = seats.length > 0;
  const first = seats[0] ?? 0;
  const over = isOver(table);
  const ruled = Boolean(table.ruled);
  /** What this player has to decide. While an answer is on its way, there is nothing to click. */
  const [answered, setAnswered] = useState(0);
  /** The last line of the log when this player last decided something, and the pick that is pointed at. */
  const [decidedAt, setDecidedAt] = useState(Infinity);
  const [hot, setHot] = useState<number | null>(null);
  const ask = ruled && !over && table.ask && table.ask.n !== answered ? table.ask : null;
  const [choice, setChoice] = useState<{ n: number; picks: number[] }>({ n: 0, picks: [] });
  const picked = !ask ? [] : choice.n === ask.n ? choice.picks : ask.when && firstAlike(ask).every((first) => first === 0) ? [0] : [];
  /** The card being read. One from the related cards may not be among the duel's own. */
  const [looked, setLooked] = useState<DeckCard | null>(null);
  const [related, setRelated] = useState<DeckCard | null>(null);
  /** The question whose card was put beside the table. */
  const [shownFor, setShownFor] = useState(0);
  if (ask && ask.n !== shownFor) {
    setShownFor(ask.n);
    const id = ask.when ? ask.picks[picked[0]]?.id : aboutOf(ask);
    if (id !== undefined && cards[id]) setLooked(cards[id]);
  }
  const [pop, setPop] = useState<Pop | null>(null);
  const [picking, setPicking] = useState<Picking | null>(null);
  /** When a click last chose a zone or card. A second click right after it means nothing. */
  const [pickedAt, setPickedAt] = useState(-DOUBLE_MS);
  const [menuTimer, setMenuTimer] = useState<ReturnType<typeof setTimeout>>();
  const [open, setOpen] = useState<string | null>(null);
  const [closedShow, setClosedShow] = useState(0);
  const [muted, setMuted] = useStoredFlag("duel-muted");
  const [shuffleAfter, setShuffleAfter] = useState(true);
  const newest = log.at(-1)?.n ?? 0;
  /** Lines up to this one have been seen, so they aren't shown again as if they were happening now. */
  const [seen, setSeen] = useState(newest);
  const since = playback?.since ?? seen;
  useSounds(log, muted, since, !ruled || solo || !plays || table.asked === null ? null : seats.includes(table.asked) ? "me" : "other");
  const era = eraOf(view.formats);
  const [root, layer] = [useRef<HTMLElement>(null), useRef<HTMLDivElement>(null)];
  useFlights(root, layer, table, me);

  const zone = (key: string) => table.zones[key] ?? EMPTY;
  /** The dice for who goes first have landed, or there are none to see. */
  const [rolled, setRolled] = useState(!table.rolls || table.turn > 0);
  const sit = (seat: Seat) => { setMe(seat); setSeen(newest); };
  const send = (move: DuelMove, as: Seat = me) => act({ type: "move", as, move });
  const look = (id: number | null) => { if (id !== null && cards[id]) setLooked(cards[id]); };
  const popup = (at: DOMRect, title: string, node: ReactNode) => setPop((old) => ({ n: (old?.n ?? 0) + 1, at, title, node }));
  const closePop = () => { setPop(null); setHot(null); };
  const menu = (at: DOMRect, title: string, groups: Group[], more?: ReactNode) => popup(at, title, <><Menu groups={groups} done={closePop} />{more}</>);
  const mine = (card: SeenCard) => seats.includes(card.by) && !over && table.turn > 0;
  const cardOf = (c: SeenCard | null) => (c && c.id !== null ? cards[c.id] : undefined);
  const pileName = (pile: Pile) => (pile === "hand" ? "hand" : board.piles[pile].name);
  const slotOf = (key: string) => board.slots.find((s) => s.id === readKey(key).id);
  const find = (uid: number) => {
    for (const [key, { cards: list }] of Object.entries(table.zones)) { const index = list.findIndex((c) => c.uid === uid); if (index >= 0) return { key, index, card: list[index] }; }
    return null;
  };
  const free = (key: string) => zone(key).count === 0;
  /** Occupied zones can take one more card: extra deck monsters go on top, everything else becomes material. */
  const stacking = (from: string, to: string): Send["at"] => (free(to) ? undefined : readKey(from).pile === "extra" ? "over" : "under");
  const move = (card: SeenCard, to: string, more: Partial<Send> = {}) => send({ do: "move", uids: [card.uid], to, ...more }, card.by);

  // --- What an automatic duel asks ---
  async function answer(picks: number[], name?: number, quiet?: true) {
    if (!ask) return;
    setDecidedAt(newest); setHot(null);
    setPop(null); setOpen(null);
    setAnswered(ask.n);
    if (!(await act({ type: "answer", as: ask.by, n: ask.n, picks, ...(name && { name }), ...(quiet && { quiet }) }))) setAnswered(0);
  }
  function choose(index: number) {
    if (!ask) return;
    if (ask.when) { look(ask.picks[index].id ?? null); return setChoice({ n: ask.n, picks: [index] }); } // the button confirms it
    if (ask.max === 1) return void answer([index]);
    setChoice({ n: ask.n, picks: picked.includes(index) ? picked.filter((i) => i !== index) : picked.length < ask.max ? [...picked, index] : picked });
  }
  const picksOf = (uid: number) => ask?.picks.flatMap((p, i) => (p.uid === uid ? [i] : [])) ?? [];
  const inSight = (p: AskPick) => { if (!p.zone || !p.uid) return false; const { pile, seat } = readKey(p.zone); return pile ? pile === "hand" && !(table.alone && seat !== first) : zone(p.zone).cards[0]?.uid === p.uid; };
  /** Moves, zones and cards in sight are chosen where they lie. Everything else gets a window. */
  const onTable = ask !== null && !ask.when && (ask.kind === "turn" || ask.kind === "zones" || (ask.kind === "cards" && !ask.ordered && ask.picks.every(inSight) && (ask.max === 1 || !ask.picks.some((p) => p.label))));
  /** Effects are listed in a window, but their cards can be clicked too. */
  const clickable = onTable || Boolean(ask?.when);
  const markOf = (uid: number) => { const own = clickable ? picksOf(uid) : []; return !own.length ? undefined : own.some((i) => i === hot || picked.includes(i) || ask!.picks[i].chosen) ? "chosen" as const : "can" as const; };
  const zonePick = (key: string) => (ask?.kind === "zones" ? ask.picks.findIndex((p) => p.zone === key) : -1);
  const turnPick = (fits: (p: AskPick) => boolean) => (ask?.kind === "turn" ? ask.picks.findIndex(fits) : -1);
  const placeName = (key: string) => { const { pile, seat } = readKey(key); const name = pile ? pileName(pile) : slotOf(key)?.name.replace(/ \d$/, "") ?? ""; return seat === null || seat === me ? name : `Opponent's ${name}`; };
  /** What a card on the table is and where, for lists. */
  const nameOf = (uid: number) => {
    for (const [key, { cards: list }] of Object.entries(table.zones)) { const card = list.find((c) => c.uid === uid); if (card) return `${(card.id !== null && cards[card.id]?.name) || "a face-down card"} (${placeName(key)})`; }
    return null;
  };
  const textOf = (id: number) => (era !== null && cards[id]?.formats[era]?.text) || cards[id]?.text;
  const effectOf = (id: number | null | undefined, name: string | undefined, zone: string, nth?: number | null, triggers = false) => { const text = id ? textOf(id) : undefined; return text ? findEffect(text, { name: name ?? "", place: readKey(zone).pile ?? "field", nth, triggers }) : null; };
  const effectAt = (i: number | undefined) => { const p = i === undefined ? undefined : ask?.picks[i]; return p?.nth === undefined ? null : effectOf(p.id, p.label === "Yes" ? (p.nth === null ? "" : ask!.text) : p.label, p.zone ?? "", p.nth, ask!.when === "trigger"); };
  /** The effect to highlight in the card being read: one that is pointed at or chosen, the only one it can use now, or the one that is in the chain. */
  const lit = (() => {
    if (!looked || !ruled) return null;
    const own = ask?.picks.flatMap((p, i) => (p.nth !== undefined && p.id === looked.id ? [i] : [])) ?? [];
    if (own.length) return effectAt(own.find((i) => i === hot) ?? own.find((i) => picked.includes(i)) ?? (own.length === 1 ? own[0] : undefined));
    const link = table.chain?.findLast((l) => l.id === looked.id);
    return link ? effectOf(link.id, link.text, link.at, link.nth) : null;
  })();
  const reading = { cards, format: view.format, era, onLook: look };
  const askTitle = ask && (ask.by === me || !solo ? ask.text : `${view.players[ask.by]?.name ?? "Opponent"}: ${ask.text}`);
  /** The effect's name, if this very card has two to choose from or its text doesn't tell. */
  const noteOf = (i: number) => { const { uid, label } = ask!.picks[i]; return label !== "Activate" && (!effectAt(i) || ask!.picks.some((p, j) => j !== i && p.uid === uid)) ? label : undefined; };
  /** What small screens show of the card beside the table. */
  const reads = (() => {
    if (!ask) return undefined;
    const i = ask.when ? picked[0] : 0;
    if (!ask.when && ask.picks[0]?.label !== "Yes") return undefined;
    const id = i === undefined ? undefined : ask.picks[i].id ?? ask.source;
    const link = table.chain?.findLast((l) => l.id === id);
    const at = effectAt(i) ?? (link && !ask.when ? effectOf(link.id, link.text, link.at, link.nth) : null);
    return id ? (at ? textOf(id)?.slice(...at) : textOf(id)) : undefined;
  })();
  /** In an automatic duel a click offers what the rules allow with a card, or lets it be read. */
  function clickRuled(at: DOMRect, card: SeenCard, key: string) {
    const facts = cardOf(card);
    const own = clickable ? picksOf(card.uid) : [];
    const labelled = own.some((i) => ask!.picks[i].label);
    if (own.length && !labelled) { choose(own.find((i) => !picked.includes(i)) ?? own[0]); return; }
    const materials = !readKey(key).pile && zone(key).cards.length > 1;
    const items: Item[] = [
      ...own.toSorted((a, b) => Number(ask!.picks[a].label === "Set") - Number(ask!.picks[b].label === "Set")).map((i, n) => ({ label: ask!.picks[i].label!, icon: ask!.picks[i].nth !== undefined ? Zap : PICK_ICONS[ask!.picks[i].label!] ?? Shield, main: n === 0, onPoint: () => setHot(i), run: () => choose(i) })),
      ...(materials ? [{ label: `Materials (${zone(key).cards.length - 1})`, icon: Layers, run: () => setOpen(key) }] : []),
    ];
    if (items.length || (facts && window.innerWidth < 1024)) menu(at, facts?.name ?? "Face-down card", [{ items }], read(facts, !items.length));
  }

  const playsFor = (card: SeenCard, from: string) => {
    const facts = cardOf(card);
    const pile = readKey(from).pile;
    return board.plays.flatMap((play, index) => (facts?.group && play.groups.includes(facts.group) && (!play.parts || play.parts.includes(facts.part ?? "")) && !play.notParts?.includes(facts.part ?? "")
      && pile && (!play.from || play.from.includes(pile)) ? [{ play, index }] : []));
  };
  /** Puts a card on the table: where it was dropped, or where its player clicks. */
  function place(card: SeenCard, from: string, play: DuelPlay, index: number, to?: string) {
    const put = (key: string) => send({ do: "play", uid: card.uid, play: index, to: key, at: play.onto ? "over" : stacking(from, key) as "over" | "under" | undefined }, card.by);
    if (to) return void put(to);
    const keys = slotKeys(board, card.by).filter((s) => play.slots.includes(s.slot.kind)).map((s) => s.key);
    setPicking({
      prompt: play.onto ? "Choose the monster to put it on" : `Choose a zone: ${play.name}`, run: put,
      fits: (key) => keys.includes(key) && (free(key) ? !play.onto : zone(key).cards[0].by === card.by),
    });
  }

  function sendItems(card: SeenCard, key: string): Item[] {
    const facts = cardOf(card);
    const from = readKey(key).pile;
    if (card.token) return [{ label: "Remove from play", icon: Trash2, run: () => void move(card, "grave") }];
    const isExtra = facts?.zone === "extra";
    const to = (label: string, pile: Pile, more: Partial<Send> = {}, icon = PILE_ICONS[pile]): Item[] => (from === pile && pile !== "deck" ? [] : [{ label, icon, run: () => void move(card, pile, more) }]);
    return [
      ...to(board.piles.grave.name, "grave"), ...to("Banish", "banished"), ...to("Banish face-down", "banished", { up: false }, EyeOff),
      ...(isExtra ? to(board.piles.extra.name, "extra") : [
        ...(from === "deck" ? to("Hand, and show it", "hand", { show: true }, Eye) : []), ...to("Hand", "hand"), ...(from === "deck" && !solo ? to("Hand, without naming it", "hand", { show: false }, EyeOff) : []),
        ...to("Top of deck", "deck", { at: "top" }, ArrowUpToLine), ...to("Bottom of deck", "deck", { at: "bottom" }, ArrowDownToLine), ...to("Shuffle into deck", "deck", { at: "shuffle" }),
      ]),
      ...to(`${board.piles.extra.name}, face-up`, "extra", { up: true }),
    ];
  }

  const relatedButton = (card: DeckCard) => !guest && card.zone !== null && <button className="btn mb-2 min-h-9!" onClick={() => { closePop(); setRelated(card); }}><Library />Related cards</button>;
  /** On small screens there is no room beside the table, so a card is read in its menu. */
  const read = (card: DeckCard | undefined, open = false) => card && (
    <details className="mt-3 border-t border-line pt-2 lg:hidden" open={open}>
      <summary className="cursor-pointer font-medium">Read this card</summary>
      <CardImage cardId={card.id} size="full" className="mx-auto my-2 w-40" />
      {relatedButton(card)}
      <CardFacts card={card} format={view.format} era={era} />
    </details>
  );

  function cardMenu(at: DOMRect, card: SeenCard, key: string, index: number) {
    if (!plays || over || table.turn === 0) return;
    const facts = cardOf(card);
    const { pile, seat } = readKey(key);
    const slot = pile ? undefined : slotOf(key);
    const inPlay = !pile && index === 0;
    const target: Item = { label: "Target", icon: Crosshair, run: () => void send({ do: "target", uid: card.uid }) };
    const title = facts?.name ?? "Face-down card";
    if (!mine(card)) { menu(at, title, [{ items: [target] }], read(facts)); return; }

    const turns = slot !== undefined && board.turns.includes(slot.kind);
    const pose = (label: string, icon: LucideIcon, how: { up?: boolean; turned?: boolean }, main = false): Item => ({ label, icon, main, run: () => void send({ do: "pose", uid: card.uid, ...how }, card.by) });
    const onto = (key: string, c: SeenCard | null) => c !== null && c.by === card.by && c.uid !== card.uid && Boolean(slotOf(key) && board.turns.includes(slotOf(key)!.kind));
    const materials = inPlay ? zone(key).cards.length - 1 : 0;
    const actions: Item[] = [
      ...(index === 0 || pile ? playsFor(card, key).map(({ play, index: i }, n) => ({ label: play.name, icon: PLAY_ICONS[play.icon], main: n === 0, run: () => place(card, key, play, i) })) : []),
      ...(inPlay && turns && card.up ? [
        { label: "Attack", icon: Swords, main: true, run: () => setPicking({
          prompt: `Choose what ${title} attacks`, fits: (k, c) => c !== null && c.by !== card.by && !readKey(k).pile && board.turns.includes(slotOf(k)!.kind), run: (_, c) => void send({ do: "attack", uid: card.uid, target: c!.uid }, card.by),
        }) },
        { label: "Attack directly", icon: HeartCrack, run: () => void send({ do: "attack", uid: card.uid, target: null }, card.by) },
        pose(`Change to ${board.positions[Number(!card.turned)]}`, card.turned ? Sword : Shield, { turned: !card.turned }),
        pose("Set", ArrowBigDown, { up: false, turned: true }),
      ] : []),
      ...(inPlay && turns && !card.up ? [pose(`Flip into ${board.positions[0]}`, Sword, { up: true, turned: false }, true), pose("Turn face-up", Eye, { up: true })] : []),
      ...(inPlay && !turns ? [card.up ? pose("Set", ArrowBigDown, { up: false }) : pose("Turn face-up and activate", Sparkles, { up: true }, true)] : []),
      ...(pile === "hand" || (pile !== "deck" && card.up) ? [{ label: "Declare effect", icon: Zap, run: () => { setOpen(null); void send({ do: "effect", uid: card.uid }, card.by); } }] : []),
      ...(pile !== "deck" ? [target] : []),
      ...(!card.up && pile !== "grave" && !solo ? [{ label: "Show to opponent", icon: Eye, run: () => void send({ do: "show", uids: [card.uid] }, card.by) }] : []),
      ...(materials > 0 ? [{ label: `Materials (${materials})`, icon: Layers, run: () => setOpen(key) }] : []),
      {
        label: inPlay ? "Move" : "Put in any zone", icon: Move, run: () => setPicking({
          prompt: `Choose a zone for ${title}. On your opponent's side, it becomes theirs.`,
          fits: (k, c) => !readKey(k).pile && k !== key && (c === null || c.by === card.by), run: (k) => void move(card, k, { at: stacking(key, k) }),
        }),
      },
      ...(inPlay && !solo && seat !== null ? [{ label: "Give to opponent", icon: Gift, run: () => setPicking({
        prompt: `Choose your opponent's zone for ${title}`, fits: (k, c) => c === null && readKey(k).seat === other(card.by) && board.turns.includes(slotOf(k)!.kind) === turns, run: (k) => void move(card, k),
      }) }] : []),
      ...(card.token ? [] : [{ label: "Use as material for…", icon: Layers2, run: () => setPicking({ prompt: `Choose the monster that gets ${title}`, fits: onto, run: (k) => void move(card, k, { at: "under" }) }) }]),
    ];
    const count = (by: number) => () => void send({ do: "counter", uid: card.uid, by }, card.by);
    menu(at, title, [
      { items: actions },
      { name: "Send to", items: sendItems(card, key) },
      ...(inPlay ? [{ name: `Counters: ${card.counters}`, items: [{ label: "+1", run: count(1) }, { label: "−1", run: count(-1) }, { label: "+3", run: count(3) }, { label: "Clear", run: count(-card.counters) }] }] : []),
      ...(inPlay && facts?.group !== "Spell" ? [{ name: "Stats", items: [{ label: `Change ${board.stats.map((s) => s.name).join(" / ")}`, icon: SlidersHorizontal, run: () => popup(at, title,
        <StatsForm stats={board.stats} values={board.stats.map((s, i) => card.stats?.[i] ?? facts?.values[s.id] ?? null)} done={closePop} onSave={(stats) => void send({ do: "stats", uid: card.uid, stats: stats.map((n, i) => (n === (facts?.values[board.stats[i].id] ?? null) ? null : n)) }, card.by)} />) }] }] : []),
    ], read(facts));
  }

  function pileMenu(at: DOMRect, seat: Seat, pile: Pile) {
    const key = keyOf(seat, pile);
    const own = seats.includes(seat) && !over && table.turn > 0;
    if (ruled) { if (pile !== "deck" && pile !== "hand") setOpen(key); return; }
    if (pile === "grave" || pile === "banished" || (pile === "extra" && !own)) { setOpen(key); return; }
    if (!own) return;
    const { count, cards: list } = zone(key);
    const go = (m: DuelMove) => () => void send(m, seat);
    if (pile === "deck") {
      menu(at, board.piles.deck.name, [{ items: [
        { label: "Draw", icon: Hand, main: true, run: go({ do: "draw", n: 1 }) }, { label: "Look through it", icon: FolderOpen, run: () => { setShuffleAfter(true); void send({ do: "look", n: null }, seat); } }, { label: "Shuffle", icon: Shuffle, run: go({ do: "shuffle", pile: "deck" }) },
      ] }], <Amount max={Math.min(60, Math.max(1, count))} done={closePop} actions={[
        { label: "Draw them", icon: Hand, run: (n) => void send({ do: "draw", n }, seat) },
        { label: `Send to ${board.piles.grave.name}`, icon: Skull, run: (n) => void send({ do: "top", n, to: "grave", up: true }, seat) },
        { label: "Banish", icon: Ban, run: (n) => void send({ do: "top", n, to: "banished", up: true }, seat) },
        { label: "Banish face-down", icon: EyeOff, run: (n) => void send({ do: "top", n, to: "banished", up: false }, seat) },
        { label: "Look at them", icon: FolderOpen, run: (n) => { setShuffleAfter(false); void send({ do: "look", n }, seat); } },
        { label: "Show them", icon: Eye, run: (n) => void send({ do: "showTop", n }, seat) },
      ]} />);
    } else if (pile === "extra") {
      menu(at, board.piles.extra.name, [{ items: [
        { label: "Open", icon: FolderOpen, main: true, run: () => setOpen(key) }, ...(solo || !list.length ? [] : [{ label: "Show to opponent", icon: Eye, run: go({ do: "show", uids: list.map((c) => c.uid) }) }]),
      ] }], list.some((c) => !c.up) && <Amount max={list.filter((c) => !c.up).length} done={closePop} actions={[{ label: "Banish random, face-down", icon: EyeOff, run: (n) => void send({ do: "random", seat, pile: "extra", n, to: "banished", up: false }, seat) }]} />);
    } else {
      const uids = list.map((c) => c.uid);
      if (!uids.length) return;
      menu(at, "Your whole hand", [{ items: [
        { label: "Shuffle", icon: Shuffle, run: go({ do: "shuffle", pile: "hand" }) }, ...(solo ? [] : [{ label: "Show to opponent", icon: Eye, run: go({ do: "show", uids }) }]),
        { label: `Send all to ${board.piles.grave.name}`, icon: Skull, run: go({ do: "move", uids, to: "grave" }) }, { label: "Banish all", icon: Ban, run: go({ do: "move", uids, to: "banished" }) },
        { label: "Shuffle all into deck", icon: Shuffle, run: go({ do: "move", uids, to: "deck", at: "shuffle" }) },
      ] }], <Amount max={uids.length} done={closePop} actions={[{ label: "Discard at random", icon: Dices, run: (n) => void send({ do: "random", seat, pile: "hand", n, to: "grave" }, seat) }]} />);
    }
  }

  function pick(e: MouseEvent<HTMLElement>, key: string, card: SeenCard | null) {
    if (!picking?.fits(key, card)) return;
    setPickedAt(e.timeStamp);
    setPicking(null);
    picking.run(key, card);
  }
  function clickCard(e: MouseEvent<HTMLElement>, card: SeenCard, key: string, index: number) {
    if (picking) { pick(e, key, card); return; }
    if (e.detail > 1 && e.timeStamp - pickedAt < DOUBLE_MS) return;
    clearTimeout(menuTimer);
    if (e.detail === 2 && !ruled) { closePop(); if (ready && readKey(key).pile !== "deck") void send({ do: "target", uid: card.uid }); return; }
    look(card.id);
    const box = e.currentTarget.getBoundingClientRect();
    const show = () => (ruled ? clickRuled(box, card, key) : cardMenu(box, card, key, index));
    // On small screens the menu would cover the card and catch the second tap.
    if (window.innerWidth < 640 && !ruled) setMenuTimer(setTimeout(show, 250)); else show();
  }

  // --- Dragging ---
  const drag = (uid: number) => (e: DragEvent<HTMLElement>) => e.dataTransfer.setData("text/plain", String(uid));
  function drop(e: DragEvent<HTMLElement>, key: string) {
    e.preventDefault();
    const from = find(Number(e.dataTransfer.getData("text/plain")));
    if (!from || from.key === key || !mine(from.card) || ruled) return;
    const { card } = from;
    const at = e.currentTarget.getBoundingClientRect();
    const { pile, seat } = readKey(key);
    if (pile === "deck" && cardOf(card)?.zone !== "extra" && !card.token) { menu(at, `Put ${cardOf(card)?.name ?? "it"} in the deck`, [{ items: sendItems(card, from.key).filter((i) => /deck/.test(i.label)) }]); return; }
    if (pile) { void move(card, pile, pile === "extra" && cardOf(card)?.zone !== "extra" ? { up: true } : {}); return; }
    const options = seat === null || seat === card.by ? playsFor(card, from.key).filter(({ play }) => play.slots.includes(slotOf(key)!.kind) && (!play.onto || !free(key))) : [];
    if (options.length > 1) menu(at, cardOf(card)?.name ?? "Card", [{ items: options.map(({ play, index }, n) => ({ label: play.name, icon: PLAY_ICONS[play.icon], main: n === 0, run: () => place(card, from.key, play, index, key) })) }]);
    else if (options.length) place(card, from.key, options[0].play, options[0].index, key);
    else void move(card, key, { at: stacking(from.key, key) });
  }
  const dropProps = (key: string) => ({ onDragOver: (e: DragEvent<HTMLElement>) => e.preventDefault(), onDrop: (e: DragEvent<HTMLElement>) => drop(e, key) });

  // --- The board ---
  const at = (place: { col: number; row: number }) => ({ gridColumn: place.col + 1, gridRow: place.row + 1 });
  const locate = (key: string) => { const { seat, pile } = readKey(key); return placeOf(board, pile && pile !== "hand" ? board.piles[pile] : slotOf(key)!, seat === null ? me === 1 : seat !== me); };
  /** Cards in sight get their frame where they lie. */
  const framed = (key: string, uid: number) => { const { pile } = readKey(key); return pile ? pile === "hand" : zone(key).cards[0]?.uid === uid; };
  // Each plays once when it is first shown and stays invisible after that, so the last few can simply stay here.
  const effects = log.flatMap((entry) => (entry.n > since && entry.effect && "at" in entry.effect && (entry.effect.do === "target" ? !framed(entry.effect.at, entry.effect.uids[0]) : entry.effect.do !== "shuffle" || readKey(entry.effect.at).pile !== "hand") ? [{ entry, effect: entry.effect }] : [])).slice(-4);
  const targeted = new Map(log.flatMap(({ n, effect }) => (n > since && effect?.do === "target" ? effect.uids.map((uid) => [uid, n] as const) : [])));
  const okOf = (seat: Seat) => { const last = log.findLast((e) => e.by === seat && (e.effect?.do === "ok" || e.effect?.do === "thinking")); return last?.effect?.do === "ok" && last.n > since ? last.n : null; };

  /** Which links of the chain were activated here. */
  const links = (key: string) => table.chain?.map((link, i) => (link.at === key ? <span key={i} title={`Chain Link ${i + 1}`} className="pointer-events-none absolute -top-1.5 -left-1.5 z-10 grid size-7 place-items-center rounded-full border-2 border-panel bg-accent text-sm font-bold text-(--on-accent) shadow" style={{ marginLeft: `${table.chain!.slice(0, i).filter((x) => x.at === key).length * 1.1}rem` }}>{i + 1}</span> : null));

  function slotCell(key: string, name: string) {
    const [card, ...materials] = zone(key).cards;
    const zoneAt = zonePick(key);
    const fits = picking?.fits(key, card ?? null) ?? zoneAt >= 0;
    const shared = readKey(key).seat === null;
    return (
      <div
        key={key} style={at(locate(key))} {...dropProps(key)}
        className={`slot relative m-[2%] grid place-items-center rounded-lg border ${fits ? `border-2 border-accent ${picked.includes(zoneAt) ? "bg-accent/60" : "bg-accent/25"}` : card && shared ? (card.by === me ? "border-accent/70" : "border-danger/70") : "border-line bg-panel/50"}`}
      >
        {card ? (
          <FieldCard
            card={card} materials={materials} cards={cards} board={board} mine={card.by === me} stats={board.turns.includes(slotOf(key)!.kind)} target={targeted.get(card.uid)} mark={markOf(card.uid)}
            draggable={mine(card) && !ruled} onOpen={(e) => clickCard(e, card, key, 0)} onLook={() => look(card.id)} onDragStart={drag(card.uid)}
          />
        ) : fits ? <button className="size-full cursor-pointer rounded-lg text-xs text-accent" onClick={(e) => (zoneAt >= 0 ? choose(zoneAt) : pick(e, key, null))}>{name}</button>
          : <span aria-hidden className="px-1 text-center text-[0.6rem] leading-tight text-muted/60 max-sm:hidden">{name.replace(/ \d$/, "")}</span>}
        {links(key)}
      </div>
    );
  }
  function pileCell(seat: Seat, pile: Exclude<Pile, "hand">) {
    const key = keyOf(seat, pile);
    const { count, cards: list } = zone(key);
    const top = pile === "deck" ? null : list[0] ?? null;
    const showsTop = top && (pile === "grave" || pile === "banished" || top.up);
    const can = clickable && ask!.picks.some((p) => p.uid && p.zone === key);
    return (
      <div key={key} style={at(locate(key))} {...dropProps(key)} className={`slot relative m-[2%] grid place-items-center rounded-lg border ${can ? "border-2 border-accent bg-accent/25 shadow-[0_0_0.8rem_0.15rem_var(--color-accent)]" : "border-dashed border-line"}`}>
        <button data-pile={key} className="grid size-full cursor-pointer place-items-center disabled:cursor-default" aria-label={`${seat === me ? "Your" : "Opponent's"} ${pileName(pile)}, ${count} cards${can ? ", something can be done" : ""}`} onPointerEnter={() => { if (showsTop) look(top.id); }} onClick={(e) => (picking ? undefined : pileMenu(e.currentTarget.getBoundingClientRect(), seat, pile))}>
          {count > 0 && <span className="w-(--cw)" style={stack(count)}>{showsTop && top.id !== null && top.up ? <CardImage cardId={top.id} sizes={SMALL} /> : <Back />}</span>}
          {!count && <span className="px-1 text-center text-[0.6rem] leading-tight text-muted/60">{pileName(pile)}</span>}
        </button>
        {count > 0 && <span className="pointer-events-none absolute right-0 bottom-0 rounded bg-black/80 px-1 text-xs font-bold text-white tabular-nums">{count}</span>}
        {count > 0 && <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 mx-auto w-fit rounded bg-black/70 px-1 text-[0.6rem] text-white max-sm:hidden">{pileName(pile)}</span>}
        {links(key)}
      </div>
    );
  }
  function hand(seat: Seat) {
    const key = keyOf(seat, "hand");
    const { cards: list } = zone(key);
    const own = seats.includes(seat);
    return (
      <div className="flex w-full items-end gap-2" {...dropProps(key)}>
        {seat === me && own && !ruled && <button className="btn min-h-9! shrink-0 px-2.5!" title="Shuffle your hand" aria-label="Shuffle your hand" disabled={!ready || !list.length} onClick={() => send({ do: "shuffle", pile: "hand" })}><Shuffle /></button>}
        <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
        <ul aria-label={!plays ? `${names[seat]}'s hand` : seat === me ? "Your hand" : "Opponent's hand"} className={`flex min-w-0 justify-center gap-0.5 ${seat === me ? "h-[calc(var(--h)*1.1)]" : "h-[calc(var(--h)*0.6)]"}`}>
          {list.map((c, i) => (
            <li key={c.uid} style={{ "--from": `${((list.length - 1) / 2 - i) * 100}%` } as CSSProperties} className={`fx-deal relative min-w-0 last:shrink-0 hover:z-10 ${seat === me ? "w-[calc(var(--h)*0.755)] transition-transform hover:-translate-y-2" : "w-[calc(var(--h)*0.41)]"}`}>
              <HandCard
                card={c} cards={cards} target={targeted.get(c.uid)} mark={markOf(c.uid)} draggable={mine(c) && !ruled} className={seat === me ? "w-[calc(var(--h)*0.755)]" : "w-[calc(var(--h)*0.41)]"}
                onOpen={(e) => clickCard(e, c, key, i)} onLook={() => look(c.id)} onDragStart={drag(c.uid)}
              />
            </li>
          ))}
        </ul>
        {ruled ? null : own && list.length > 0 ? <button className="chip shrink-0" onClick={(e) => pileMenu(e.currentTarget.getBoundingClientRect(), seat, "hand")}>All {list.length}</button>
          : !own && list.length > 0 && plays && !over && <button className="chip shrink-0" title="Picks a random card in their hand" onClick={() => send({ do: "random", seat, pile: "hand", n: 1 })}><Dices />Random</button>}
        </div>
      </div>
    );
  }

  const waitsFor = ruled && !over && table.turn > 0 && table.asked !== null && !seats.includes(table.asked) ? table.asked : null;
  /** A chain began to resolve since this player last looked. */
  const resolved = ruled && !over ? log.findLast((e) => e.n > since && e.effect?.do === "resolve") : undefined;
  const newTurn = ruled && !playback ? log.findLast((e) => e.n > since && e.text.startsWith("starts turn")) : undefined;
  const Middle = ruled ? MovableBox : FixedBox;
  const names: [string, string] = [view.players[0].name, view.players[1]?.name ?? "Opponent"];
  const ready = plays && !over && table.turn > 0;
  const turnSeat = seats.includes(table.active) ? table.active : null;
  const player = (seat: Seat) => (table.alone && seat !== first ? null : (
    <PlayerBox
      key={seat} name={names[seat]} wins={view.players[seat]?.wins ?? 0} online={solo || (view.players[seat]?.online ?? false)} life={table.life[seat]} lifeName={board.lifeName}
      active={table.turn > 0 && table.active === seat} thinking={ruled ? table.asked === seat && !seats.includes(seat) : table.thinking[seat]} ok={okOf(seat)} showChange={ruled} canChange={ready && !ruled} onLife={(by) => void send({ do: "life", seat, by })}
    />
  ));
  const deckKey = seats.map((seat) => (table.looking[seat] ? keyOf(seat, "deck") : null)).find(Boolean);
  const windowKey = deckKey ?? open;
  const opened = windowKey ? readKey(windowKey) : null;
  const inWindow = !windowKey ? [] : opened!.pile ? zone(windowKey).cards : zone(windowKey).cards.slice(1);
  const closeWindow = () => { if (deckKey) void send({ do: "unlook", shuffle: shuffleAfter }, readKey(deckKey).seat!); else setOpen(null); };
  const tool = "btn min-h-9! px-2.5!";
  const turnButton = "btn-main min-h-8! lg:flex-col lg:gap-0.5! lg:px-0! lg:py-1.5! lg:text-xs lg:leading-tight";
  const signal = "inline-flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-xl text-lg font-semibold text-white hover:brightness-115 [&>svg]:size-6";

  return (
    <main
      ref={root} className={`${ruled ? "max-lg:overflow-x-clip " : ""}${playback ? "[--bar:6rem] [--strip:0rem]" : "[--bar:2rem] [--strip:3rem]"} relative grid gap-2 p-2 [--h:calc(var(--w)*1.35)] [--w:calc((100vw-1rem)/7)] [--cw:calc(min(var(--h),var(--w)*1.45)*0.645)] lg:h-dvh lg:grid-cols-[15rem_minmax(0,1fr)_19rem] lg:overflow-hidden lg:[--h:var(--w)] lg:[--w:min(calc((100dvh-var(--bar))/6.8),calc((100vw-37rem-var(--strip))/7))]`}
    >
      <h1 className="sr-only">Duel</h1>
      <div ref={layer} aria-hidden className="pointer-events-none absolute inset-0 z-20" />
      <aside className="flex min-h-0 flex-col gap-2 max-lg:order-1" aria-label="Card">
        <div className="flex items-center justify-between">
          {guest ? <span className="font-semibold">{playback ? "Replay" : "Watching"}</span> : <Link className="btn min-h-9!" href={playback ? "/duel?tab=history" : "/duel"}><ArrowLeft />{playback ? "History" : "Duels"}</Link>}
          <p className="flex min-w-0 flex-wrap items-center justify-center gap-x-1 text-sm tabular-nums wrap-anywhere lg:hidden">{!table.alone && <><Signal thinking={table.thinking[them]} ok={okOf(them)} />{names[them]} <b>{table.life[them]}</b>{ruled && <LifeChange life={table.life[them]} />} · </>}<Signal thinking={table.thinking[me]} ok={okOf(me)} />{names[me]} <b>{table.life[me]}</b>{ruled && <LifeChange life={table.life[me]} />}</p>
          <span className="flex gap-1"><button className="btn px-2.5!" title={muted ? "Turn sounds on" : "Turn sounds off"} aria-label="Sounds" aria-pressed={!muted} onClick={() => setMuted(!muted)}>{muted ? <VolumeX /> : <Volume2 />}</button><ThemeButton /></span></div>
        <div className="panel min-h-0 flex-1 overflow-y-auto p-2.5 text-sm max-lg:hidden">
          {looked ? <><CardImage cardId={looked.id} size="full" className="mx-auto mb-2 w-full max-w-52" />{relatedButton(looked)}<CardFacts card={looked} format={view.format} era={era} lit={lit} /></> : <p className="text-muted">Point at a card to read it.{plays && (ruled ? " Cards with a bright edge can be used now." : " Click it to play or move it, or drag it where it should go.")}</p>}
        </div>
      </aside>

      <div className="relative flex min-w-0 touch-manipulation flex-col items-center justify-between gap-1 max-lg:order-3 lg:pl-(--strip)">
        {effects.map(({ entry, effect, effect: { at } }) => readKey(at).pile === "hand" && <Declared key={entry.n} n={entry.n} kind={effect.do === "negated" ? "negated" : "effect"} card={entry.ids?.[0]} className={`absolute inset-x-0 h-[calc(var(--h)*1.1)] lg:left-(--strip) ${readKey(at).seat === me ? "bottom-[calc(var(--h)*0.25)]" : "top-[calc(var(--h)*0.3)]"}`} />)}
        {ruled && <Reveal key={playback?.since} entries={log.filter((e) => e.n > since && e.effect?.do === "show" && e.ids)} />}
        {!table.alone && hand(them)}
        <div className="duel-board relative grid grid-cols-[repeat(7,var(--w))] grid-rows-[repeat(5,var(--h))]">
          {([them, me] as const).flatMap((seat) => (table.alone && seat !== first ? [] : (["deck", "extra", "grave", "banished"] as const).map((pile) => pileCell(seat, pile))))}
          {slotKeys(board, me, true).map(({ key, slot }) => slotCell(key, slot.name))}
          {effects.map(({ entry, effect }) => (effect.do === "attack" ? <Strike key={entry.n} n={entry.n} board={board} from={locate(effect.at)} to={effect.to ? locate(effect.to) : { col: (board.columns - 1) / 2, row: entry.by === me ? -0.4 : board.rows - 0.6 }} />
            : effect.do === "shuffle" ? <Riffle key={entry.n} at={locate(effect.at)} />
              : readKey(effect.at).pile !== "hand" && <Declared key={entry.n} n={entry.n} kind={effect.do} card={effect.do !== "target" || readKey(effect.at).pile ? entry.ids?.[0] : undefined} style={at(locate(effect.at))} />))}
          {newTurn && !over && <p key={newTurn.n} aria-hidden className="fx-banner fx-fade pointer-events-none absolute inset-0 z-20 m-auto h-fit w-fit rounded-xl bg-black/75 px-6 py-3 text-2xl font-bold text-white">{plays && newTurn.by === me && !solo ? "Your turn" : `${names[newTurn.by]}'s turn`}</p>}
          {resolved && <p key={resolved.n} aria-hidden data-fx="resolve" className="fx-banner fx-title pointer-events-none absolute inset-0 z-50 m-auto h-fit w-fit rounded-xl bg-black/75 px-8 py-3 text-4xl font-bold text-white">Resolve!</p>}
          {(table.turn === 0 || !rolled) && !over && (
            <Middle label="Who goes first" className="grid max-w-[90%] gap-3 rounded-xl border border-accent bg-panel p-5 text-center shadow-2xl">
              {table.rolls && <DiceRoll rolls={table.rolls} names={names} order={[them, me]} onDone={() => setRolled(true)} />}
              {!rolled ? <p className="text-sm text-muted">The higher number chooses who goes first.</p> : seats.includes(table.chooser)
                ? <><p className="font-semibold">{solo ? "Do you want to go first?" : table.rolls ? "You rolled higher, so you choose who goes first." : "You choose who goes first."}</p><div className="flex justify-center gap-2"><button className="btn-main" onClick={() => send({ do: "first", first: true }, table.chooser)}>Go first</button><button className="btn" onClick={() => { void send({ do: "first", first: false }, table.chooser); if (solo && !table.alone && !ruled) sit(other(table.chooser)); }}>Go second</button></div></>
                : <p>{names[table.chooser]} is choosing who goes first.</p>}
            </Middle>
          )}
          {over && (
            <Middle label="Game over" className="grid gap-3 rounded-xl border border-accent bg-panel p-5 text-center shadow-2xl">
              <p className="text-xl font-semibold">{table.winner === null ? "It's a draw" : `${names[table.winner]} wins`}</p>
              {plays && <div className="flex justify-center gap-2"><button className="btn-main" onClick={() => act({ type: "again" })}><RotateCcw />{solo ? "Start again" : "Next game"}</button>{view.replay && <Link className="btn" href={`/replay/${view.replay}`}><Clapperboard />Replay</Link>}<Link className="btn" href="/duel">Leave</Link></div>}
            </Middle>
          )}
        </div>

        {playback?.controls}
        {/* On small screens the panel with the players is out of sight. */}
        {ruled && !playback && <p className="min-h-6 text-center text-sm font-medium lg:hidden">{waitsFor !== null ? `Waiting for ${names[waitsFor]}…` : ask?.kind === "turn" ? "Your move" : ""}</p>}
        {ask && onTable && ask.kind !== "turn" && <AskBar key={ask.n} {...reading} ask={ask} title={askTitle!} picked={picked} low={ask.picks.some((p) => p.zone === keyOf(them, "hand"))} onAnswer={(picks) => void answer(picks)} />}
        {picking && (
          // On large screens it lies over the hand, where nothing has to be chosen, so the board doesn't move.
          <div role="status" className="flex min-h-10 flex-wrap items-center justify-center gap-2 rounded-lg border border-accent bg-panel px-3 py-1 text-sm lg:absolute lg:bottom-2 lg:left-(--strip) lg:right-0 lg:z-30 lg:mx-auto lg:w-fit lg:shadow-2xl"><b>{picking.prompt}</b>
            <button className="btn min-h-8!" onClick={() => setPicking(null)}><X />Cancel</button>
          </div>
        )}
        {!playback && (
          <div role="group" aria-label="Turn" className={`flex min-h-10 w-full flex-wrap items-center justify-center gap-1 lg:absolute lg:inset-y-0 lg:left-0 lg:w-11 lg:flex-col lg:flex-nowrap lg:items-stretch lg:gap-1.5 ${picking ? "max-lg:hidden" : ""}`}>
            <span className="text-center text-sm text-muted tabular-nums max-lg:mr-1 lg:text-xs">Turn <span className="lg:block lg:text-lg lg:leading-tight lg:font-semibold lg:text-ink">{table.turn}</span></span>
            {board.phases.map((p, i) => <button key={p.short} className="chip min-h-8! px-2.5! disabled:aria-pressed:opacity-100 lg:min-h-10! lg:justify-center lg:px-0!" title={p.name} aria-label={p.name} aria-pressed={table.phase === i && table.turn > 0 && table.started} disabled={ruled ? turnPick((x) => x.phase === i) < 0 : !ready || turnSeat === null} onClick={() => (ruled ? choose(turnPick((x) => x.phase === i)) : send({ do: "phase", phase: i }, turnSeat!))}>{p.short}</button>)}
            {ruled ? <button className={turnButton} disabled={turnPick((p) => Boolean(p.end)) < 0} onClick={() => choose(turnPick((p) => Boolean(p.end)))}><StepForward />End turn</button>
              : turnSeat !== null && table.turn > 0 && !table.started ? <button className={turnButton} disabled={!ready} onClick={() => send({ do: "start" }, turnSeat)}><Play />Start turn</button>
              : <button className={turnButton} disabled={!ready || turnSeat === null} onClick={() => { const next = table.alone ? turnSeat! : other(turnSeat!); void send({ do: "end" }, turnSeat!); if (solo) sit(next); }}><StepForward />End turn</button>}
          </div>
        )}
        {hand(me)}
      </div>

      <aside className="flex min-h-0 flex-col gap-2 max-lg:order-4" aria-label="Players and log">
        <p role="status" className="text-sm text-danger empty:hidden">{status}</p>
        {player(them)}
        {player(me)}
        {(table.chain?.length ?? 0) > 0 && <section aria-label="Chain" className="panel max-h-48 shrink-0 overflow-y-auto p-2"><h2 className="mb-1 text-xs font-semibold text-muted">Chain. The last effect resolves first</h2><Chain chain={table.chain!} nameOf={nameOf} cards={cards} names={names} onLook={look} /></section>}
        {ruled && ready && (
          <label className="flex items-center justify-between gap-2 text-sm">Ask me to respond
            <select className="field min-h-9! py-0!" value={view.respond} onChange={(e) => act({ type: "respond", respond: e.target.value as (typeof RESPOND)[number] })}>{RESPOND.map((r) => <option key={r} value={r}>{RESPOND_NAMES[r]}</option>)}</select>
          </label>
        )}
        {ruled && ready && table.quiet && <p className="flex items-center justify-between gap-2 text-sm text-muted">You aren&apos;t asked again this turn.<button className="chip" onClick={() => act({ type: "respond", respond: view.respond })}><Bell />Ask me again</button></p>}
        {waitsFor !== null && <p role="status" className="text-sm font-medium max-lg:hidden">Waiting for {names[waitsFor]}…</p>}
        {ready && !solo && !ruled && (
          <div className="grid grid-cols-2 gap-2">
            <button className={`${signal} bg-[#8a5a00] aria-pressed:ring-3 aria-pressed:ring-[#ffc53d]`} aria-pressed={table.thinking[me]} onClick={() => send({ do: "thinking", on: !table.thinking[me] })}><Hourglass />Thinking</button>
            <button className={`${signal} bg-[#1a7f3c]`} onClick={() => send({ do: "ok" })}><ThumbsUp />OK</button>
          </div>
        )}
        {ready && (
          <div className="flex flex-wrap gap-1 text-sm">
            {!ruled && <><button className={tool} title="Roll a die" aria-label="Roll a die" onClick={() => send({ do: "roll", what: "die" })}><Dices /></button>
            <button className={tool} title="Flip a coin" aria-label="Flip a coin" onClick={() => send({ do: "roll", what: "coin" })}><Coins /></button>
            <button className={tool} title="Put a token into play" aria-label="Token" onClick={(e) => popup(e.currentTarget.getBoundingClientRect(), "Token", <TokenForm tokens={tokens} board={board} onPut={(token) => {
              closePop();
              setPicking({ prompt: "Choose a zone for the token, on either side", fits: (key, c) => c === null && board.turns.includes(slotOf(key)!.kind), run: (to) => void send({ do: "token", to, ...token }) });
            }} />)}><SquarePlus /></button></>}
            {solo && !table.alone && <button className={tool} onClick={() => { sit(them); setPicking(null); }}><Shuffle />Switch sides</button>}
            {solo ? <button className={tool} onClick={() => window.confirm("Start again with new hands?") && act({ type: "again" })}><RotateCcw />Restart</button>
              : <button className={tool} onClick={() => window.confirm("Give up this game?") && send({ do: "concede" })}><Flag />Give up</button>}
          </div>
        )}
        {view.watch && <CopyLink path={`/watch/${view.watch}`} label="Copy watch link" className="btn min-h-9! justify-self-start text-sm" />}
        {playback?.actions}
        {!plays && !playback && <p className="text-sm text-muted">You&apos;re watching. Hands and face-down cards stay hidden.</p>}
        <Log newAfter={ruled && !playback && plays ? decidedAt : undefined} log={rolled ? log : [] /* it would give the numbers away */} names={names} cards={cards} canTalk={plays} onLook={look} onSay={(text) => void send({ do: "say", text })} />
      </aside>

      {windowKey && opened && (
        <PileWindow
          key={windowKey} floating={ruled} markOf={markOf} hidden={picking !== null} cards={cards} list={inWindow} unseen={opened.pile === "extra" ? zone(windowKey).count - inWindow.length : 0} canDrag={ready && !ruled} onClose={closeWindow}
          title={opened.pile ? `${plays && opened.seat === me ? "Your" : `${names[opened.seat!]}'s`} ${pileName(opened.pile)}` : "Materials"}
          onOpen={(e, card) => clickCard(e, card, windowKey, zone(windowKey).cards.findIndex((c) => c.uid === card.uid))} onLook={look} onDrag={(e, card) => drag(card.uid)(e)}
        >
          {deckKey && <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-accent" checked={shuffleAfter} onChange={(e) => setShuffleAfter(e.target.checked)} />Shuffle when I close it</label>}
          {(opened.pile === "grave" || opened.pile === "banished") && ready && !ruled && seats.includes(opened.seat!) && inWindow.length > 0 && (
            <>
              {opened.pile === "grave" && <button className="btn min-h-8!" onClick={() => send({ do: "move", uids: inWindow.map((c) => c.uid), to: "banished" }, opened.seat!)}><Ban />Banish all</button>}
              <button className="btn min-h-8!" onClick={() => send({ do: "move", uids: inWindow.map((c) => c.uid), to: "deck", at: "shuffle" }, opened.seat!)}><Shuffle />Shuffle all into deck</button>
            </>
          )}
        </PileWindow>
      )}
      {related && (
        <RelatedWindow
          key={related.id} floating={ruled} card={related} format={view.format} onClose={() => setRelated(null)} onLook={setLooked}
          onOpen={(e, card) => { setLooked(card); if (window.innerWidth < 1024) popup(e.currentTarget.getBoundingClientRect(), card.name, read(card, true)); }}
        />
      )}
      {ask && !onTable && <Asking key={ask.n} {...reading} late={Boolean(resolved && resolved.n > decidedAt)} ask={ask} me={me} title={askTitle!} placeName={placeName} picked={picked} onPick={choose} onAnswer={(picks, name) => void answer(picks, name)} onQuiet={() => void answer([], undefined, true)} onPoint={setHot} noteOf={noteOf} reads={reads} />}
      {table.shown && table.shown.n !== closedShow && !solo && !ruled && !picking && (
        <Shown
          key={table.shown.n}
          title={seats.includes(table.shown.by) ? "You are showing" : `${names[table.shown.by]} shows${plays ? " you" : ""}`} ids={table.shown.ids} cards={cards} canPoint={ready && !seats.includes(table.shown.by)}
          onPoint={(index) => void send({ do: "point", shown: table.shown!.n, index })} onLook={look} onClose={() => setClosedShow(table.shown!.n)}
        />
      )}
      {pop && <Popup key={pop.n} at={pop.at} title={pop.title} onClose={() => { setPop((p) => (p?.n === pop.n ? null : p)); setHot(null); }}>{pop.node}</Popup>}
    </main>
  );
}
