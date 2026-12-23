"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { addLocation } from "@/app/actions";
import { type LocationOption, LocationSelect } from "@/components/location-select";
import { useAction } from "@/components/use-action";

export function AddLocation({ locations }: { locations: LocationOption[] }) {
  const { run, pending, error } = useAction();
  const [name, setName] = useState("");
  const [parentId, setParentId] = useState<number | null>(null);
  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); run(() => addLocation({ name, parentId }), () => setName("")); }}>
      <label className="label">New location
        <input className="field" required maxLength={60} placeholder="Blue binder" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {locations.length > 0 && <LocationSelect label="Inside" none="Nothing, it's on its own" locations={locations} value={parentId} onChange={setParentId} />}
      <button className="btn-main" disabled={pending}><Plus />Add location</button>
      {error && <p role="alert" className="error w-full">{error}</p>}
    </form>
  );
}
