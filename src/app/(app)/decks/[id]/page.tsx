import { Swords } from "lucide-react";
import type { Metadata } from "next";
import { Link } from "@/components/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { requireUser } from "@/core/auth";
import { allIds, settingsFor } from "@/core/deck-rules";
import { listSetNames, listTagCombos } from "@/core/deck-search";
import { getDeck, loadDeckCards } from "@/core/decks";
import { exportFormats } from "@/core/lists";
import { db } from "@/db";
import { getGame } from "@/games";
import { CubeActions } from "./cube-actions";
import { DeckBuilder } from "./deck-builder";

const load = cache(async (param: string) => {
  const me = await requireUser();
  const id = Number(param);
  const deck = Number.isInteger(id) && id > 0 && id < 2 ** 31 ? await getDeck(db, me.id, id) : null;
  return deck ? { me, deck } : notFound();
});

export async function generateMetadata({ params }: PageProps<"/decks/[id]">): Promise<Metadata> {
  return { title: (await load((await params).id)).deck.name };
}

export default async function Deck({ params }: PageProps<"/decks/[id]">) {
  const { me, deck } = await load((await params).id);
  const game = getGame(deck.game);
  const mine = deck.userId === me.id;
  const [cards, sets, combos] = await Promise.all([loadDeckCards(db, allIds(deck.doc)), mine ? listSetNames(db, deck.game) : [], mine ? listTagCombos(db, deck.game) : {}]);
  return (
    <DeckBuilder
      key={deck.id}
      deck={{ id: deck.id, version: deck.version, name: deck.name, notes: deck.notes, shared: deck.shared, doc: deck.doc }}
      viewing={mine ? null : `${deck.userName}'s ${deck.kind === "cube" ? "cube" : "deck"}. You can look, but not change it.`}
      gameId={game.id}
      game={settingsFor(deck.kind, game.deck, deck.doc)}
      canDuel={deck.kind !== "cube" && game.duel !== undefined}
      automatic={game.referee !== undefined}
      lists={exportFormats(game)}
      initialCards={cards}
      sets={sets}
      combos={combos}
    >
      {deck.kind === "cube" ? <CubeActions id={deck.id} mine={mine} /> : game.duel && <Link className="btn mb-4" href={`/duel?deck=${deck.id}`}><Swords />Play this deck</Link>}
    </DeckBuilder>
  );
}
