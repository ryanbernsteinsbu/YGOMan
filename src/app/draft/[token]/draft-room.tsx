"use client";

import { Link } from "@/components/link";
import type { ListFormatInfo } from "@/components/list-text";
import type { DeckSettings } from "@/games/types";
import { DraftTable } from "./draft-table";
import { useDraft } from "./use-draft";
import { WaitingRoom } from "./waiting-room";

export function DraftRoom({ token, game, lists, friends, signedIn }: {
  token: string; game: DeckSettings; lists: ListFormatInfo[]; friends: { id: string; name: string }[]; signedIn: boolean;
}) {
  const { draft, connected, error, act } = useDraft(token);
  if (draft === "gone") return <p>The host closed this draft. <Link className="link" href={signedIn ? "/cubes" : "/"}>Leave</Link></p>;
  const status = <p role="status" className="min-h-5 text-sm text-danger">{!connected ? "Connection lost. Trying again…" : error}</p>;
  if (!draft) return <><p className="text-muted">Connecting…</p>{status}</>;
  const { view } = draft;
  return (
    <>
      <h1>{view.name}</h1>
      {status}
      {view.status === "waiting"
        ? <WaitingRoom token={token} view={view} game={game} friends={friends} signedIn={signedIn} act={act} />
        : view.me === null
          ? <p className="mt-4">This draft has already started, so you can&apos;t join any more.{!signedIn && " If you were in it with an account, sign in and open the link again."}</p>
          : <DraftTable token={token} draft={draft} game={game} lists={lists} signedIn={signedIn} act={act} />}
    </>
  );
}
