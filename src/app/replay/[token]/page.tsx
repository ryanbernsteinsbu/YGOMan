import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { SaveReplay } from "@/components/save-replay";
import { currentUser } from "@/core/auth";
import { loadDeckCards } from "@/core/decks";
import { cardsIn } from "@/core/duels";
import { boardFor } from "@/core/duel-rules";
import { getReplay, isExpired } from "@/core/replays";
import { db } from "@/db";
import { getGame } from "@/games";
import { Replay } from "./replay";

const load = cache(async (token: string) => (await getReplay(db, token)) ?? notFound());

export async function generateMetadata({ params }: PageProps<"/replay/[token]">): Promise<Metadata> {
  return { title: `Replay: ${(await load((await params).token)).players.map((p) => p.name).join(" against ")}`, robots: { index: false } };
}

/** A finished game, for anyone with the link, even without an account. */
export default async function ReplayPage({ params }: PageProps<"/replay/[token]">) {
  const { token } = await params;
  const { game, formats, players, first, steps, savedBy, endedAt } = await load(token);
  const { duel: board } = getGame(game);
  if (!board) notFound();
  const [me, cards] = await Promise.all([currentUser(), loadDeckCards(db, [...new Set([first, ...steps].flatMap((table) => cardsIn({ table })))])]);
  const seat = players.findIndex((p) => p.id === me?.id);
  return (
    <Replay
      path={`/replay/${token}`} first={first} steps={steps} cards={cards} board={boardFor(board, formats)} formats={formats} names={players.map((p) => p.name)} seat={seat === 1 ? 1 : 0} guest={!me}
      save={me && seat >= 0 && <SaveReplay token={token} saved={savedBy.includes(me.id)} expired={isExpired(endedAt!) && savedBy.every((id) => id === me.id)} />}
    />
  );
}
