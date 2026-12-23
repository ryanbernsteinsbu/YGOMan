import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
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

export const currentUser = cache(async () => (await auth.api.getSession({ headers: await headers() }))?.user);

export async function requireUser() {
  return (await currentUser()) ?? redirect("/login");
}
