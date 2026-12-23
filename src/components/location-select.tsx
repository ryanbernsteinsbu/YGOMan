export interface LocationOption { id: number; path: string }

export function LocationSelect({ locations, value, onChange, label = "Location", none = "No location" }: {
  locations: LocationOption[]; value: number | null; onChange: (id: number | null) => void; label?: string; none?: string;
}) {
  return (
    <label className="label">{label}
      <select className="field" value={value ?? ""} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
        <option value="">{none}</option>
        {locations.map((l) => <option key={l.id} value={l.id}>{l.path}</option>)}
      </select>
    </label>
  );
}
