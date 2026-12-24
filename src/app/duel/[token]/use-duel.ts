"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isAttended } from "@/components/attended";
import { sendDuelAction } from "@/components/duel-action";
import type { Cards } from "@/core/deck-rules";
import type { SeenEntry } from "@/core/duel-rules";
import type { DuelAction, DuelUpdate, RoomView } from "@/core/duels";

/** How soon to ask again, by how long nothing has changed. After the last one only once someone uses the page again. */
const PACE = [[20_000, 1000], [60_000, 2000], [180_000, 3000], [30 * 60_000, 5000]] as const;
const LAST_PACE_MS = 5000;
const WAITS_FOR_ME_MS = 10_000;
const MAX_HAVE = 300; // keeps the address short; cards left out are only sent again

/** The duel as the server last sent it, with every line of the log so far. */
export interface LiveDuel { view: RoomView; cards: Cards; log: SeenEntry[] }

/** Then hardly anything can change: the duel waits for this player, or nobody else plays in it. */
const waitsForMe = ({ solo, seats, table }: RoomView) => (solo && seats.length > 0) || (table !== null && table.asked !== null && seats.includes(table.asked));

/** With `watching`, the token is the one for watching. */
export function useDuel(token: string, watching = false) {
  const [duel, setDuel] = useState<LiveDuel | "gone" | null>(null);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<LiveDuel | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const changed = useRef(0);
  const askNow = useRef(() => {});
  const plan = useRef(() => {});

  const query = useCallback(() => {
    const now = latest.current;
    return new URLSearchParams({ known: now?.view.key ?? "", after: String(now?.log.at(-1)?.n ?? 0), have: Object.keys(now?.cards ?? {}).slice(-MAX_HAVE).join(), ...(watching && { watch: "1" }) });
  }, [watching]);
  const take = useCallback(({ view, cards }: DuelUpdate) => {
    const old = latest.current;
    changed.current = performance.now();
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
    let asking = false;
    changed.current = performance.now();
    async function ask() {
      if (asking) return;
      clearTimeout(timer);
      timer = undefined;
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
      plan.current();
    }
    plan.current = () => {
      clearTimeout(timer);
      timer = undefined;
      // Every question costs the hosted app something, so pages nobody looks at don't ask at all.
      if (abort.signal.aborted || document.visibilityState !== "visible") return;
      const still = performance.now() - changed.current;
      const wait = PACE.find(([until]) => still < until)?.[1] ?? (isAttended(30) ? LAST_PACE_MS : null);
      const view = latest.current?.view;
      if (wait !== null) timer = setTimeout(ask, view && !watching && waitsForMe(view) ? WAITS_FOR_ME_MS : wait);
    };
    askNow.current = () => void ask();
    void ask();
    const wake = () => { if (timer === undefined && document.visibilityState === "visible") void ask(); };
    const onVisible = () => { if (document.visibilityState === "visible") void ask(); };
    document.addEventListener("visibilitychange", onVisible);
    for (const event of ["pointermove", "keydown"]) window.addEventListener(event, wake);
    return () => {
      abort.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible);
      for (const event of ["pointermove", "keydown"]) window.removeEventListener(event, wake);
    };
  }, [token, watching, query, take]);

  /** One at a time, in the order they were clicked. The answer is the new table. */
  const act = useCallback((action: DuelAction) => {
    const sent = queue.current.then(async () => {
      const result = await sendDuelAction(token, action, query().toString());
      setError(typeof result === "string" ? result : null);
      if (result && typeof result !== "string") { take(result); plan.current(); }
      else if (result) askNow.current(); // perhaps this table was an old one
      if (action.type === "close" && result === null) setDuel("gone");
      return typeof result !== "string";
    });
    queue.current = sent;
    return sent;
  }, [token, query, take]);

  return { duel, connected, error, act };
}
export type Act = ReturnType<typeof useDuel>["act"];
