"use client";

import { Copy, Download, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState, useTransition } from "react";
import { deleteCopies, writeList } from "@/app/actions";
import { CardViewer } from "@/components/card-viewer";
import { type ListFormatInfo as Format, saveListText } from "@/components/list-text";
import type { LocationOption } from "@/components/location-select";
import { useAction } from "@/components/use-action";
import type { CollectionRow, SORTS } from "@/core/collection";
import type { FilterParams } from "@/core/filter-params";
import { ManageEntry } from "./manage-entry";

interface Props {
  rows: CollectionRow[];
  entries: number;
  cards: number;
  params: FilterParams;
  me: string;
  friends: { id: string; name: string }[];
  myLocations: LocationOption[];
  locations: { id: number; path: string; userId: string; userName: string }[];
  formats: Format[];
}

const FILTERS = ["name", "type", "set", "rarity", "atLeast", "location", "owner"] as const;
const rowKey = (row: CollectionRow) => row.copyIds.join();

export function CollectionTable({ rows, entries, cards, params, me, friends, myLocations, locations, formats }: Props) {
  const router = useRouter();
  const [loading, start] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [open, setOpen] = useState<CollectionRow | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [removing, setRemoving] = useState(false);
  // Lent and promised cards stay, so only free ones of your own can go.
  const canPick = (row: CollectionRow) => !removing || (row.ownerId === me && row.free > 0);
  const pickable = rows.filter(canPick);
  const chosen = pickable.filter((r) => picked.has(rowKey(r))); // rows that left the page don't count
  const toggle = (key: string) => setPicked((old) => { const next = new Set(old); if (!next.delete(key)) next.add(key); return next; });
  const setMode = (on: boolean) => { setRemoving(on); setPicked(new Set()); };

  const go = (next: FilterParams) => start(() => router.replace(`/collection?${new URLSearchParams(next)}`, { scroll: false }));

  function applyFilters() {
    const typed = [...new FormData(form.current!)].filter(([key, value]) => value && FILTERS.some((f) => f === key));
    go({ ...(params.sort && { sort: params.sort }), ...(params.dir && { dir: params.dir }), ...Object.fromEntries(typed) });
  }

  // Going back or clearing changes the address; show that in the boxes, but never under someone's cursor.
  useEffect(() => {
    for (const name of FILTERS) {
      const box = form.current?.elements.namedItem(name);
      if ((box instanceof HTMLInputElement || box instanceof HTMLSelectElement) && box !== document.activeElement) {
        box.value = params[name] ?? (name === "owner" ? me : "");
      }
    }
  }, [params, me]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const sort = params.sort ?? "name";
  const heading = (key: (typeof SORTS)[number], label: string, className = "") => (
    <th scope="col" className={`px-2 pt-2 ${className}`} aria-sort={sort === key ? (params.dir === "desc" ? "descending" : "ascending") : undefined}>
      <button
        type="button"
        className="flex min-h-8 cursor-pointer items-center gap-1 font-semibold hover:text-accent"
        // Quantity starts with the most, everything else with A.
        onClick={() => go({ ...params, page: "1", sort: key, dir: sort === key ? (params.dir === "desc" ? "asc" : "desc") : key === "quantity" ? "desc" : "asc" })}
      >
        {label}<span aria-hidden className="w-3 text-accent">{sort === key && (params.dir === "desc" ? "↓" : "↑")}</span>
      </button>
    </th>
  );
  const filterCell = (box: ReactNode) => <td className="px-2 pt-1 pb-2">{box}</td>;
  const text = (name: (typeof FILTERS)[number], label: string) =>
    filterCell(<input name={name} aria-label={label} placeholder="Filter" autoComplete="off" defaultValue={params[name]} className="filter" />);

  const showOwner = (params.owner ?? me) !== me;
  const filtered = FILTERS.some((f) => params[f]);
  const people = Map.groupBy(locations, (l) => l.userId);

  return (
    <>
      <div className="mt-4 flex min-h-10 flex-wrap items-center justify-between gap-3 text-sm">
        <p role="status" className="tabular-nums text-muted">
          {chosen.length ? `${chosen.length} selected` : `${entries.toLocaleString("en-US")} ${entries === 1 ? "entry" : "entries"}, ${cards.toLocaleString("en-US")} ${cards === 1 ? "card" : "cards"}`}
        </p>
        {filtered && <button type="button" className="link mr-auto cursor-pointer text-muted" onClick={() => go({})}>Clear filters</button>}
        {removing
          ? (
            <Remove
              rows={chosen}
              onDone={() => { setPicked(new Set()); if (chosen.length === rows.length && params.page) go({ ...params, page: "1" }); }}
              onClose={() => setMode(false)}
            />
          )
          : <button type="button" className="btn text-danger sm:ml-auto" onClick={() => setMode(true)}><Trash2 />Delete cards</button>}
        {!removing && <Export formats={formats} params={params} copyIds={chosen.flatMap((r) => r.copyIds)} none={!entries} />}
      </div>

      <form
        ref={form}
        className={`panel mt-2 max-h-[calc(100dvh-13rem)] min-h-80 overflow-auto transition-opacity ${loading ? "opacity-60" : ""}`}
        aria-busy={loading}
        onSubmit={(e) => { e.preventDefault(); clearTimeout(timer.current); applyFilters(); }}
        onChange={(e) => {
          if ((e.target as Element).matches("[type=checkbox]")) return;
          clearTimeout(timer.current);
          timer.current = setTimeout(applyFilters, 250);
        }}
      >
        <table className="w-full min-w-[64rem] border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-10 bg-panel text-left [&_tr:last-child>*]:border-b [&_tr:last-child>*]:border-line">
            <tr>
              <th scope="col" className="w-9 pt-2 pl-3">
                <input
                  type="checkbox"
                  aria-label="Select every entry on this page"
                  className="size-4 accent-accent align-middle"
                  disabled={!pickable.length}
                  checked={pickable.length > 0 && chosen.length === pickable.length}
                  onChange={(e) => setPicked(new Set(e.target.checked ? pickable.map(rowKey) : []))}
                />
              </th>
              {heading("name", "Card")}
              {heading("type", "Type")}
              {heading("set", "Set")}
              {heading("rarity", "Rarity")}
              {heading("condition", "Condition")}
              {heading("quantity", "Qty", "w-20")}
              {heading("location", "Location")}
              {heading("owner", "Owner")}
            </tr>
            <tr>
              <td />
              {text("name", "Filter by card name or set code")}
              {text("type", "Filter by type")}
              {text("set", "Filter by set name or code")}
              {text("rarity", "Filter by rarity")}
              <td />
              {filterCell(<input name="atLeast" type="number" min={1} aria-label="Show entries with at least this many copies" placeholder="Min" defaultValue={params.atLeast} className="filter" />)}
              {filterCell(
                <select name="location" aria-label="Filter by location" defaultValue={params.location ?? ""} className="filter">
                  <option value="">Anywhere</option>
                  <option value="none">No location</option>
                  {[...people.values()].map((group) => (
                    <optgroup key={group[0].userId} label={group[0].userId === me ? "Mine" : group[0].userName}>
                      {group.map((l) => <option key={l.id} value={l.id}>{l.path}</option>)}
                    </optgroup>
                  ))}
                </select>,
              )}
              {filterCell(
                <select name="owner" aria-label="Filter by owner" defaultValue={params.owner ?? me} className="filter">
                  <option value={me}>Me</option>
                  <option value="all">Everyone</option>
                  {friends.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>,
              )}
            </tr>
          </thead>
          <tbody className="[&_td]:border-b [&_td]:border-line [&_td]:px-2 [&_td]:py-1.5 [&_tr:last-child>td]:border-0">
            {rows.map((row) => {
              const key = rowKey(row);
              return (
                <tr
                  key={key}
                  className={`hover:bg-bg ${removing ? `has-[:checked]:bg-danger/15 ${canPick(row) ? "cursor-pointer" : "opacity-50"}` : "has-[:checked]:bg-accent/10"}`}
                  // While deleting, a click anywhere on the row selects it.
                  onClick={(e) => { if (removing && canPick(row) && !(e.target as Element).closest("input")) toggle(key); }}
                >
                  <td className="pl-3!">
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.name}, ${row.code}`}
                      className="size-4 accent-accent align-middle"
                      disabled={!canPick(row)}
                      checked={canPick(row) && picked.has(key)}
                      onChange={() => toggle(key)}
                    />
                  </td>
                  <td>
                    <button type="button" className="cursor-pointer text-left font-medium hover:text-accent hover:underline" onClick={() => { if (!removing) setOpen(row); }}>{row.name}</button>
                    {row.hidden && <span className="block text-xs text-muted">Hidden from friends</span>}
                  </td>
                  <td>{row.typeLine}</td>
                  <td><span className="font-mono text-[0.92em] whitespace-nowrap">{row.code}</span><span className="block text-xs text-muted">{row.setName}</span></td>
                  <td>{row.variant}{row.label && <span className="block text-xs text-muted">{row.label}</span>}</td>
                  <td className="whitespace-nowrap">{row.condition}<span className="block text-xs text-muted">{row.finish}</span></td>
                  <td className="font-semibold tabular-nums">{row.count}</td>
                  <td>
                    {row.place ?? (row.holderId === row.ownerId && <span className="text-muted">None</span>)}
                    {row.holderId !== row.ownerId && <span className="block text-xs text-muted">{row.holderId === me ? "Borrowed by you" : `Lent to ${row.holderName}`}</span>}
                  </td>
                  <td>{row.ownerId === me ? "Me" : row.ownerName}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && (
          <p className="p-10 text-center text-muted">
            {entries === 0 && (filtered ? "No cards match these filters." : showOwner ? "No cards here yet." : "You haven't added any cards yet.")}
          </p>
        )}
      </form>

      {open && (
        <CardViewer key={rowKey(open)} cardId={open.cardId} onClose={() => setOpen(null)}>
          {() => <ManageEntry row={open} me={me} locations={myLocations} onDone={() => setOpen(null)} />}
        </CardViewer>
      )}
    </>
  );
}

/** Delete mode: removes the selected entries at once. */
function Remove({ rows, onDone, onClose }: { rows: CollectionRow[]; onDone: () => void; onClose: () => void }) {
  const { run, pending, error } = useAction();
  const ids = rows.flatMap((r) => r.copyIds.slice(0, r.free)); // the free ones come first
  const kept = rows.reduce((n, r) => n + r.count, 0) - ids.length;
  const cards = ids.length === 1 ? "1 card" : `${ids.length.toLocaleString("en-US")} cards`;
  const question = `Delete ${cards} from your collection? This can't be undone.${kept ? ` ${kept} lent or promised to a friend will stay.` : ""}`;
  return (
    <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
      {error ? <span role="alert" className="error">{error}</span> : !rows.length && <span className="text-muted">Click the cards you want to delete.</span>}
      <button type="button" className="btn-danger" disabled={pending || !ids.length} onClick={() => window.confirm(question) && run(() => deleteCopies(ids), onDone)}><Trash2 />Delete {cards}</button>
      <button type="button" className="btn" onClick={onClose}><X />Stop deleting</button>
    </div>
  );
}

/** Turns the selected entries, or everything the filters match, into a deck list. */
function Export({ formats, params, copyIds, none }: { formats: Format[]; params: FilterParams; copyIds: number[]; none: boolean }) {
  const { run, pending, error } = useAction();
  const [done, setDone] = useState<string | null>(null);

  function save(format: Format) {
    setDone(null);
    run(() => writeList({ game: format.game, format: format.id, ...(copyIds.length ? { copyIds } : { params }) }), async ({ text, written, skipped }) => {
      await saveListText(text, "cards", format.extension);
      setDone(`${format.extension ? "Downloaded" : "Copied"} ${written} ${written === 1 ? "card" : "cards"}.${skipped ? ` Left out ${skipped} that can't go in a deck.` : ""}`);
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span role="status" className="text-muted">{done}</span>
      {error && <span role="alert" className="error">{error}</span>}
      {formats.map((f) => (
        <button key={f.game + f.id} type="button" className="btn" disabled={pending || none} onClick={() => save(f)}>
          {f.extension ? <Download /> : <Copy />}{f.extension ? "Download" : "Copy"} {f.name}
        </button>
      ))}
    </div>
  );
}
