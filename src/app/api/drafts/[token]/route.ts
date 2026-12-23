import { act, DraftAction } from "@/core/drafts";
import { announce, watchClock } from "@/core/draft-live";
import { becomeGuest, draftViewer } from "@/core/draft-viewer";
import { UserError } from "@/core/errors";
import { db } from "@/db";

/** Everything people do in a draft. The answer only says if it worked; the new state arrives through ./events. */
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
  if (action.data.type !== "select") {
    announce(token);
    await watchClock(token);
  }
  return Response.json({});
}
