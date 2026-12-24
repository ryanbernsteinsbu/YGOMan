import { duelView, type DuelState, readKey, type SeenEntry, type TableView } from "./duel-rules";

// A replay is the table at the start and what each move changed about it. Runs in the browser too, so no database here.

type Zone = TableView["zones"][string];
/** What one move changed. A zone that is null became empty. `log` holds only the new lines. */
export type Step = Partial<Omit<TableView, "zones">> & { zones?: Record<string, Zone | null> };

/** The table as everyone sees it afterwards: both hands and face-down cards are open, but what is left in the decks and extra decks stays hidden. */
export function replayView(s: DuelState, after = s.logged): TableView {
  const view = duelView(s, [0, 1], after);
  const zones = Object.fromEntries(Object.entries(view.zones).map(([key, zone]) => {
    const { pile } = readKey(key);
    return [key, pile === "deck" || pile === "extra" ? { ...zone, cards: zone.cards.filter((card) => card.up) } : zone];
  }));
  return { ...view, zones, looking: [null, null], ask: null, asked: null, quiet: undefined };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What changed from one state to the next, or null if nobody could see a difference. */
export function stepBetween(before: DuelState, after: DuelState): Step | null {
  const [old, now] = [replayView(before), replayView(after, before.logged)];
  const zones = [...new Set([...Object.keys(old.zones), ...Object.keys(now.zones)])].filter((key) => !same(old.zones[key], now.zones[key]));
  const fields = (Object.keys(now) as (keyof TableView)[]).filter((key) => key !== "zones" && !same(old[key], now[key]));
  if (!zones.length && !fields.length) return null;
  return { ...Object.fromEntries(fields.map((key) => [key, now[key]])), ...(zones.length && { zones: Object.fromEntries(zones.map((key) => [key, now.zones[key] ?? null])) }) };
}

/** The table at the start and after every step, and the whole log. Each table's `log` is empty; `lines` says how much of the log it has. */
export function framesOf(first: TableView, steps: Step[]) {
  const log: SeenEntry[] = [...first.log];
  const frames = [{ table: { ...first, log: [] as SeenEntry[] }, lines: log.length }];
  for (const { zones, log: added, ...changed } of steps) {
    const old = frames.at(-1)!.table;
    if (added) log.push(...added);
    const next = Object.fromEntries(Object.entries({ ...old.zones, ...zones }).filter((entry): entry is [string, Zone] => entry[1] !== null));
    frames.push({ table: { ...old, ...changed, zones: next }, lines: log.length });
  }
  return { frames, log };
}
