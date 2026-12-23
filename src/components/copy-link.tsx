"use client";

import { Check, Link as LinkIcon } from "lucide-react";
import { useState } from "react";
import { saveListText } from "./list-text";

/** Copies the address of a page of this app. */
export function CopyLink({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  return <button className="btn justify-self-start" onClick={async () => { await saveListText(new URL(path, window.location.href).href, "", null); setCopied(true); }}>{copied ? <Check /> : <LinkIcon />}{copied ? "Link copied" : "Copy link"}</button>;
}
