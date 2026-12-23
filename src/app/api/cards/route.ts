import type { NextRequest } from "next/server";
import { currentUser } from "@/core/auth";
import { searchCards } from "@/core/cards";
import { db } from "@/db";

export async function GET(request: NextRequest) {
  if (!(await currentUser())) return new Response(null, { status: 401 });
  return Response.json(await searchCards(db, request.nextUrl.searchParams.get("q")?.slice(0, 100) ?? ""));
}
