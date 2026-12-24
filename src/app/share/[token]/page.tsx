import type { Metadata } from "next";
import { Link } from "@/components/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { DeckBuilder } from "@/app/(app)/decks/[id]/deck-builder";
import { ThemeButton } from "@/components/theme-button";
import { currentUser } from "@/core/auth";
import { allIds, settingsFor } from "@/core/deck-rules";
import { getSharedDeck, loadDeckCards } from "@/core/decks";
import { exportFormats } from "@/core/lists";
import { db } from "@/db";
import { getGame } from "@/games";
import { ShareActions } from "./share-actions";

const load = cache(async (token: string) => (await getSharedDeck(db, token)) ?? notFound());

export async function generateMetadata({ params }: PageProps<"/share/[token]">): Promise<Metadata> {
  return { title: (await load((await params).token)).name, robots: { index: false } };
}

/** The only page that works without signing in. It shows the frozen copy and nothing about who made it. */
export default async function SharedDeck({ params }: PageProps<"/share/[token]">) {
  const { token } = await params;
  const { kind, name, doc, game: gameId } = await load(token);
  const [me, cards] = await Promise.all([currentUser(), loadDeckCards(db, allIds(doc))]);
  const game = getGame(gameId);
  return (
    <main className="px-4 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Link className="font-semibold" href="/">Card collection</Link>
        <div className="flex flex-wrap items-center gap-2"><ShareActions token={token} signedIn={Boolean(me)} cube={kind === "cube"} /><ThemeButton /></div>
      </div>
      <DeckBuilder
        deck={{ id: 0, version: 0, name, notes: "", shared: false, doc }}
        viewing="A shared copy. Changes to the original don't show here."
        gameId={game.id}
        game={settingsFor(kind, game.deck, doc)}
        lists={me ? exportFormats(game) : []}
        initialCards={cards}
        sets={[]}
        combos={{}}
      />
    </main>
  );
}
