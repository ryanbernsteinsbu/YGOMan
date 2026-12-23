"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";
import { addLocation } from "@/app/actions";
import { type LocationOption, LocationSelect } from "./location-select";
import { useAction } from "./use-action";

/** A location picker that can also make a new location, and picks it. */
export function LocationPicker({ label, locations, value, onChange }: {
  label: string; locations: LocationOption[]; value: number | null; onChange: (id: number | null) => void;
}) {
  const { run, pending, error } = useAction();
  const [name, setName] = useState<string | null>(null);
  const [parentId, setParentId] = useState<number | null>(null);
  const add = () => run(() => addLocation({ name: name ?? "", parentId }), (id) => { onChange(id); setName(null); setParentId(null); });

  if (name === null) {
    return (
      <div className="flex flex-wrap items-end gap-2">
        <LocationSelect label={label} locations={locations} value={value} onChange={onChange} />
        <button type="button" className="btn" onClick={() => setName("")}><Plus />New location</button>
      </div>
    );
  }
  return (
    <div role="group" aria-label="New location" className="flex flex-wrap items-end gap-2">
      <label className="label">New location
        <input
          autoFocus className="field" maxLength={60} placeholder="Blue binder" value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (name.trim() && !pending) add(); } }}
        />
      </label>
      {locations.length > 0 && <LocationSelect label="Inside" none="Nothing, it's on its own" locations={locations} value={parentId} onChange={setParentId} />}
      <button type="button" className="btn-main" disabled={pending || !name.trim()} onClick={add}><Plus />Add location</button>
      <button type="button" className="btn" onClick={() => setName(null)}><X />Cancel</button>
      {error && <p role="alert" className="error w-full">{error}</p>}
    </div>
  );
}
