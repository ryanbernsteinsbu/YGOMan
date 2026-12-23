import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/core/auth";
import { listDecks } from "@/core/decks";
import { cubeParts } from "@/core/draft-rules";
import { getDuel, listTokens } from "@/core/duels";
import { listFriends } from "@/core/friends";
import { db } from "@/db";
import { getGame } from "@/games";
import { DuelRoom } from "./duel-room";

export const metadata: Metadata = { title: "Duel", robots: { index: false } };

/** Anyone signed in with the link can take the free seat or watch. Everything after that arrives live. */
export default async function Duel({ params }: PageProps<"/duel/[token]">) {
  const { token } = await params;
  const me = await currentUser();
  if (!me) redirect(`/login?next=/duel/${token}`);
  const duel = await getDuel(db, token, me);
  if (!duel) redirect("/duel");
  const { deck, duel: board } = getGame(duel.game);
  if (!board) redirect("/duel");
  const [decks, { friends }, tokens] = await Promise.all([listDecks(db, me.id), listFriends(db, me.id), listTokens(db, duel.game)]);
  return (
    <DuelRoom
      token={token} board={board} game={deck} tokens={tokens} friends={friends.map(({ id, name }) => ({ id, name }))}
      decks={decks.filter((d) => d.kind !== "cube" && d.game === duel.game && cubeParts(d.doc, deck).main.length > 0).map((d) => ({ id: d.id, name: d.userId === me.id ? d.name : `${d.name} (${d.userName})` }))}
    />
  );
}
