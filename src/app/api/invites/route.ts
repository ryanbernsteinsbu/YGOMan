import { currentUser } from "@/core/auth";
import { listInvites } from "@/core/drafts";
import { db } from "@/db";

export async function GET() {
  const me = await currentUser();
  return me ? Response.json((await listInvites(db, me.id)).map((i) => i.token)) : new Response(null, { status: 401 });
}
