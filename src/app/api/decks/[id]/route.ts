import { z } from "zod";
import { currentUser } from "@/core/auth";
import { saveDeck } from "@/core/decks";
import { UserError } from "@/core/errors";
import { db } from "@/db";

const Save = z.object({
  version: z.number().int(),
  name: z.string().trim().max(100).transform((name) => name || "Untitled deck"),
  notes: z.string().max(20_000),
  shared: z.boolean(),
  doc: z.object({
    format: z.string(),
    pointCap: z.number().int().min(0).max(100_000),
    zones: z.record(z.string(), z.array(z.number().int().positive()).max(400)),
    flags: z.record(z.string().regex(/^\d+$/), z.array(z.string().max(40)).max(30)),
  }),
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
