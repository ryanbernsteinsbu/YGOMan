"use client";

import { Plus, Undo2 } from "lucide-react";
import { useState } from "react";
import { addCopies, deleteCopies } from "@/app/actions";
import { CardSearch, PrintingName } from "@/components/card-search";
import { CardViewer } from "@/components/card-viewer";
import type { LocationOption } from "@/components/location-select";
import { LocationPicker } from "@/components/location-picker";
import { useAction } from "@/components/use-action";
import { ImportList } from "./import-list";
import type { CardDetail, CardHit } from "@/core/cards";
import { CONDITIONS, type Condition, finishesOf } from "@/core/conditions";

interface Added { copyIds: number[]; name: string; code: string; variant: string; label: string | null }

export function AddCards({ locations }: { locations: LocationOption[] }) {
  const [locationId, setLocationId] = useState<number | null>(null);
  const [condition, setCondition] = useState<Condition>("Near Mint");
  const [picked, setPicked] = useState<CardHit | null>(null);
  const [added, setAdded] = useState<Added[]>([]);
  const undo = useAction();

  return (
    <>
      <h1>Add cards</h1>
      <div className="mt-5 flex flex-wrap items-end gap-3">
        <LocationPicker label="Put them in" locations={locations} value={locationId} onChange={setLocationId} />
        <label className="label">Condition
          <select className="field" value={condition} onChange={(e) => setCondition(e.target.value as Condition)}>
            {CONDITIONS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <p className="pb-2 text-sm text-muted">These stay the same for every card you add.</p>
      </div>
      <div className="mt-6"><CardSearch autoFocus onPick={setPicked} /></div>
      <ImportList locations={locations} locationId={locationId} onLocation={setLocationId} condition={condition} />

      {added.length > 0 && (
        <section className="mt-8">
          <h2 className="font-semibold">Just added</h2>
          {undo.error && <p role="alert" className="error">{undo.error}</p>}
          <ul className="panel mt-2 divide-y divide-line">
            {added.map((a) => (
              <li key={a.copyIds[0]} className="flex items-center justify-between gap-4 p-3">
                <span className="min-w-0"><span className="block font-medium">{a.copyIds.length} × {a.name}</span><span className="text-sm text-muted"><PrintingName {...a} /></span></span>
                <button className="btn" disabled={undo.pending} onClick={() => undo.run(() => deleteCopies(a.copyIds), () => setAdded((list) => list.filter((x) => x !== a)))}><Undo2 />Undo</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {picked && (
        <CardViewer cardId={picked.cardId} onClose={() => setPicked(null)}>
          {(card) => (
            <AddForm
              card={card}
              printingId={picked.printing?.id}
              locationId={locationId}
              condition={condition}
              onAdded={(a) => { setAdded((list) => [a, ...list]); setPicked(null); }}
            />
          )}
        </CardViewer>
      )}
    </>
  );
}

function AddForm({ card, printingId, locationId, condition, onAdded }: {
  card: CardDetail; printingId?: number; locationId: number | null; condition: Condition; onAdded: (added: Added) => void;
}) {
  const { run, pending, error } = useAction();
  const [printing, setPrinting] = useState(card.printings.find((p) => p.id === printingId) ?? card.printings[0]);
  const [finish, setFinish] = useState("");
  const [quantity, setQuantity] = useState(1);
  if (!printing) return <p>TCGplayer doesn&apos;t list an English printing of this card, so it can&apos;t be added.</p>;
  const finishes = finishesOf(printing.prices);
  const chosen = finishes.includes(finish) ? finish : finishes[0];

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addCopies({ printingId: printing.id, finish: chosen, condition, locationId, quantity }),
          (copyIds) => onAdded({ copyIds, name: card.name, code: printing.code, variant: printing.variant, label: printing.label }));
      }}
    >
      <label className="label">Printing
        <select className="field w-full" value={printing.id} onChange={(e) => setPrinting(card.printings.find((p) => p.id === Number(e.target.value))!)}>
          {card.printings.map((p) => (
            <option key={p.id} value={p.id}>{p.code} · {p.variant}{p.label && ` (${p.label})`} · {p.setName}</option>
          ))}
        </select>
      </label>
      <div className="flex flex-wrap items-end gap-3">
        <label className="label">Edition
          <select className="field" value={chosen} onChange={(e) => setFinish(e.target.value)}>
            {finishes.map((f) => <option key={f}>{f}</option>)}
          </select>
        </label>
        <label className="label">Copies
          <input type="number" className="field w-20" min={1} max={100} required value={quantity || ""} onChange={(e) => setQuantity(e.target.valueAsNumber || 0)} />
        </label>
        <button className="btn-main" autoFocus disabled={pending}><Plus />Add to collection</button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </form>
  );
}
