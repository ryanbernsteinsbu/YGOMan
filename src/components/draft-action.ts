import type { DraftAction } from "@/core/drafts";

/** Does something in a draft. Returns what went wrong, or null. */
export async function sendDraftAction(token: string, action: DraftAction): Promise<string | null> {
  try {
    // keepalive lets a pick arrive even if the page closes right after the click.
    const res = await fetch(`/api/drafts/${token}`, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) });
    if (res.ok) return null;
    return (await res.json().catch(() => null))?.error ?? "Something went wrong. Nothing was changed.";
  } catch {
    return "Couldn't reach the server. Try again.";
  }
}
