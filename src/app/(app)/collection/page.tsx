import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/core/auth";
import { listCollection, listLocations, listVisibleLocations, PAGE_SIZE } from "@/core/collection";
import { type FilterParams, toFilter } from "@/core/filter-params";
import { listFriends } from "@/core/friends";
import { db } from "@/db";
import { games } from "@/games";
import { CollectionTable } from "./collection-table";

export const metadata: Metadata = { title: "Collection" };

export default async function Collection({ searchParams }: PageProps<"/collection">) {
  const me = await requireUser();
  const params: FilterParams = Object.fromEntries(
    Object.entries(await searchParams).flatMap(([key, value]) => (typeof value === "string" && value ? [[key, value]] : [])),
  );
  const filter = toFilter(params, me.id);
  const [{ rows, entries, cards }, myLocations, locations, { friends }] = await Promise.all([
    listCollection(db, me.id, filter),
    listLocations(db, me.id),
    listVisibleLocations(db, me.id),
    listFriends(db, me.id),
  ]);
  const page = filter.page ?? 1;
  const pages = Math.ceil(entries / PAGE_SIZE);
  const pageLink = (n: number) => ({ pathname: "/collection", query: { ...params, page: n } });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Collection</h1>
        <Link className="btn-main" href="/add">Add cards</Link>
      </div>
      <CollectionTable
        rows={rows}
        entries={entries}
        cards={cards}
        params={params}
        me={me.id}
        friends={friends}
        myLocations={myLocations}
        locations={locations}
        formats={games.flatMap((g) => g.listFormats.map(({ id, name, extension }) => ({ game: g.id, id, name, extension })))}
      />
      {(pages > 1 || page > 1) && (
        <nav aria-label="Pages" className="mt-4 flex items-center justify-center gap-3 text-sm">
          {page > 1 && <Link className="btn" href={pageLink(page - 1)}>Previous</Link>}
          <span className="text-muted tabular-nums">Page {page} of {Math.max(pages, 1)}</span>
          {page < pages && <Link className="btn" href={pageLink(page + 1)}>Next</Link>}
        </nav>
      )}
    </>
  );
}
