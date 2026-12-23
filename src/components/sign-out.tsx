"use client";

import { createAuthClient } from "better-auth/react";

const client = createAuthClient();

async function signOut() {
  await client.signOut();
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load drops the last user's cached pages
  window.location.assign("/login");
}

export function SignOut() {
  return <button className="btn" onClick={signOut}>Sign out</button>;
}
