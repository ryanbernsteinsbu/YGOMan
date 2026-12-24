import { after, type NextRequest } from "next/server";
import { currentUser } from "@/core/auth";
import { allIds } from "@/core/deck-rules";
import { getDeck, loadDeckCards } from "@/core/decks";
import { actInDuel, cardsIn, DuelAction, type DuelUpdate, pollDuel, type RoomView, viewAfter } from "@/core/duels";
import { UserError } from "@/core/errors";
import { warmImages } from "@/core/images";
import { db } from "@/db";

/** `after` is the last line of the log the browser has, and `have` lists the cards it needn't be sent again. */
const lastLine = (request: NextRequest) => Number(request.nextUrl.searchParams.get("after")) || 0;
async function send(request: NextRequest, view: RoomView) {
  const have = new Set(request.nextUrl.searchParams.get("have")?.split(",").map(Number));
  const cards = await loadDeckCards(db, cardsIn(view).filter((id) => !have.has(id)));
  return Response.json({ view, cards } satisfies DuelUpdate, { headers: { "Cache-Control": "no-store" } });
}

/** The duel as this person may see it. `known` is the key of the last answer, so nothing is sent if nothing changed. */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/duels/[token]">) {
  const query = request.nextUrl.searchParams;
  const watching = query.has("watch"); // then the token is the one for watching, which needs no account
  const me = watching ? null : await currentUser() ?? null;
  if (!me && !watching) return new Response(null, { status: 401 });
  const view = await pollDuel(db, me, (await params).token, query.get("known"), lastLine(request));
  if (view === "gone") return Response.json(null, { status: 404 });
  return view === "same" ? new Response(null, { status: 204 }) : send(request, view);
}

/** Everything people do in a duel. Answers with the new table, so whoever acts sees it at once. */
export async function POST(request: NextRequest, { params }: RouteContext<"/api/duels/[token]">) {
  const { token } = await params;
  const me = await currentUser();
  if (!me) return Response.json({ error: "Sign in first." }, { status: 401 });
  const action = DuelAction.safeParse(await request.json().catch(() => null));
  if (!action.success) return Response.json({ error: action.error.issues[0].message }, { status: 400 });
  let row;
  try {
    row = await actInDuel(db, me, token, action.data);
  } catch (error) {
    if (error instanceof UserError) return Response.json({ error: error.message }, { status: 409 });
    throw error;
  }
  if (action.data.type === "deck") {
    const deck = await getDeck(db, me.id, action.data.deck);
    if (deck) after(() => warmImages(db, allIds(deck.doc)).catch(console.error)); // nobody waits for this
  }
  return row ? send(request, await viewAfter(db, row, me, lastLine(request))) : Response.json(null);
}
