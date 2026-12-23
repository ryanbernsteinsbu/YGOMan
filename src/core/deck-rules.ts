import type { CardIcon, DeckSettings, FormatRule } from "../games/types";

// Runs in the browser and on the server, so this file must not import the database.

/** A drafted deck is an ordinary deck that came out of a cube, so no banlist applies to it. */
export type DeckKind = "deck" | "cube" | "drafted";

export interface DeckDoc {
  format: string;
  pointCap: number;
  /** Card ids by zone, in order, one per copy. */
  zones: Record<string, number[]>;
  /** By card id. */
  flags: Record<string, string[]>;
  /** Drafted decks only: the smallest main deck their draft allowed. */
  mainMin?: number;
}

export const MAX_ZONE = 1000;

/** What the deckbuilder does for each kind of deck. */
export function settingsFor(kind: DeckKind, game: DeckSettings, doc: DeckDoc): DeckSettings {
  if (kind === "deck") return game;
  const cube = kind === "cube";
  return {
    ...game, kind,
    // The format still chooses which cards there are and which version of their text.
    formats: game.formats.map(({ id, name }) => ({ id, name })),
    zones: game.zones.map((z, i) => ({
      ...z,
      name: !z.any ? z.name : cube ? "Free for every player" : "Not used",
      min: cube ? 0 : i ? z.min : doc.mainMin ?? z.min,
      max: cube || z.any ? MAX_ZONE : z.max,
    })),
    handSize: cube ? 0 : game.handSize,
  };
}

export interface DeckCard {
  id: number;
  name: string;
  typeLine: string;
  stats: { label: string; value: string }[];
  text: string;
  icons: CardIcon[];
  suggestedFlags: string[];
  price: number | null;
  copyKey: string;
  /** Its home zone, or null if it can't be in a deck. */
  zone: string | null;
  group: string | null;
  part: string | null;
  formats: Record<string, FormatRule>;
  /** What the card counts as for each of the game's traits. A trait that can't apply to it is left out. */
  traits: Record<string, string[]>;
  /** Values of the game's range filters, for sorting. */
  values: Record<string, number | null>;
}
export type Cards = Record<number, DeckCard>;

export const emptyDeck = (game: DeckSettings): DeckDoc => ({
  format: game.formats[0].id,
  pointCap: 0,
  zones: Object.fromEntries(game.zones.map((z) => [z.id, []])),
  flags: {},
});

const zoneIds = (doc: DeckDoc, zone: string) => doc.zones[zone] ?? [];
export const allIds = (doc: DeckDoc) => Object.values(doc.zones).flat();
/** The cards someone needs to play this. What a drafted deck doesn't use is left out. */
export const usedIds = (kind: DeckKind, game: DeckSettings, doc: DeckDoc) =>
  kind === "drafted" ? game.zones.flatMap((z) => (z.any ? [] : zoneIds(doc, z.id))) : allIds(doc);
export const formatOf = (doc: DeckDoc, game: DeckSettings) => game.formats.find((f) => f.id === doc.format) ?? game.formats[0];

export const copies = (doc: DeckDoc, cards: Cards, copyKey: string) =>
  allIds(doc).filter((id) => cards[id].copyKey === copyKey).length;

export const totalPoints = (doc: DeckDoc, cards: Cards) =>
  allIds(doc).reduce((sum, id) => sum + (cards[id].formats[doc.format]?.points ?? 0), 0);

/** What every card in the deck costs at its cheapest, and how many copies have no known price. */
export function totalPrice(doc: DeckDoc, cards: Cards) {
  const prices = allIds(doc).map((id) => cards[id].price);
  return { cost: prices.reduce<number>((total, p) => total + (p ?? 0), 0), unknown: prices.filter((p) => p === null).length };
}

export interface FlagStat { flag: string; count: number; share: number; drawn: number }

/** For each flag, most common first: its share of these cards, and how many a hand has on average. */
export function flagStats(ids: number[], flags: DeckDoc["flags"], handSize: number): FlagStat[] {
  const counts = new Map<string, number>();
  for (const id of ids) for (const f of flags[id] ?? []) counts.set(f, (counts.get(f) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])
    .map(([flag, count]) => ({ flag, count, share: count / ids.length, drawn: (count / ids.length) * Math.min(handSize, ids.length) }));
}

const COLORS = 8;

/**
 * Counts one trait over cards in the order they were picked, most common first. The 8 biggest get a colour slot,
 * and keep it for as long as they stay among the 8, so colours don't jump around while you draft.
 */
export function countTraits(ids: number[], cards: Cards, trait: string) {
  const counts = new Map<string, number>();
  const slots = new Map<string, number>();
  const ranked = () => [...counts].sort((a, b) => b[1] - a[1]);
  let of = 0;
  for (const id of ids) {
    const names = cards[id]?.traits[trait];
    if (!names) continue;
    of++;
    for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
    const top = ranked().slice(0, COLORS).map(([n]) => n);
    for (const n of slots.keys()) if (!top.includes(n)) slots.delete(n);
    for (const n of top) {
      if (slots.has(n)) continue;
      const taken = new Set(slots.values());
      slots.set(n, Array.from({ length: COLORS }, (_, i) => i).find((i) => !taken.has(i))!);
    }
  }
  return { of, values: ranked().map(([name, count]) => ({ name, count, slot: slots.get(name) ?? null })) };
}

const sum = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Why a card already in the deck can't move to a zone, or null if it can. */
export function whyNotMove(doc: DeckDoc, game: DeckSettings, card: DeckCard, zoneId: string): string | null {
  const zone = game.zones.find((z) => z.id === zoneId)!;
  if (!zone.any && card.zone !== zone.id) return `${card.name} can't go in the ${zone.name.toLowerCase()}.`;
  if (zoneIds(doc, zoneId).length >= zone.max) return `The ${zone.name.toLowerCase()} is full at ${sum(zone.max, "card")}.`;
  return null;
}

/** Why one more copy can't be added, or null if it can. Points never block; they only warn. */
export function whyNotAdd(doc: DeckDoc, cards: Cards, game: DeckSettings, card: DeckCard, zoneId: string): string | null {
  if (game.kind) return whyNotMove(doc, game, card, zoneId);
  const format = formatOf(doc, game).name;
  const rule = card.formats[doc.format];
  if (!rule) return `${card.name} isn't allowed in ${format}.`;
  if (rule.limit === 0) return `${card.name} is forbidden in ${format}.`;
  if (copies(doc, cards, card.copyKey) >= rule.limit) return `${format} allows ${rule.limit} of ${card.name}, and you have ${rule.limit} already.`;
  return whyNotMove(doc, game, card, zoneId);
}

/** Everything wrong with a deck. `cards` and `zones` are what to mark in red. */
export function findProblems(doc: DeckDoc, cards: Cards, game: DeckSettings) {
  const format = formatOf(doc, game);
  const messages: string[] = [];
  const badCards = new Set<number>();
  const badZones = new Set<string>();
  for (const id of game.kind ? [] : new Set(allIds(doc))) {
    const card = cards[id];
    const rule = card.formats[doc.format];
    const n = copies(doc, cards, card.copyKey);
    if (rule && n <= rule.limit) continue;
    badCards.add(id);
    messages.push(!rule ? `${card.name} isn't allowed in ${format.name}.`
      : rule.limit === 0 ? `${card.name} is forbidden.` : `${card.name}: ${n} copies, but only ${rule.limit} allowed.`);
  }
  for (const zone of game.zones) {
    const n = zoneIds(doc, zone.id).length;
    if (n >= zone.min && n <= zone.max) continue;
    badZones.add(zone.id);
    messages.push(`${zone.name} has ${sum(n, "card")}. It needs ${n < zone.min ? `at least ${zone.min}` : `at most ${zone.max}`}.`);
  }
  const points = totalPoints(doc, cards);
  if (format.pointCap !== undefined && points > doc.pointCap) messages.push(`${sum(points, "point")}, over the cap of ${doc.pointCap}.`);
  return { messages, badCards, badZones };
}

// --- Changes. Each returns a new deck, which is what makes undo simple. ---

const withZone = (doc: DeckDoc, zone: string, ids: number[]): DeckDoc => ({ ...doc, zones: { ...doc.zones, [zone]: ids } });

export const addAt = (doc: DeckDoc, id: number, zone: string, index = zoneIds(doc, zone).length) =>
  withZone(doc, zone, zoneIds(doc, zone).toSpliced(index, 0, id));

export interface Place { zone: string; index: number }
export const removeAt = (doc: DeckDoc, { zone, index }: Place) => withZone(doc, zone, zoneIds(doc, zone).toSpliced(index, 1));

export function move(doc: DeckDoc, from: Place, to: Place): DeckDoc {
  const id = zoneIds(doc, from.zone)[from.index];
  // Taking the card out shifts everything after it one place left.
  const index = from.zone === to.zone && from.index < to.index ? to.index - 1 : to.index;
  return addAt(removeAt(doc, from), id, to.zone, index);
}

export const setFlags = (doc: DeckDoc, id: number, flags: string[]): DeckDoc => ({ ...doc, flags: { ...doc.flags, [id]: flags } });

/** Flags every card that has no flags yet with the game's guesses. Flags people chose stay as they are. */
export function addSuggestedFlags(doc: DeckDoc, cards: Cards) {
  const added = [...new Set(allIds(doc))].filter((id) => !doc.flags[id]?.length && cards[id].suggestedFlags.length);
  if (!added.length) return { doc, added: 0 };
  return { doc: { ...doc, flags: { ...doc.flags, ...Object.fromEntries(added.map((id) => [id, cards[id].suggestedFlags])) } }, added: added.length };
}

/** Moves the deck to another format, exchanging cards for the version that format plays. */
export const switchFormat = (doc: DeckDoc, game: DeckSettings, format: string, swaps: Record<number, number>): DeckDoc => ({
  ...doc,
  format,
  pointCap: game.formats.find((f) => f.id === format)?.pointCap ?? 0,
  zones: Object.fromEntries(Object.entries(doc.zones).map(([zone, ids]) => [zone, ids.map((id) => swaps[id] ?? id)])),
  flags: Object.fromEntries(Object.entries(doc.flags).map(([id, flags]) => [swaps[Number(id)] ?? id, flags])),
});

/** `by` is "type", "name", "points", or one of the game's range filters. */
export function sortDeck(doc: DeckDoc, cards: Cards, game: DeckSettings, by: string): DeckDoc {
  const group = (c: DeckCard) => { const i = game.groups.findIndex((g) => g.id === c.group); return i < 0 ? game.groups.length : i; };
  const high = (c: DeckCard) => (by === "points" ? c.formats[doc.format]?.points : c.values[by]) ?? -1;
  const compare = (a: DeckCard, b: DeckCard) =>
    (by === "type" ? group(a) - group(b) || (a.part ?? "").localeCompare(b.part ?? "") : by === "name" ? 0 : high(b) - high(a))
    || a.name.localeCompare(b.name) || a.id - b.id;
  return { ...doc, zones: Object.fromEntries(Object.entries(doc.zones).map(([zone, ids]) => [zone, ids.toSorted((a, b) => compare(cards[a], cards[b]))])) };
}

export function drawHand(ids: number[], size: number, random = Math.random): number[] {
  const pile = [...ids];
  return Array.from({ length: Math.min(size, pile.length) }, () => pile.splice(Math.floor(random() * pile.length), 1)[0]);
}

/**
 * Turns one of a card's tags on or off in the search. Turning it on drops chosen tags that no
 * card has together with it, so picking Synchro while Link is on switches to Synchro.
 */
export function toggleTag(chosen: string[], tag: string, combos: string[][]): string[] {
  if (chosen.includes(tag)) return chosen.filter((t) => t !== tag);
  const kept = [tag];
  for (const t of chosen.toReversed()) {
    if (combos.some((combo) => [...kept, t].every((x) => combo.includes(x)))) kept.push(t);
  }
  return [...chosen.filter((t) => kept.includes(t)), tag];
}

// --- Undo ---

export interface History<T> { past: T[]; now: T; future: T[] }
const MAX_STEPS = 300;

export const start = <T>(now: T): History<T> => ({ past: [], now, future: [] });
export const change = <T>(h: History<T>, next: T): History<T> =>
  next === h.now ? h : { past: [...h.past.slice(-MAX_STEPS + 1), h.now], now: next, future: [] };
export const undo = <T>(h: History<T>): History<T> =>
  h.past.length ? { past: h.past.slice(0, -1), now: h.past.at(-1)!, future: [h.now, ...h.future] } : h;
export const redo = <T>(h: History<T>): History<T> =>
  h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) } : h;
