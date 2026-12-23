"use client";

import { Check, Link as LinkIcon, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { copySharedDeck } from "@/app/actions";
import { saveListText } from "@/components/list-text";
import { useAction } from "@/components/use-action";

export function ShareActions({ token, signedIn, cube }: { token: string; signedIn: boolean; cube: boolean }) {
  const router = useRouter();
  const { run, pending, error } = useAction();
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {error && <p role="alert" className="error">{error}</p>}
      {!signedIn && <p className="text-muted">Have an account? Sign in and open this link again to save it.</p>}
      <button className="btn" onClick={async () => { await saveListText(window.location.href, "", null); setCopied(true); }}>{copied ? <Check /> : <LinkIcon />}{copied ? "Link copied" : "Copy link"}</button>
      {signedIn && <button className="btn-main" disabled={pending} onClick={() => run(() => copySharedDeck(token), (id) => router.push(`/${cube ? "cubes" : "decks"}/${id}`))}><Save />Save to my {cube ? "cubes" : "decks"}</button>}
    </div>
  );
}
