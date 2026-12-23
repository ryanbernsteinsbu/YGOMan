import type { NextRequest } from "next/server";
import { currentUser } from "@/core/auth";
import { relatedCards } from "@/core/deck-search";
import { UserError } from "@/core/errors";
import { db } from "@/db";

/** Cards that belong with this one, in `format` if one is given. */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/cards/[id]/related">) {
  if (!(await currentUser())) return new Response(null, { status: 401 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id > 2 ** 31 - 1) return new Response(null, { status: 404 });
  try {
    return Response.json(await relatedCards(db, id, request.nextUrl.searchParams.get("format")));
  } catch (error) {
    if (error instanceof UserError) return new Response(null, { status: 404 });
    throw error;
  }
}
