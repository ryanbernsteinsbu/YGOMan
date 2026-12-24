import { Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { Link } from "@/components/link";
import { deleteDeck } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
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
  const row = (c: (typeof cubes)[number]) => {
    const { main, extra } = cubeParts(c.doc, getGame(c.game).deck);
    return (
      <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
        <span className="min-w-0">
          <Link className="link font-medium" href={`/cubes/${c.id}`}>{c.name}</Link>
          <span className="block text-sm text-muted">
            {c.userId !== me.id && `${c.userName} · `}{main.length} main, {extra.length} extra{c.userId === me.id && c.shared && " · Shared with friends"} · Changed <LocalTime time={c.updatedAt.toISOString()} />
          </span>
        </span>
        {c.userId === me.id && <ActionButton action={deleteDeck.bind(null, c.id)} confirm={`Delete “${c.name}”? This can't be undone.`}><Trash2 />Delete</ActionButton>}
      </li>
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
        {mine.length ? <ul className="panel mt-2 divide-y divide-line">{mine.map(row)}</ul> : <p className="mt-2 text-muted">You haven&apos;t made any cubes yet.</p>}
      </section>
      {others.length > 0 && (
        <section className="mt-8">
          <h2 className="font-semibold">Shared by friends</h2>
          <ul className="panel mt-2 divide-y divide-line">{others.map(row)}</ul>
        </section>
      )}
    </>
  );
}
