import { currentUser } from "@/core/auth";
import { getCard } from "@/core/cards";
import { UserError } from "@/core/errors";
import { db } from "@/db";

export async function GET(_: Request, { params }: RouteContext<"/api/cards/[id]">) {
  if (!(await currentUser())) return new Response(null, { status: 401 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id > 2 ** 31 - 1) return new Response(null, { status: 404 });
  try {
    return Response.json(await getCard(db, id));
  } catch (error) {
    if (error instanceof UserError) return new Response(null, { status: 404 });
    throw error;
  }
}
