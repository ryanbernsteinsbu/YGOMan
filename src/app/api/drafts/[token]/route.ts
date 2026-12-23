import type { NextRequest } from "next/server";
import { loadDeckCards } from "@/core/decks";
import { act, DraftAction, type DraftUpdate, pollDraft } from "@/core/drafts";
import { becomeGuest, draftViewer } from "@/core/draft-viewer";
import { UserError } from "@/core/errors";
import { db } from "@/db";

/**
 * The draft as this person sees it. Every open browser asks again each second: `known` is the key of the last
 * answer, so nothing is sent if nothing changed, and `have` lists cards the browser needn't be sent again.
 */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/drafts/[token]">) {
  const { token } = await params;
  const query = request.nextUrl.searchParams;
  const found = await pollDraft(db, await draftViewer(), token, query.get("known"));
  if (found === "gone") return new Response(null, { status: 404 });
  if (found === "same") return new Response(null, { status: 204 });
  const have = new Set(query.get("have")?.split(",").map(Number));
  const { turn, picked, event } = found.view;
  const shown = [...turn?.pack ?? [], ...picked, ...event?.log.flatMap((l) => l.ids) ?? [], ...event?.chosen ?? [], ...event?.step && event.step.kind !== "player" ? event.step.options.map((o) => o.value) : []];
  const cards = await loadDeckCards(db, shown.filter((id) => !have.has(id)));
  return Response.json({ ...found, cards } satisfies DraftUpdate, { headers: { "Cache-Control": "no-store" } });
}

/** Everything people do in a draft. The answer only says if it worked; the new state comes from GET. */
export async function POST(request: Request, { params }: RouteContext<"/api/drafts/[token]">) {
  const { token } = await params;
  const action = DraftAction.safeParse(await request.json().catch(() => null));
  if (!action.success) return Response.json({ error: action.error.issues[0].message }, { status: 400 });
  const viewer = await draftViewer();
  if (action.data.type === "join" && !viewer.userId) viewer.guestId ??= await becomeGuest();
  try {
    await act(db, viewer, token, action.data);
  } catch (error) {
    if (error instanceof UserError) return Response.json({ error: error.message }, { status: 409 });
    throw error;
  }
  return Response.json({});
}
