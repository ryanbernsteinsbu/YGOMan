import type { NextRequest } from "next/server";
import { currentUser } from "@/core/auth";
import { isCardShared } from "@/core/decks";
import { cardImage } from "@/core/images";
import { db } from "@/db";

export async function GET(request: NextRequest, { params }: RouteContext<"/api/cards/[id]/image">) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id > 2 ** 31 - 1) return new Response(null, { status: 404 });
  if (!(await currentUser()) && !(await isCardShared(db, id))) return new Response(null, { status: 401 });
  const size = request.nextUrl.searchParams.get("size") === "full" ? "full" : "thumb";
  const image = await cardImage(db, id, size).catch((error) => console.error("Card image failed:", error));
  if (!image) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(image), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=2592000" },
  });
}
