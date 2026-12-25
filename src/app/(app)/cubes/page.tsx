import type { Metadata } from "next";
import { DeckTile, TILES } from "@/components/deck-tile";
import { Link } from "@/components/link";
import { LocalTime } from "@/components/local-time";
import { requireUser } from "@/core/auth";
import { listDecks } from "@/core/decks";
import { cubeParts } from "@/core/draft-rules";
import { listDrafts } from "@/core/drafts";
import { db } from "@/db";
import { games, getGame } from "@/games";
import { NewDeck } from "../decks/new-deck";

export const metadata: Metadata = { title: "Cubes" };

const STATUS = { waiting: "Waiting for players", drafting: "Drafting now", done: "Finished" };

export default async function Cubes() {
  const me = await requireUser();
  const [decks, drafts] = await Promise.all([listDecks(db, me.id), listDrafts(db, me.id)]);
  const cubes = decks.filter((d) => d.kind === "cube");
  const [mine, others] = [cubes.filter((c) => c.userId === me.id), cubes.filter((c) => c.userId !== me.id)];
  const tile = (c: (typeof cubes)[number]) => {
    const { main, extra } = cubeParts(c.doc, getGame(c.game).deck);
    return (
      <DeckTile key={c.id} id={c.id} name={c.name} href={`/cubes/${c.id}`} cards={[...main, ...extra]} mine={c.userId === me.id}>
        {c.userId !== me.id && <span className="block">{c.userName}</span>}
        {main.length} main, {extra.length} extra
        {c.userId === me.id && c.shared && <span className="block">Shared with friends</span>}
        <span className="block" title="Last changed"><LocalTime dayOnly time={c.updatedAt.toISOString()} /></span>
      </DeckTile>
    );
  };
  return (
    <>
      <h1>Cubes</h1>
      <p className="mt-2 text-muted">A cube is a set of cards you draft from. Open one to start a draft.</p>
      <div className="mt-5"><NewDeck kind="cube" games={games.map(({ id, name }) => ({ id, name }))} /></div>
      {drafts.length > 0 && (
        <section className="mt-8">
          <h2 className="font-semibold">Drafts</h2>
          <ul className="panel mt-2 divide-y divide-line">
            {drafts.map((d) => (
              <li key={d.token} className="p-3">
                <Link className="link font-medium" href={`/draft/${d.token}`}>{d.name}</Link>
                {d.invited && <span className="ml-2 rounded-full bg-accent px-2 text-xs text-bg">You&apos;re invited</span>}
                <span className="block text-sm text-muted">{STATUS[d.status]} · {d.hostId === me.id ? "You're the host" : `Host: ${d.hostName}`} · {d.players} {d.players === 1 ? "player" : "players"} · <LocalTime time={d.createdAt.toISOString()} /></span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="mt-8">
        <h2 className="font-semibold">Your cubes</h2>
        {mine.length ? <ul className={`mt-2 ${TILES}`}>{mine.map(tile)}</ul> : <p className="mt-2 text-muted">You haven&apos;t made any cubes yet.</p>}
      </section>
      {others.length > 0 && (
        <section className="mt-8">
          <h2 className="font-semibold">Shared by friends</h2>
          <ul className={`mt-2 ${TILES}`}>{others.map(tile)}</ul>
        </section>
      )}
    </>
  );
}
