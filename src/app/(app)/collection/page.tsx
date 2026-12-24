import { Plus } from "lucide-react";
import type { Metadata } from "next";
import { Link } from "@/components/link";
import { Pages } from "@/components/pages";
import { requireUser } from "@/core/auth";
import { listCollection, listLocations, listVisibleLocations, PAGE_SIZE } from "@/core/collection";
import { type FilterParams, toFilter } from "@/core/filter-params";
import { listFriends } from "@/core/friends";
import { exportFormats } from "@/core/lists";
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

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Collection</h1>
        <Link className="btn-main" href="/add"><Plus />Add cards</Link>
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
        formats={games.flatMap(exportFormats)}
      />
      <Pages page={filter.page ?? 1} pages={Math.ceil(entries / PAGE_SIZE)} label="Pages" href={(n) => ({ pathname: "/collection", query: { ...params, page: n } })} />
    </>
  );
}
