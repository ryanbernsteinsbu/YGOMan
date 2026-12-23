import { db } from "@/db";
import { tick } from "./drafts";

// shortcut: who is connected and when time runs out are kept in this process's memory. Use Postgres LISTEN/NOTIFY if the app ever runs as several processes.
interface Listener { ids: string[]; send: () => void }
const store = globalThis as { drafts?: { listeners: Map<string, Set<Listener>>; timers: Map<string, NodeJS.Timeout> } };
const live = (store.drafts ??= { listeners: new Map(), timers: new Map() }); // Next builds each route on its own, and they must share this

/** Time for a pick sent in the last moment to arrive. */
const GRACE_MS = 500;

/** Sends everyone in a draft its new state. */
export function announce(token: string) {
  for (const listener of live.listeners.get(token) ?? []) listener.send();
}

export const onlineIds = (token: string) => new Set([...live.listeners.get(token) ?? []].flatMap((l) => l.ids));

export function listen(token: string, listener: Listener) {
  const all = live.listeners.get(token) ?? new Set();
  live.listeners.set(token, all.add(listener));
  announce(token);
  return () => {
    all.delete(listener);
    if (!all.size) live.listeners.delete(token);
    announce(token);
  };
}

/** Picks for people whose time is up, now and whenever the next deadline passes. Call it after every change. */
export async function watchClock(token: string) {
  const { changed, next } = await tick(db, token);
  if (changed) announce(token);
  clearTimeout(live.timers.get(token));
  live.timers.delete(token);
  if (next === null) return;
  live.timers.set(token, setTimeout(() => {
    watchClock(token).catch((error) => {
      console.error("Draft timer failed:", error);
      live.timers.set(token, setTimeout(() => void watchClock(token).catch(console.error), 5000));
    });
  }, Math.max(0, next - Date.now()) + GRACE_MS));
}
