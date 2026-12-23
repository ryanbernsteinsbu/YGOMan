"use client";

import { useState, useTransition } from "react";
import type { Result } from "@/app/actions";

/** Runs a server action and keeps its pending state and error message. */
export function useAction() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function run<T>(action: () => Promise<Result<T>>, onDone?: (data: T) => void) {
    start(async () => {
      setError(null);
      const result = await action().catch(() => ({ ok: false as const, error: "Couldn't reach the server. Try again." }));
      if (result.ok) onDone?.(result.data);
      else setError(result.error);
    });
  }
  return { run, pending, error };
}
