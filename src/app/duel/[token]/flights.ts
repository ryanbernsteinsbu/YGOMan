import { readKey, type SeenCard, type TableView } from "@/core/duel-rules";

type Zones = TableView["zones"];
export interface Flight { uid: number; id: number | null; from: string; to: string }

const HIDDEN = ["0:deck", "1:deck", "0:extra", "1:extra"];

/**
 * Which cards changed place between two tables. Cards that come out of a pile nobody sees into, or go into one,
 * are matched with the pile that got smaller or bigger.
 */
export function flightsBetween(before: Zones, after: Zones): Flight[] {
  const placed = (zones: Zones) => new Map(Object.entries(zones).flatMap(([key, zone]) => zone.cards.map((card) => [card.uid, { key, card }] as const)));
  const [old, now] = [placed(before), placed(after)];
  const grown = new Map(HIDDEN.map((key) => [key, (after[key]?.count ?? 0) - (before[key]?.count ?? 0)]));
  const count = (key: string, by: number) => { if (grown.has(key)) grown.set(key, grown.get(key)! + by); };
  const flights: Flight[] = [];
  for (const [uid, { key, card }] of now) {
    const from = old.get(uid)?.key;
    if (from === undefined || from === key) continue;
    count(from, 1); count(key, -1);
    flights.push({ uid, id: card.id, from, to: key });
  }
  /** The pile that is still missing a card (-1) or has one too many (1), on the card's own side if possible. */
  const pileFor = (card: SeenCard, sign: 1 | -1) => {
    const keys = HIDDEN.filter((key) => grown.get(key)! * sign > 0);
    const key = keys.find((k) => readKey(k).seat === card.by) ?? keys[0];
    if (key) count(key, -sign);
    return key;
  };
  for (const [uid, { key, card }] of now) {
    const from = old.has(uid) || HIDDEN.includes(key) ? undefined : pileFor(card, -1);
    if (from) flights.push({ uid, id: card.id, from, to: key });
  }
  for (const [uid, { key, card }] of old) {
    const to = now.has(uid) || HIDDEN.includes(key) || card.token ? undefined : pileFor(card, 1);
    if (to) flights.push({ uid, id: card.id, from: key, to });
  }
  return flights;
}
