"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DeckSave } from "@/core/decks";

const DELAY_MS = 500;
export type SaveState = "saved" | "saving" | { error: string };

/** Saves the deck shortly after each change, one save at a time, and once more when the page closes. */
export function useAutosave(id: number, firstVersion: number, deck: DeckSave, enabled: boolean) {
  const [state, setState] = useState<SaveState>("saved");
  const router = useRouter();
  const version = useRef(firstVersion);
  const latest = useRef(deck);
  const saved = useRef(deck);
  const running = useRef<Promise<boolean>>(null);

  /** Saves what isn't saved yet, and tells whether everything is. */
  const save = useCallback(() => {
    running.current ??= send().finally(() => { running.current = null; }); // a running save picks up newer changes when it ends
    return running.current;

    async function send() {
      try {
        while (saved.current !== latest.current) {
          setState("saving");
          const sending = latest.current;
          const body = new Blob([JSON.stringify({ version: version.current, ...sending })], { type: "application/json" });
          // keepalive lets a save finish while the page closes, but browsers refuse it above 64 KB.
          const res = await fetch(`/api/decks/${id}`, { method: "PUT", body, keepalive: body.size < 60_000 });
          const reply = await res.json().catch(() => null);
          if (!res.ok) { setState({ error: reply?.error ?? "The server couldn't save this deck." }); return false; }
          version.current = reply.version;
          saved.current = sending;
        }
        setState("saved");
        return true;
      } catch {
        setState({ error: "Not saved: the server can't be reached." });
        return false;
      }
    }
  }, [id]);

  useEffect(() => {
    latest.current = deck;
    if (!enabled || saved.current === deck) return;
    const timer = setTimeout(save, DELAY_MS);
    return () => clearTimeout(timer);
  }, [deck, enabled, save]);

  useEffect(() => {
    if (!enabled) return;
    const flush = () => void save();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      // Next.js keeps visited pages. Without the refresh, Back would show the deck as it was first opened.
      save().then(() => { if (version.current !== firstVersion) router.refresh(); });
    };
  }, [enabled, save, firstVersion, router]);

  return { state, save };
}
