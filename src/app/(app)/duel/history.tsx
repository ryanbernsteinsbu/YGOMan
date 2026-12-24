import { Clapperboard } from "lucide-react";
import { Link } from "@/components/link";
import { CopyLink } from "@/components/copy-link";
import { LocalTime } from "@/components/local-time";
import { SaveReplay } from "@/components/save-replay";
import { isExpired, KEEP_DAYS, listReplays } from "@/core/replays";
import { db } from "@/db";

/** Your finished games, to watch again, share or keep. */
export async function History({ userId }: { userId: string }) {
  const games = await listReplays(db, userId);
  const until = (from: Date) => new Date(from.getTime() + KEEP_DAYS * 86_400_000).toISOString();
  return (
    <section className="mt-5">
      <p className="text-muted">Games are deleted after a week unless a player saves them. Anyone you send a link to can watch, and sees both hands.</p>
      {!games.length && <p className="panel mt-4 p-4">No finished games yet. A game shows up here when someone wins, or when you restart or remove it.</p>}
      {games.length > 0 && (
        <ul className="panel mt-4 divide-y divide-line">
          {games.map((g) => (
            <li key={g.token} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <span className="min-w-0">
                <span className="font-medium">{g.solo ? `Testing ${g.decks[0]}${g.decks[1] ? ` against ${g.decks[1]}` : ""}` : `${g.names.join(" against ")}${g.decks[0] ? `, with ${g.decks[0]}` : ""}`}</span>
                <span className="block text-sm text-muted">
                  {g.winner === null ? "Not finished" : g.solo ? "Finished" : g.winner === g.seat ? "Won" : "Lost"} · Turn {g.turns} · <LocalTime time={g.endedAt.toISOString()} />
                  {g.savedByOther && !g.saved ? " · Saved by your opponent" : !g.saved && <> · Deleted <LocalTime time={until(g.endedAt)} /></>}
                </span>
              </span>
              <span className="flex flex-wrap gap-2">
                <Link className="btn-main" href={`/replay/${g.token}`}><Clapperboard />Watch</Link>
                <CopyLink path={`/replay/${g.token}`} />
                <SaveReplay token={g.token} saved={g.saved} expired={isExpired(g.endedAt) && !g.savedByOther} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
