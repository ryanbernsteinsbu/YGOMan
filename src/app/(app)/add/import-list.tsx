"use client";

import { useState } from "react";
import { addMany, readList } from "@/app/actions";
import { useAction } from "@/components/use-action";
import type { Condition } from "@/core/conditions";
import type { ListReading } from "@/core/lists";

type Row = ListReading["entries"][number] & { printingId: number | null; finish: string };

/** Adds a whole deck list. Lists don't say which printing a card is, so each one can be checked first. */
export function ImportList({ locationId, condition }: { locationId: number | null; condition: Condition }) {
  const { run, pending, error } = useAction();
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [unknown, setUnknown] = useState<string[]>([]);
  const [done, setDone] = useState<string | null>(null);

  const read = (list: string) => run(() => readList(list), (found) => {
    setDone(null);
    setUnknown(found.unknown);
    setRows(found.entries.map((e) => ({ ...e, printingId: e.suggested, finish: e.printings.find((p) => p.id === e.suggested)?.finishes[0] ?? "" })));
  });
  const change = (id: number, part: Partial<Row>) => setRows((old) => old && old.map((r) => (r.id === id ? { ...r, ...part } : r)));

  const ready = rows?.flatMap((r) => (r.printingId && r.quantity ? [{ printingId: r.printingId, finish: r.finish, quantity: r.quantity, condition, locationId }] : [])) ?? [];
  const total = ready.reduce((n, r) => n + r.quantity, 0);

  return (
    <details className="panel mt-6 p-4">
      <summary className="cursor-pointer font-medium">Add a whole deck from a YDK file or YDKE link</summary>
      <form className="mt-3 grid gap-3" onSubmit={(e) => { e.preventDefault(); read(text); }}>
        <label className="label">Choose a .ydk file
          <input
            type="file"
            accept=".ydk,text/plain"
            className="field"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = ""; // so the same file can be chosen again
              if (file) { const content = await file.text(); setText(content); read(content); }
            }}
          />
        </label>
        <label className="label">Or paste a YDKE link or the file&apos;s text
          <textarea className="field font-mono text-sm!" rows={3} required spellCheck={false} placeholder="ydke://…" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        <button className="btn justify-self-start" disabled={pending}>Read list</button>
      </form>
      {error && <p role="alert" className="error mt-3">{error}</p>}
      <p role="status" className="mt-3 text-sm">{done}</p>

      {rows && (
        <>
          <p className="max-w-prose text-sm text-muted">
            Deck lists don&apos;t say which printing you own. Each card starts on its cheapest one, so check the ones that matter. Set copies to 0 to leave a card out.
          </p>
          {unknown.length > 0 && <p className="error mt-2">Not found, so they won&apos;t be added: {unknown.join(", ")}</p>}
          <div className="mt-3 max-h-[60dvh] overflow-auto">
            <table className="w-full min-w-[46rem] text-left text-sm [&_td]:py-1 [&_td]:pr-3">
              <thead className="sticky top-0 bg-panel"><tr><th scope="col">Card</th><th scope="col">Copies</th><th scope="col">Printing</th><th scope="col">Edition</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const printing = r.printings.find((p) => p.id === r.printingId);
                  return (
                    <tr key={r.id}>
                      <td><span className="font-medium">{r.name}</span><span className="block text-xs text-muted">{r.typeLine}</span></td>
                      {printing
                        ? (
                          <>
                            <td><input type="number" min={0} max={100} aria-label={`Copies of ${r.name}`} className="filter w-16!" value={r.quantity} onChange={(e) => change(r.id, { quantity: Math.min(100, Math.max(0, Math.trunc(e.target.valueAsNumber) || 0)) })} /></td>
                            <td>
                              <select
                                aria-label={`Printing of ${r.name}`}
                                className="filter max-w-96"
                                value={printing.id}
                                onChange={(e) => {
                                  const next = r.printings.find((p) => p.id === Number(e.target.value))!;
                                  change(r.id, { printingId: next.id, finish: next.finishes.includes(r.finish) ? r.finish : next.finishes[0] });
                                }}
                              >
                                {r.printings.map((p) => <option key={p.id} value={p.id}>{p.code} · {p.variant}{p.label && ` (${p.label})`} · {p.setName}</option>)}
                              </select>
                            </td>
                            <td>
                              <select aria-label={`Edition of ${r.name}`} className="filter" value={r.finish} onChange={(e) => change(r.id, { finish: e.target.value })}>
                                {printing.finishes.map((f) => <option key={f}>{f}</option>)}
                              </select>
                            </td>
                          </>
                        )
                        : <td colSpan={3} className="text-muted">No printing listed on TCGplayer, so it can&apos;t be added.</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button
            className="btn-main mt-4"
            disabled={pending || !total}
            onClick={() => run(() => addMany(ready), (ids) => { setRows(null); setText(""); setUnknown([]); setDone(`Added ${ids.length} ${ids.length === 1 ? "card" : "cards"} to your collection.`); })}
          >
            Add {total} {total === 1 ? "card" : "cards"}
          </button>
        </>
      )}
    </details>
  );
}
