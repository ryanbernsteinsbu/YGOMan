import { Trash2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { deleteDeck } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { LocalTime } from "@/components/local-time";
import { requireUser } from "@/core/auth";
import { formatOf } from "@/core/deck-rules";
import { listDecks } from "@/core/decks";
import { db } from "@/db";
import { games, getGame } from "@/games";
import { NewDeck } from "./new-deck";

export const metadata: Metadata = { title: "Decks" };

export default async function Decks() {
  const me = await requireUser();
  const decks = (await listDecks(db, me.id)).filter((d) => d.kind !== "cube");
  const mine = decks.filter((d) => d.userId === me.id);
  const others = decks.filter((d) => d.userId !== me.id);
  const row = (d: (typeof decks)[number]) => {
    const { deck } = getGame(d.game);
    return (
      <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
        <span className="min-w-0">
          <Link className="link font-medium" href={`/decks/${d.id}`}>{d.name}</Link>
          <span className="block text-sm text-muted">
            {d.userId !== me.id && `${d.userName} · `}{d.kind === "drafted" ? "Drafted" : formatOf(d.doc, deck).name} · {deck.zones.map((z) => d.doc.zones[z.id]?.length ?? 0).join(" / ")} cards
            {d.userId === me.id && d.shared && " · Shared with friends"} · Changed <LocalTime time={d.updatedAt.toISOString()} />
          </span>
        </span>
        {d.userId === me.id && <ActionButton action={deleteDeck.bind(null, d.id)} confirm={`Delete “${d.name}”? This can't be undone.`}><Trash2 />Delete</ActionButton>}
      </li>
    );
  };
  return (
    <>
      <h1>Decks</h1>
      <div className="mt-5"><NewDeck games={games.map(({ id, name }) => ({ id, name }))} /></div>
      {mine.length ? <ul className="panel mt-6 divide-y divide-line">{mine.map(row)}</ul> : <p className="mt-6 text-muted">You haven&apos;t made any decks yet.</p>}
      {others.length > 0 && (
        <section className="mt-8">
          <h2 className="font-semibold">Shared by friends</h2>
          <ul className="panel mt-2 divide-y divide-line">{others.map(row)}</ul>
        </section>
      )}
    </>
  );
}
