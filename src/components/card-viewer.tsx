"use client";

import { X } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CardDetail } from "@/core/cards";
import { CardImage } from "./card-image";
import { PrintingName } from "./card-search";

/** Shows one card in full. `children` adds what the current screen can do with it. */
export function CardViewer({ cardId, onClose, children }: {
  cardId: number; onClose: () => void; children?: (card: CardDetail) => ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [card, setCard] = useState<CardDetail | "failed" | null>(null);

  // Closing before removal is what puts the cursor back where it was.
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    fetch(`/api/cards/${cardId}`, { signal: abort.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then(setCard, () => { if (!abort.signal.aborted) setCard("failed"); });
    return () => abort.abort();
  }, [cardId]);

  return (
    <dialog
      ref={dialog}
      aria-label={card && card !== "failed" ? card.name : "Card"}
      className="m-auto w-[min(56rem,calc(100vw-1.5rem))] rounded-2xl border border-line bg-panel p-0 text-ink backdrop:bg-black/60"
      onClose={(e) => !e.currentTarget.open && onClose()}
      onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
    >
      <div className="grid gap-6 p-5 sm:grid-cols-[15rem_1fr] sm:p-6">
        <CardImage cardId={cardId} size="full" className="mx-auto w-40 self-start sm:w-full" />
        <div className="min-w-0">
          <button className="btn float-right ml-3" onClick={() => dialog.current?.close()}><X />Close</button>
          {card === null && <p className="text-muted">Loading…</p>}
          {card === "failed" && <p role="alert" className="error">This card didn&apos;t load. Close it and try again.</p>}
          {card && card !== "failed" && (
            <>
              <h2 className="text-2xl font-semibold text-balance">{card.name}</h2>
              <p className="text-muted">{card.typeLine}</p>
              <dl className="my-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                {card.stats.map((s) => (
                  <div key={s.label} className="flex gap-1.5"><dt className="text-muted">{s.label}</dt><dd className="font-medium">{s.value}</dd></div>
                ))}
              </dl>
              <p className="max-h-52 overflow-y-auto whitespace-pre-line text-sm leading-relaxed">{card.text}</p>
              {children && <div className="mt-5 border-t border-line pt-5">{children(card)}</div>}
              <details className="mt-5 border-t border-line pt-4 text-sm">
                <summary className="cursor-pointer font-medium">All printings ({card.printings.length})</summary>
                <ul className="mt-2 max-h-64 divide-y divide-line overflow-y-auto">
                  {card.printings.map((p) => (
                    <li key={p.id} className="flex flex-wrap justify-between gap-x-4 py-2">
                      <span><a className="link" href={p.url} target="_blank" rel="noreferrer"><PrintingName {...p} /></a><span className="block text-muted">{p.setName}</span></span>
                      <span className="tabular-nums">
                        {Object.entries(p.prices).map(([finish, price]) => (
                          <span key={finish} className="block text-right">{finish}: {price === null ? "no price" : `$${price.toFixed(2)}`}</span>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
