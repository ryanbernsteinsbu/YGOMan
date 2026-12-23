"use client";

import { useState } from "react";
import { deleteCopies, requestLoan, updateCopies } from "@/app/actions";
import { CardImage } from "@/components/card-image";
import { PrintingName } from "@/components/card-search";
import { CardViewer } from "@/components/card-viewer";
import { type LocationOption, LocationSelect } from "@/components/location-select";
import { useAction } from "@/components/use-action";
import type { CollectionRow } from "@/core/collection";
import { CONDITIONS } from "@/core/conditions";

interface Props { rows: CollectionRow[]; me: string; locations: LocationOption[] }

export function CollectionList({ rows, me, locations }: Props) {
  const [open, setOpen] = useState<CollectionRow | null>(null);
  return (
    <>
      <ul className="panel mt-6 divide-y divide-line">
        {rows.map((row) => (
          <li key={row.copyIds[0]}>
            <button className="flex w-full items-center gap-4 p-3 text-left hover:bg-bg/60" onClick={() => setOpen(row)}>
              <CardImage cardId={row.cardId} className="w-11" />
              <span className="grid min-w-0 flex-1 gap-x-6 sm:grid-cols-[1.4fr_1fr]">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{row.name}</span>
                  <span className="block truncate text-sm text-muted"><PrintingName {...row} /></span>
                </span>
                <span className="min-w-0 text-sm">
                  <span className="block truncate">{whereabouts(row, me)}</span>
                  <span className="block truncate text-muted">{row.finish} · {row.condition}{row.hidden && " · Hidden from friends"}</span>
                </span>
              </span>
              <span className="text-lg font-semibold tabular-nums"><span className="sr-only">Copies: </span>×{row.count}</span>
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <CardViewer key={open.copyIds[0]} cardId={open.cardId} onClose={() => setOpen(null)}>
          {() => <Manage row={open} me={me} locations={locations} onDone={() => setOpen(null)} />}
        </CardViewer>
      )}
    </>
  );
}

function whereabouts(row: CollectionRow, me: string) {
  const who = row.ownerId === me ? null : `${row.ownerName}'s`;
  const lent = row.holderId !== row.ownerId && (row.holderId === me ? "with you" : `lent to ${row.holderName}`);
  return [who, lent, row.place].filter(Boolean).join(" · ") || "No location";
}

function Manage({ row, me, locations, onDone }: { row: CollectionRow; onDone: () => void } & Omit<Props, "rows">) {
  const { run, pending, error } = useAction();
  const [quantity, setQuantity] = useState(row.count);
  const [condition, setCondition] = useState(row.condition);
  const [locationId, setLocationId] = useState(row.locationId);
  const [hidden, setHidden] = useState(row.hidden);
  const [dueOn, setDueOn] = useState("");
  const mine = row.ownerId === me;
  const here = row.holderId === me;
  const ids = row.copyIds.slice(0, quantity);
  const cards = quantity === 1 ? "1 card" : `${quantity} cards`;

  if (!mine && !here && row.holderId !== row.ownerId) {
    return <p>{row.ownerName} has lent this to {row.holderName}, so you can&apos;t borrow it right now.</p>;
  }
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => mine || here
          ? updateCopies({ copyIds: ids, ...(mine && { condition, hidden }), ...(here && { locationId }) })
          : requestLoan({ copyIds: ids, dueOn: dueOn || null }), onDone);
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        {row.count > 1 && (
          <label className="label">How many of {row.count}
            <input type="number" className="field w-24" min={1} max={row.count} required value={quantity || ""} onChange={(e) => setQuantity(e.target.valueAsNumber || 0)} />
          </label>
        )}
        {mine && (
          <label className="label">Condition
            <select className="field" value={condition} onChange={(e) => setCondition(e.target.value as typeof condition)}>
              {CONDITIONS.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
        )}
        {here && <LocationSelect locations={locations} value={locationId} onChange={setLocationId} />}
        {!mine && !here && (
          <label className="label">Return by (optional)
            <input type="date" className="field" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
          </label>
        )}
      </div>
      {mine && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-accent" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
          Hide from friends
        </label>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-main" disabled={pending}>{mine || here ? `Save ${cards}` : `Ask ${row.ownerName} for ${cards}`}</button>
        {mine && here && (
          <button
            type="button"
            className="btn text-danger"
            disabled={pending || !quantity}
            onClick={() => window.confirm(`Remove ${cards} (${row.name}) from your collection?`) && run(() => deleteCopies(ids), onDone)}
          >
            Remove {cards}
          </button>
        )}
      </div>
    </form>
  );
}
