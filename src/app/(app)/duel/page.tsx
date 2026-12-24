import { Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { Link } from "@/components/link";
import { closeDuel } from "@/app/actions";
import { ActionButton } from "@/components/action-button";
import { LocalTime } from "@/components/local-time";
import { requireUser } from "@/core/auth";
import { listDecks } from "@/core/decks";
import { cubeParts } from "@/core/draft-rules";
import { listDuelInvites, listDuels } from "@/core/duels";
import { listFriends } from "@/core/friends";
import { db } from "@/db";
import { getGame } from "@/games";
import { History } from "./history";
import { NewDuel } from "./new-duel";

export const metadata: Metadata = { title: "Duel" };

const STATUS = { waiting: "Waiting room", playing: "Playing", over: "Finished" };

export default async function Duels({ searchParams }: PageProps<"/duel">) {
  const me = await requireUser();
  const { deck, tab, friend } = await searchParams;
  const head = (
    <>
      <h1>Duel</h1>
      <nav aria-label="Duel" className="mt-4 flex gap-2">
        {[{ name: "Play", href: "/duel", on: tab !== "history" }, { name: "History", href: "/duel?tab=history", on: tab === "history" }].map(({ name, href, on }) => (
          <Link key={name} className="btn aria-[current=page]:border-accent aria-[current=page]:bg-accent/15" aria-current={on ? "page" : undefined} href={href}>{name}</Link>
        ))}
      </nav>
    </>
  );
  if (tab === "history") return <>{head}<History userId={me.id} /></>;
  const [decks, { friends }, duels, invites] = await Promise.all([listDecks(db, me.id), listFriends(db, me.id), listDuels(db, me.id), listDuelInvites(db, me.id)]);
  const playable = decks.filter((d) => d.kind !== "cube" && getGame(d.game).duel && cubeParts(d.doc, getGame(d.game).deck).main.length > 0)
    .map((d) => ({ id: d.id, game: d.game, format: d.kind === "drafted" ? null : d.doc.format, name: d.userId === me.id ? d.name : `${d.name} (${d.userName})` }));
  return (
    <>
      {head}
      <p className="mt-5 text-muted">Play full games with your decks, alone or against a friend.</p>
      {invites.length > 0 && (
        <ul className="panel mt-5 divide-y divide-line border-accent">
          {invites.map((i) => <li key={i.token} className="flex items-center justify-between gap-3 p-3"><span><b>{i.hostName}</b> wants to duel you.</span><Link className="btn-main" href={`/duel/${i.token}`}>Open</Link></li>)}
        </ul>
      )}
      {playable.length
        ? <NewDuel automatic={[...new Set(playable.map((d) => d.game))].filter((game) => getGame(game).referee)} decks={playable} formats={Object.fromEntries(playable.map((d) => [d.game, getGame(d.game).deck.formats.map(({ id, name }) => ({ id, name }))]))} friends={friends.map(({ id, name, online }) => ({ id, name, online }))} preferred={Number(deck) || null} opponent={friends.find((f) => f.id === friend)?.id ?? null} />
        : <p className="panel mt-5 p-4">You need a deck with cards first. <Link className="link" href="/decks">Make or import one</Link>.</p>}
      {duels.length > 0 && (
        <section className="mt-8">
          <h2 className="font-semibold">Your duels</h2>
          <ul className="panel mt-2 divide-y divide-line">
            {duels.map((d) => (
              <li key={d.token} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <span className="min-w-0">
                  <Link className="link font-medium" href={`/duel/${d.token}`}>{d.solo ? `Testing ${d.decks[0]}${d.decks[1] ? ` against ${d.decks[1]}` : ""}` : d.names.length > 1 ? d.names.join(" against ") : "Waiting for an opponent"}</Link>
                  <span className="block text-sm text-muted">{STATUS[d.status]}{d.turn ? ` · Turn ${d.turn}` : ""} · <LocalTime time={d.updatedAt.toISOString()} /></span>
                </span>
                <ActionButton action={closeDuel.bind(null, d.token)} confirm={d.solo ? "Remove this duel?" : "Remove this duel for both players?"}><Trash2 />Remove</ActionButton>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
