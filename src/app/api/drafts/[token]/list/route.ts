import type { NextRequest } from "next/server";
import { writeDraftedList } from "@/core/drafts";
import { draftViewer } from "@/core/draft-viewer";
import { UserError } from "@/core/errors";
import { db } from "@/db";

/** Your picks as a deck list. A route and not a server action, because guests may use it. */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/drafts/[token]/list">) {
  try {
    return new Response(await writeDraftedList(db, await draftViewer(), (await params).token, request.nextUrl.searchParams.get("format") ?? ""));
  } catch (error) {
    if (error instanceof UserError) return new Response(error.message, { status: 409 });
    throw error;
  }
}
