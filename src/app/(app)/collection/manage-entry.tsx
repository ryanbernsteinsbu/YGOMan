"use client";

import { Handshake, Save, Trash2 } from "lucide-react";
import { useState } from "react";
import { deleteCopies, requestLoan, updateCopies } from "@/app/actions";
import { type LocationOption, LocationSelect } from "@/components/location-select";
import { useAction } from "@/components/use-action";
import type { CollectionRow } from "@/core/collection";
import { CONDITIONS } from "@/core/conditions";

/** What the viewer can do with one table entry: edit, move, remove, or ask to borrow. */
export function ManageEntry({ row, me, locations, onDone }: {
  row: CollectionRow; me: string; locations: LocationOption[]; onDone: () => void;
}) {
  const { run, pending, error } = useAction();
  const [condition, setCondition] = useState(row.condition);
  const [locationId, setLocationId] = useState(row.locationId);
  const [hidden, setHidden] = useState(row.hidden);
  const [dueOn, setDueOn] = useState("");
  const mine = row.ownerId === me;
  const here = row.holderId === me;
  const borrowing = !mine && !here;
  const most = borrowing ? row.free : row.count;
  const [quantity, setQuantity] = useState(most);
  const ids = row.copyIds.slice(0, quantity);
  const cards = quantity === 1 ? "1 card" : `${quantity} cards`;

  if (borrowing && !row.free) {
    return (
      <p>
        {row.holderId !== row.ownerId
          ? `${row.ownerName} has lent this to ${row.holderName}, so you can't borrow it right now.`
          : "You've already asked for this, or it's promised to someone. See Loans."}
      </p>
    );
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
        {most > 1 && (
          <label className="label">How many of {most}
            <input type="number" className="field w-24" min={1} max={most} required value={quantity || ""} onChange={(e) => setQuantity(e.target.valueAsNumber || 0)} />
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
        {borrowing && (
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
      {mine && here && row.free < row.count && (
        <p className="text-sm text-muted">{row.count - row.free} promised to a friend, so you can remove at most {row.free}.</p>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="btn-main" disabled={pending}>{mine || here ? <Save /> : <Handshake />}{mine || here ? `Save ${cards}` : `Ask ${row.ownerName} for ${cards}`}</button>
        {mine && here && row.free > 0 && (
          <button
            type="button"
            className="btn text-danger"
            disabled={pending || !quantity || quantity > row.free}
            onClick={() => window.confirm(`Remove ${cards} (${row.name}) from your collection?`) && run(() => deleteCopies(ids), onDone)}
          >
            <Trash2 />Remove {cards}
          </button>
        )}
      </div>
    </form>
  );
}
