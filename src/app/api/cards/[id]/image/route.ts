import type { NextRequest } from "next/server";
import { isCardShared } from "@/core/decks";
import { isCardInDraft } from "@/core/drafts";
import { draftViewer } from "@/core/draft-viewer";
import { isCardInDuel } from "@/core/duels";
import { cardImage } from "@/core/images";
import { isCardInReplay } from "@/core/replays";
import { db } from "@/db";

async function mayLoad(id: number) {
  const { userId, guestId } = await draftViewer();
  return userId !== null || await isCardShared(db, id) || await isCardInReplay(db, id) || await isCardInDuel(db, id) || (guestId !== null && await isCardInDraft(db, guestId, id));
}

export async function GET(request: NextRequest, { params }: RouteContext<"/api/cards/[id]/image">) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id > 2 ** 31 - 1) return new Response(null, { status: 404 });
  if (!(await mayLoad(id))) return new Response(null, { status: 401 });
  const size = request.nextUrl.searchParams.get("size") === "full" ? "full" : "thumb";
  const image = await cardImage(db, id, size).catch((error) => console.error("Card image failed:", error));
  if (!image) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(image), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=2592000", "Vercel-CDN-Cache-Control": "max-age=31536000" },
  });
}
