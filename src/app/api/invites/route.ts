import { currentUser } from "@/core/auth";
import { listInvites } from "@/core/drafts";
import { listDuelInvites } from "@/core/duels";
import { markOnline } from "@/core/friends";
import { db } from "@/db";

export async function GET() {
  const me = await currentUser();
  if (!me) return new Response(null, { status: 401 });
  await markOnline(db, me.id);
  return Response.json((await Promise.all([listInvites(db, me.id), listDuelInvites(db, me.id)])).flat().map((i) => i.token));
}
