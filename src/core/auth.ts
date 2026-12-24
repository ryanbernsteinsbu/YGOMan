import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getSessionCookie } from "better-auth/cookies";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import * as schema from "@/db/schema";

const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = process.env;
export const hasGoogle = Boolean(clientId && clientSecret);
/** Lets you try the app without Google keys. Never available in a production build. */
export const hasDevLogin = process.env.NODE_ENV === "development";

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "pg", schema }),
  socialProviders: clientId && clientSecret ? { google: { clientId, clientSecret } } : {},
  emailAndPassword: { enabled: hasDevLogin },
});

type User = typeof auth.$Infer.Session.user;
const REMEMBER_MS = 60_000;
const MAX_REMEMBERED = 200;
/** Who a session cookie belongs to. An open duel asks every second, and that shouldn't be a query each time. */
const remembered = new Map<string, { user: User; until: number }>();

// shortcut: a session ended on another device still works for a minute, shorten REMEMBER_MS if that ever matters
export const currentUser = cache(async () => {
  const all = await headers();
  const cookie = getSessionCookie(all); // signed, so nobody can make up one that is in here
  if (!cookie) return undefined;
  const known = remembered.get(cookie);
  if (known && known.until > Date.now()) return known.user;
  remembered.delete(cookie);
  const user = (await auth.api.getSession({ headers: all }))?.user;
  if (user) remembered.set(cookie, { user, until: Date.now() + REMEMBER_MS });
  if (remembered.size > MAX_REMEMBERED) remembered.delete(remembered.keys().next().value!);
  return user;
});

export async function requireUser() {
  return (await currentUser()) ?? redirect("/login");
}
