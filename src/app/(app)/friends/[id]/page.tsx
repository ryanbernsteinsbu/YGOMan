import { Library } from "lucide-react";
import type { Metadata } from "next";
import { Link } from "@/components/link";
import { notFound } from "next/navigation";
import { ThreeCards } from "@/components/three-cards";
import { requireUser } from "@/core/auth";
import { cardsByLocation } from "@/core/collection";
import { listFriends } from "@/core/friends";
import { db } from "@/db";

export const metadata: Metadata = { title: "A friend's cards" };

/** Where a friend keeps their cards. Each place opens the collection table with just the cards in it. */
export default async function FriendCards({ params }: PageProps<"/friends/[id]">) {
  const [{ id }, me] = await Promise.all([params, requireUser()]);
  const friend = (await listFriends(db, me.id)).friends.find((f) => f.id === id);
  if (!friend) notFound();
  const places = await cardsByLocation(db, me.id, friend.id);
  const table = (location?: string) => `/collection?${new URLSearchParams({ owner: friend.id, ...(location && { location }) })}`;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>{friend.name}&apos;s cards</h1>
        <Link className="btn" href={table()}><Library />See all in one list</Link>
      </div>
      {places.length > 0
        ? (
          <ul className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {places.map((p) => (
              <li key={p.id ?? "none"} className="panel p-2.5 focus-within:border-accent hover:border-accent">
                <Link className="block h-full" href={table(p.id ? String(p.id) : "none")}>
                  <ThreeCards ids={p.cardIds} />
                  <span className="mt-2 line-clamp-3 font-medium wrap-anywhere">{p.path ?? "No location"}</span>
                  <span className="text-sm text-muted">{p.cards === 1 ? "1 card" : `${p.cards.toLocaleString("en-US")} cards`}</span>
                </Link>
              </li>
            ))}
          </ul>
        )
        : <p className="mt-6 text-muted">No cards here that you can see.</p>}
    </>
  );
}
