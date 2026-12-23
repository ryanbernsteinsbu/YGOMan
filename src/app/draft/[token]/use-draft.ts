"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sendDraftAction } from "@/components/draft-action";
import type { Cards } from "@/core/deck-rules";
import type { DraftAction, DraftUpdate, DraftView } from "@/core/drafts";

const POLL_MS = 1000;
const RETRY_MS = 3000;
const SLOW_MS = 3000;
const FORGOTTEN_MS = 30 * 60_000;
const MAX_HAVE = 300; // keeps the address short; cards left out are only sent again

/** The draft as the server last sent it. `received` is when, on this browser's own clock, which may differ from the server's. */
export interface LiveDraft { view: DraftView; cards: Cards; received: number }

export function useDraft(token: string) {
  const [draft, setDraft] = useState<LiveDraft | "gone" | null>(null);
  const [connected, setConnected] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const askNow = useRef(() => {});

  useEffect(() => {
    const abort = new AbortController();
    const have = new Set<number>();
    let known = "";
    let finished = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let status: DraftView["status"] = "waiting";
    let lastSeen = performance.now();
    let asking = false;
    let again = false;
    async function ask() {
      if (asking) { again = true; return; }
      clearTimeout(timer);
      asking = true;
      let wait: number | null = null;
      try {
        const query = new URLSearchParams({ known, have: [...have].slice(-MAX_HAVE).join() });
        const res = await fetch(`/api/drafts/${token}?${query}`, { signal: abort.signal });
        if (res.status === 404) { setDraft("gone"); return; }
        if (!res.ok) throw new Error(`The server answered ${res.status}`);
        if (res.status === 200) {
          const update: DraftUpdate = await res.json();
          known = update.key;
          for (const id of Object.keys(update.cards)) have.add(Number(id));
          setDraft((old) => ({ view: update.view, cards: { ...(old && old !== "gone" ? old.cards : {}), ...update.cards }, received: performance.now() }));
          status = update.view.status;
          finished = status === "done" && !update.view.announcements;
        }
        setConnected(true);
        if (document.visibilityState === "visible") lastSeen = performance.now();
        // A tab nobody looks at for long stops asking, so it doesn't keep a hosted database awake for days.
        if (!finished && performance.now() - lastSeen < FORGOTTEN_MS) wait = status === "drafting" ? POLL_MS : SLOW_MS;
      } catch {
        if (abort.signal.aborted) return;
        setConnected(false);
        wait = RETRY_MS;
      } finally {
        asking = false;
      }
      if (abort.signal.aborted) return;
      if (again) { again = false; void ask(); } else if (wait !== null) timer = setTimeout(ask, wait);
    }
    askNow.current = () => void ask();
    void ask();
    // Browsers slow down pages nobody looks at, so catch up as soon as someone does.
    const onVisible = () => { if (document.visibilityState === "visible") void ask(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { abort.abort(); clearTimeout(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [token]);

  /** One at a time, so a changed setting always arrives before Start. */
  const act = useCallback((action: DraftAction) => {
    const sent = queue.current.then(async () => {
      const problem = await sendDraftAction(token, action);
      setError(problem);
      askNow.current();
      return problem === null;
    });
    queue.current = sent;
    return sent;
  }, [token]);

  return { draft, connected, error, act };
}
export type Act = ReturnType<typeof useDraft>["act"];
