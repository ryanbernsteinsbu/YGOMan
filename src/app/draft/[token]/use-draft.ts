"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { sendDraftAction } from "@/components/draft-action";
import type { Cards } from "@/core/deck-rules";
import type { DraftAction, DraftUpdate, DraftView } from "@/core/drafts";

/** The draft as the server last sent it. `deadline` is on this browser's own clock, which may differ from the server's. */
export interface LiveDraft { view: DraftView; cards: Cards; deadline: number | null }

export function useDraft(token: string) {
  const [draft, setDraft] = useState<LiveDraft | "gone" | null>(null);
  const [connected, setConnected] = useState(true);
  const [connection, setConnection] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    const source = new EventSource(`/api/drafts/${token}/events`);
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false); // the browser keeps trying
    source.onmessage = (e: MessageEvent<string>) => {
      const update: DraftUpdate = JSON.parse(e.data);
      if ("gone" in update) { source.close(); setDraft("gone"); return; }
      const left = update.view.turn?.msLeft ?? null;
      const deadline = left === null ? null : performance.now() + left;
      setDraft((old) => ({ view: update.view, cards: { ...(old && old !== "gone" ? old.cards : {}), ...update.cards }, deadline }));
    };
    // A phone that slept may have given up on the connection for good.
    const onVisible = () => { if (document.visibilityState === "visible" && source.readyState === EventSource.CLOSED) setConnection((n) => n + 1); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { source.close(); document.removeEventListener("visibilitychange", onVisible); };
  }, [token, connection]);

  /** One at a time, so a changed setting always arrives before Start. */
  const act = useCallback((action: DraftAction) => {
    const sent = queue.current.then(async () => {
      const problem = await sendDraftAction(token, action);
      setError(problem);
      if (action.type === "join" && !problem) setConnection((n) => n + 1); // guests only now have their cookie
      return problem === null;
    });
    queue.current = sent;
    return sent;
  }, [token]);

  return { draft, connected, error, act };
}
export type Act = ReturnType<typeof useDraft>["act"];
