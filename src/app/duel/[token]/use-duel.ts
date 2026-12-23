"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sendDuelAction } from "@/components/duel-action";
import type { Cards } from "@/core/deck-rules";
import type { SeenEntry } from "@/core/duel-rules";
import type { DuelAction, DuelUpdate, RoomView } from "@/core/duels";

const POLL_MS = 1000;
const SLOW_MS = 3000;
const FORGOTTEN_MS = 30 * 60_000;
const MAX_HAVE = 300; // keeps the address short; cards left out are only sent again

/** The duel as the server last sent it, with every line of the log so far. */
export interface LiveDuel { view: RoomView; cards: Cards; log: SeenEntry[] }

/** With `watching`, the token is the one for watching. */
export function useDuel(token: string, watching = false) {
  const [duel, setDuel] = useState<LiveDuel | "gone" | null>(null);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<LiveDuel | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const query = useCallback(() => {
    const now = latest.current;
    return new URLSearchParams({ known: now?.view.key ?? "", after: String(now?.log.at(-1)?.n ?? 0), have: Object.keys(now?.cards ?? {}).slice(-MAX_HAVE).join(), ...(watching && { watch: "1" }) });
  }, [watching]);
  const take = useCallback(({ view, cards }: DuelUpdate) => {
    const old = latest.current;
    if (old && view.version < old.view.version) return; // an older answer that took longer
    const start = view.table?.start ?? 0;
    const kept = (old?.log ?? []).filter((entry) => entry.n > start);
    const last = kept.at(-1)?.n ?? 0;
    latest.current = { view, cards: { ...old?.cards, ...cards }, log: view.table ? [...kept, ...view.table.log.filter((entry) => entry.n > last)] : [] };
    setDuel(latest.current);
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastSeen = performance.now();
    let asking = false;
    async function ask() {
      if (asking) return;
      clearTimeout(timer);
      asking = true;
      try {
        const res = await fetch(`/api/duels/${token}?${query()}`, { signal: abort.signal });
        if (res.status === 404) { setDuel("gone"); return; }
        if (!res.ok) throw new Error(`The server answered ${res.status}`);
        if (res.status === 200) take(await res.json());
        setConnected(true);
      } catch {
        if (abort.signal.aborted) return;
        setConnected(false);
      } finally {
        asking = false;
      }
      if (document.visibilityState === "visible") lastSeen = performance.now();
      // A tab nobody looks at for long stops asking, so it doesn't keep a hosted database awake for days.
      const view = latest.current?.view;
      if (!abort.signal.aborted && performance.now() - lastSeen < FORGOTTEN_MS) timer = setTimeout(ask, view && (watching || !view.solo) && view.players.length > 1 && view.status !== "over" ? POLL_MS : SLOW_MS);
    }
    void ask();
    const onVisible = () => { if (document.visibilityState === "visible") void ask(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { abort.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [token, watching, query, take]);

  /** One at a time, in the order they were clicked. The answer is the new table. */
  const act = useCallback((action: DuelAction) => {
    const sent = queue.current.then(async () => {
      const result = await sendDuelAction(token, action, query().toString());
      setError(typeof result === "string" ? result : null);
      if (result && typeof result !== "string") take(result);
      if (action.type === "close" && result === null) setDuel("gone");
      return typeof result !== "string";
    });
    queue.current = sent;
    return sent;
  }, [token, query, take]);

  return { duel, connected, error, act };
}
export type Act = ReturnType<typeof useDuel>["act"];
