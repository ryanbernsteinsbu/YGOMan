import type { NextRequest } from "next/server";
import { currentUser } from "@/core/auth";
import { DeckQuery, searchDeckCards } from "@/core/deck-search";
import { UserError } from "@/core/errors";
import { db } from "@/db";

/** Card search for the deckbuilder. `q` is a DeckQuery as JSON. */
export async function GET(request: NextRequest) {
  if (!(await currentUser())) return new Response(null, { status: 401 });
  try {
    const query = DeckQuery.safeParse(JSON.parse(request.nextUrl.searchParams.get("q") ?? ""));
    if (!query.success) return new Response(null, { status: 400 });
    return Response.json(await searchDeckCards(db, query.data));
  } catch (error) {
    if (error instanceof UserError || error instanceof SyntaxError) return new Response(null, { status: 400 });
    throw error;
  }
}
