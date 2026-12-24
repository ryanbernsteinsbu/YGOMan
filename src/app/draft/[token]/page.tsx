import type { Metadata } from "next";
import { Link } from "@/components/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ThemeButton } from "@/components/theme-button";
import { currentUser } from "@/core/auth";
import { getDraft } from "@/core/drafts";
import { listFriends } from "@/core/friends";
import { exportFormats } from "@/core/lists";
import { db } from "@/db";
import { getGame } from "@/games";
import { DraftRoom } from "./draft-room";

const load = cache(async (token: string) => (await getDraft(db, token)) ?? notFound());

export async function generateMetadata({ params }: PageProps<"/draft/[token]">): Promise<Metadata> {
  return { title: `Draft: ${(await load((await params).token)).name}`, robots: { index: false } };
}

/** Anyone with the link can come in, with an account or as a guest. Everything after that arrives live. */
export default async function Draft({ params }: PageProps<"/draft/[token]">) {
  const { token } = await params;
  const [draft, me] = await Promise.all([load(token), currentUser()]);
  const game = getGame(draft.game);
  const friends = me?.id === draft.hostId ? (await listFriends(db, me.id)).friends.map(({ id, name }) => ({ id, name })) : [];
  return (
    <main className="px-4 py-5">
      <div className="mb-4 flex items-center justify-between"><Link className="text-sm font-semibold" href={me ? "/cubes" : "/"}>{me ? "Back to cubes" : "Card collection"}</Link><ThemeButton /></div>
      <DraftRoom token={token} game={game.deck} lists={exportFormats(game)} friends={friends} signedIn={Boolean(me)} />
    </main>
  );
}
