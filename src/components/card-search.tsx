"use client";

import { useEffect, useRef, useState } from "react";
import type { CardHit } from "@/core/cards";
import { CardImage } from "./card-image";

/** Finds any card by name, set code or TCGplayer number. The caller decides what picking one does. */
export function CardSearch({ onPick, autoFocus }: { onPick: (hit: CardHit) => void; autoFocus?: boolean }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; hits: CardHit[] } | { query: string; failed: true } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const enterFor = useRef<string | null>(null);
  const wanted = query.trim();

  function pick(hit: CardHit) {
    onPick(hit);
    input.current?.select(); // ready for the next card
  }

  useEffect(() => {
    if (wanted.length < 2) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/cards?q=${encodeURIComponent(wanted)}`, { signal: abort.signal });
        if (!res.ok) throw new Error(String(res.status));
        const hits: CardHit[] = await res.json();
        setFound({ query: wanted, hits });
        // Enter was pressed before the results arrived.
        if (enterFor.current === wanted && hits[0]) onPick(hits[0]);
        enterFor.current = null;
      } catch {
        if (!abort.signal.aborted) setFound({ query: wanted, failed: true });
      }
    }, 150);
    return () => { clearTimeout(timer); abort.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new onPick must not search again
  }, [wanted]);

  const results = wanted.length >= 2 ? found : null;
  const hits = results && "hits" in results ? results.hits : [];
  return (
    <search>
      <input
        ref={input}
        type="search"
        className="field w-full text-lg"
        placeholder="Card name or set code, like MACR-EN036"
        aria-label="Search for a card by name or set code"
        autoFocus={autoFocus}
        autoComplete="off"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (results?.query === wanted) { if (hits[0]) pick(hits[0]); } else enterFor.current = wanted;
        }}
      />
      <p role="status" className="mt-2 text-sm text-muted">
        {results && "failed" in results && "Search isn't answering. Try again in a moment."}
        {results?.query === wanted && "hits" in results && !hits.length && `Nothing matches “${wanted}”. Try fewer words.`}
      </p>
      <ul className="mt-1 grid gap-1 sm:grid-cols-2">
        {hits.map((hit) => (
          <li key={hit.printing?.id ?? `card-${hit.cardId}`}>
            <button className="flex w-full items-center gap-3 rounded-lg p-2 text-left hover:bg-panel" onClick={() => pick(hit)}>
              <CardImage cardId={hit.cardId} className="w-11" />
              <span className="min-w-0">
                <span className="block truncate font-medium">{hit.name}</span>
                <span className="block truncate text-sm text-muted">
                  {hit.printing ? <PrintingName {...hit.printing} /> : hit.typeLine}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </search>
  );
}

export function PrintingName({ code, variant, label }: { code: string; variant: string; label: string | null }) {
  return <><span className="font-mono text-[0.92em]">{code}</span> · {variant}{label && ` (${label})`}</>;
}
