import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { currentUser } from "@/core/auth";
import { getDuel } from "@/core/duels";
import { db } from "@/db";
import { getGame } from "@/games";
import { WatchRoom } from "./watch-room";

export const metadata: Metadata = { title: "Watch a duel", robots: { index: false } };

/** A duel as it happens, for anyone with this link, even without an account. */
export default async function Watch({ params }: PageProps<"/watch/[token]">) {
  const { token } = await params;
  const [me, duel] = await Promise.all([currentUser(), getDuel(db, token, null)]);
  const board = duel && getGame(duel.game).duel;
  return board ? <WatchRoom token={token} board={board} guest={!me} /> : notFound();
}
