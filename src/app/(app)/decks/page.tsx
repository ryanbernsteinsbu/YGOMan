import type { Metadata } from "next";
import { DeckTile, TILES } from "@/components/deck-tile";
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
  const tile = (d: (typeof decks)[number]) => {
    const { deck } = getGame(d.game);
    const zones = deck.zones.map((z) => d.doc.zones[z.id] ?? []);
    return (
      <DeckTile key={d.id} id={d.id} name={d.name} href={`/decks/${d.id}`} cards={zones.flat()} mine={d.userId === me.id}>
        {d.userId !== me.id && <span className="block">{d.userName}</span>}
        {d.kind === "drafted" ? "Drafted" : formatOf(d.doc, deck).name}
        <span className="block" title={deck.zones.map((z) => z.name).join(" / ")}>{zones.map((z) => z.length).join(" / ")}</span>
        {d.userId === me.id && d.shared && <span className="block">Shared with friends</span>}
        <span className="block" title="Last changed"><LocalTime dayOnly time={d.updatedAt.toISOString()} /></span>
      </DeckTile>
    );
  };
  return (
    <>
      <h1>Decks</h1>
      <div className="mt-5"><NewDeck games={games.map(({ id, name }) => ({ id, name }))} /></div>
      {mine.length ? <ul className={`mt-6 ${TILES}`}>{mine.map(tile)}</ul> : <p className="mt-6 text-muted">You haven&apos;t made any decks yet.</p>}
      {others.length > 0 && (
        <section className="mt-8">
          <h2 className="font-semibold">Shared by friends</h2>
          <ul className={`mt-2 ${TILES}`}>{others.map(tile)}</ul>
        </section>
      )}
    </>
  );
}
