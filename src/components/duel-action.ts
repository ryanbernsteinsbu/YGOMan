import type { DuelAction, DuelUpdate } from "@/core/duels";

/** Does something in a duel. Returns what the table looks like now, or what went wrong. */
export async function sendDuelAction(token: string, action: DuelAction, query = ""): Promise<DuelUpdate | string | null> {
  try {
    const res = await fetch(`/api/duels/${token}?${query}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) });
    const body = await res.json().catch(() => null);
    return res.ok ? body : body?.error ?? "Something went wrong. Nothing was changed.";
  } catch {
    return "Couldn't reach the server. Try again.";
  }
}
