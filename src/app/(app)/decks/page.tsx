import { Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { deleteDeck } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { CardImage } from "@/components/card-image";
import { LocalTime } from "@/components/local-time";
import { requireUser } from "@/core/auth";
import { formatOf } from "@/core/deck-rules";
import { listDecks } from "@/core/decks";
import { db } from "@/db";
import { games, getGame } from "@/games";
import { NewDeck } from "./new-deck";

export const metadata: Metadata = { title: "Decks" };

const GRID = "grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5";

export default async function Decks() {
  const me = await requireUser();
  const decks = (await listDecks(db, me.id)).filter((d) => d.kind !== "cube");
  const mine = decks.filter((d) => d.userId === me.id);
  const others = decks.filter((d) => d.userId !== me.id);
  const tile = (d: (typeof decks)[number]) => {
    const { deck } = getGame(d.game);
    const zones = deck.zones.map((z) => d.doc.zones[z.id] ?? []);
    const [first, second, third] = new Set(zones.flat()); // so moving a card to the front of the deck changes the picture
    return (
      <li key={d.id} className="panel flex flex-col p-2.5 focus-within:border-accent hover:border-accent">
        <Link href={`/decks/${d.id}`}>
          <span className="grid grid-cols-3 gap-1">
            {[first, second, third].map((id, i) => (id ? <CardImage key={i} cardId={id} /> : <span key={i} className="aspect-[59/86] rounded-[4%] border border-dashed border-line" />))}
          </span>
          <span className="mt-2 line-clamp-2 font-medium wrap-anywhere">{d.name}</span>
        </Link>
        <div className="mt-1 flex flex-1 justify-between gap-1">
          <p className="min-w-0 text-sm text-muted">
            {d.userId !== me.id && <span className="block">{d.userName}</span>}
            {d.kind === "drafted" ? "Drafted" : formatOf(d.doc, deck).name}
            <span className="block" title={deck.zones.map((z) => z.name).join(" / ")}>{zones.map((z) => z.length).join(" / ")}</span>
            {d.userId === me.id && d.shared && <span className="block">Shared with friends</span>}
            <span className="block" title="Last changed"><LocalTime dayOnly time={d.updatedAt.toISOString()} /></span>
          </p>
          {d.userId === me.id && <span className="self-end"><ActionButton className="btn px-2.5!" action={deleteDeck.bind(null, d.id)} confirm={`Delete “${d.name}”? This can't be undone.`}><Trash2 /><span className="sr-only">Delete {d.name}</span></ActionButton></span>}
        </div>
      </li>
    );
  };
  return (
    <>
      <h1>Decks</h1>
      <div className="mt-5"><NewDeck games={games.map(({ id, name }) => ({ id, name }))} /></div>
      {mine.length ? <ul className={`mt-6 ${GRID}`}>{mine.map(tile)}</ul> : <p className="mt-6 text-muted">You haven&apos;t made any decks yet.</p>}
      {others.length > 0 && (
        <section className="mt-8">
          <h2 className="font-semibold">Shared by friends</h2>
          <ul className={`mt-2 ${GRID}`}>{others.map(tile)}</ul>
        </section>
      )}
    </>
  );
}
