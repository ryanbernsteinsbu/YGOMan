import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { currentUser } from "./auth";
import type { Viewer } from "./drafts";

const COOKIE = "draft-guest";
// The cookie proves who a guest is, so others only ever see its hash.
const guestId = (secret: string) => `guest-${createHash("sha256").update(secret).digest("hex").slice(0, 24)}`;

/** Who is looking at a draft: an account, a guest, or both, for a guest who signed in later. */
export async function draftViewer(): Promise<Viewer> {
  const [user, jar] = await Promise.all([currentUser(), cookies()]);
  const secret = jar.get(COOKIE)?.value;
  const guest = secret ? guestId(secret) : null;
  return { userId: user?.id ?? null, name: user?.name ?? null, guestId: guest };
}

/** Gives this browser a guest identity. Only works where cookies can be set. */
export async function becomeGuest() {
  const secret = randomBytes(24).toString("base64url");
  (await cookies()).set(COOKIE, secret, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 90 * 24 * 60 * 60 });
  return guestId(secret);
}
