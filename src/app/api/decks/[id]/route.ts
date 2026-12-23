import { z } from "zod";
import { currentUser } from "@/core/auth";
import { DeckInput, saveDeck } from "@/core/decks";
import { UserError } from "@/core/errors";
import { db } from "@/db";

const Save = DeckInput.extend({
  version: z.number().int(),
  notes: z.string().max(20_000),
  shared: z.boolean(),
});

/** Autosave. A plain route, not a server action, so the browser can finish it while the page closes. */
export async function PUT(request: Request, { params }: RouteContext<"/api/decks/[id]">) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "You've been signed out. Sign in again to keep saving." }, { status: 401 });
  const id = Number((await params).id);
  const body = Save.safeParse(await request.json().catch(() => null));
  if (!body.success || !Number.isInteger(id) || id > 2 ** 31 - 1) return Response.json({ error: "This deck can't be saved as it is." }, { status: 400 });
  const { version, ...save } = body.data;
  try {
    return Response.json({ version: await saveDeck(db, me.id, id, version, save) });
  } catch (error) {
    if (error instanceof UserError) return Response.json({ error: error.message }, { status: 409 });
    throw error;
  }
}
