"use client";

import { LogIn } from "lucide-react";
import { createAuthClient } from "better-auth/react";
import { useState } from "react";

const client = createAuthClient();
const DEV_PASSWORD = "local-development";

export function SignIn({ google, dev, after }: { google: boolean; dev: boolean; after: string }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function withGoogle() {
    setPending(true);
    const { error } = await client.signIn.social({ provider: "google", callbackURL: after });
    if (error) { setError("Google sign-in didn't start. Try again."); setPending(false); }
  }

  async function withName(name: string) {
    setPending(true);
    const login = { email: `${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-")}@example.com`, password: DEV_PASSWORD };
    const known = await client.signIn.email(login);
    const { error } = known.error ? await client.signUp.email({ ...login, name }) : known;
    if (error) { setError(error.message ?? "Sign-in failed."); setPending(false); return; }
    window.location.assign(after); // a full load drops the last user's cached pages
  }

  return (
    <div className="grid gap-4">
      {google
        ? <button className="btn-main min-h-12 text-base" disabled={pending} onClick={withGoogle}><LogIn />Continue with Google</button>
        : <p className="panel p-4 text-sm">Google sign-in isn&apos;t set up yet. The README explains how to add the keys.</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {dev && (
        <form className="panel grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); void withName(String(new FormData(e.currentTarget).get("name"))); }}>
          <label className="label">Test user, only while developing
            <input name="name" required className="field" placeholder="Any name" />
          </label>
          <button className="btn" disabled={pending}><LogIn />Sign in as test user</button>
        </form>
      )}
    </div>
  );
}
