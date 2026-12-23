import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/core/auth";
import { listCollection, listLocations } from "@/core/collection";
import { listFriends } from "@/core/friends";
import { db } from "@/db";
import { CollectionList } from "./collection-list";

export const metadata: Metadata = { title: "Collection" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const positive = (v: string | undefined) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 1e6 ? n : undefined; };

export default async function Collection({ searchParams }: PageProps<"/collection">) {
  const me = await requireUser();
  const params = await searchParams;
  const query = one(params.q);
  const who = one(params.owner) ?? me.id;
  const locationId = positive(one(params.location));
  const page = positive(one(params.page)) ?? 1;
  const [{ rows, hasMore }, locations, { friends }] = await Promise.all([
    listCollection(db, me.id, { query, ownerId: who === "all" ? undefined : who, locationId, page }),
    listLocations(db, me.id),
    listFriends(db, me.id),
  ]);
  const pageLink = (n: number) => ({ pathname: "/collection", query: { ...(query && { q: query }), owner: who, ...(locationId && { location: locationId }), page: n } });
  const filtered = Boolean(query || locationId || who !== me.id);

  return (
    <>
      <h1>Collection</h1>
      <form className="mt-5 grid items-end gap-3 sm:grid-cols-[1fr_auto_auto_auto]">
        <label className="label">Name or set code<input type="search" name="q" defaultValue={query} className="field w-full" /></label>
        <label className="label">Owner
          <select name="owner" defaultValue={who} className="field">
            <option value={me.id}>Me</option>
            <option value="all">Everyone</option>
            {friends.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <label className="label">My location
          <select name="location" defaultValue={locationId ?? ""} className="field">
            <option value="">Anywhere</option>
            {locations.map((l) => <option key={l.id} value={l.id}>{l.path}</option>)}
          </select>
        </label>
        <button className="btn">Show cards</button>
      </form>

      {rows.length
        ? <CollectionList rows={rows} me={me.id} locations={locations} />
        : (
          <div className="panel mt-6 p-8 text-center">
            <p className="font-medium">{filtered ? "No cards match." : "You haven't added any cards yet."}</p>
            <p className="mt-3"><Link className={filtered ? "btn" : "btn-main"} href={filtered ? "/collection" : "/add"}>{filtered ? "Clear filters" : "Add your first cards"}</Link></p>
          </div>
        )}
      {(page > 1 || hasMore) && (
        <nav aria-label="Pages" className="mt-5 flex items-center justify-center gap-3 text-sm">
          {page > 1 && <Link className="btn" href={pageLink(page - 1)}>Previous</Link>}
          <span className="text-muted">Page {page}</span>
          {hasMore && <Link className="btn" href={pageLink(page + 1)}>Next</Link>}
        </nav>
      )}
    </>
  );
}
