import { after, type NextRequest } from "next/server";
import { currentUser } from "@/core/auth";
import { allIds } from "@/core/deck-rules";
import { getDeck, loadDeckCards } from "@/core/decks";
import { actInDuel, cardsIn, DuelAction, type DuelUpdate, type DuelViewer, pollDuel } from "@/core/duels";
import { UserError } from "@/core/errors";
import { warmImages } from "@/core/images";
import { db } from "@/db";

/**
 * The duel as this person may see it. `known` is the key of the last answer, so nothing is sent if nothing changed.
 * `after` is the last line of the log the browser has, and `have` lists the cards it needn't be sent again.
 */
async function answer(request: NextRequest, me: DuelViewer | null, token: string, known: string | null) {
  const query = request.nextUrl.searchParams;
  const view = await pollDuel(db, me, token, known, Number(query.get("after")) || 0);
  if (view === "gone") return Response.json(null, { status: 404 });
  if (view === "same") return new Response(null, { status: 204 });
  const have = new Set(query.get("have")?.split(",").map(Number));
  const cards = await loadDeckCards(db, cardsIn(view).filter((id) => !have.has(id)));
  return Response.json({ view, cards } satisfies DuelUpdate, { headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: NextRequest, { params }: RouteContext<"/api/duels/[token]">) {
  const query = request.nextUrl.searchParams;
  const watching = query.has("watch"); // then the token is the one for watching, which needs no account
  const me = watching ? null : await currentUser() ?? null;
  return me || watching ? answer(request, me, (await params).token, query.get("known")) : new Response(null, { status: 401 });
}

/** Everything people do in a duel. Answers with the new table, so whoever acts sees it at once. */
export async function POST(request: NextRequest, { params }: RouteContext<"/api/duels/[token]">) {
  const { token } = await params;
  const me = await currentUser();
  if (!me) return Response.json({ error: "Sign in first." }, { status: 401 });
  const action = DuelAction.safeParse(await request.json().catch(() => null));
  if (!action.success) return Response.json({ error: action.error.issues[0].message }, { status: 400 });
  try {
    await actInDuel(db, me, token, action.data);
  } catch (error) {
    if (error instanceof UserError) return Response.json({ error: error.message }, { status: 409 });
    throw error;
  }
  if (action.data.type === "deck") {
    const deck = await getDeck(db, me.id, action.data.deck);
    if (deck) after(() => warmImages(db, allIds(deck.doc)).catch(console.error)); // nobody waits for this
  }
  return action.data.type === "close" ? Response.json(null) : answer(request, me, token, null);
}
