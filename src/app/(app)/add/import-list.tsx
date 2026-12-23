"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { addMany, readList } from "@/app/actions";
import { ListInput } from "@/components/list-text";
import type { LocationOption } from "@/components/location-select";
import { LocationPicker } from "@/components/location-picker";
import { useAction } from "@/components/use-action";
import type { Condition } from "@/core/conditions";
import type { ListReading } from "@/core/lists";

type Row = ListReading["entries"][number] & { printingId: number | null; finish: string };

/** Adds a whole deck list. Lists don't say which printing a card is, so each one can be checked first. */
export function ImportList({ locations, locationId, onLocation, condition }: {
  locations: LocationOption[]; locationId: number | null; onLocation: (id: number | null) => void; condition: Condition;
}) {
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
      <summary className="cursor-pointer font-medium">Add a whole list from a YDK or CSV file, or a YDKE link</summary>
      <div className="mt-3"><ListInput text={text} onText={setText} pending={pending} submit="Read list" onRead={read} /></div>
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
          <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-3">
            <LocationPicker label="Put them all in" locations={locations} value={locationId} onChange={onLocation} />
            <button
              className="btn-main"
              disabled={pending || !total}
              onClick={() => run(() => addMany(ready), (ids) => { setRows(null); setText(""); setUnknown([]); setDone(`Added ${ids.length} ${ids.length === 1 ? "card" : "cards"} to ${locations.find((l) => l.id === locationId)?.path ?? "your collection"}.`); })}
            >
              <Plus />Add {total} {total === 1 ? "card" : "cards"}
            </button>
          </div>
        </>
      )}
    </details>
  );
}
