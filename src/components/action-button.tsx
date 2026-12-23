"use client";

import type { ReactNode } from "react";
import type { Result } from "@/app/actions";
import { useAction } from "./use-action";

export function ActionButton({ action, confirm, className = "btn", children }: {
  action: () => Promise<Result<unknown>>; confirm?: string; className?: string; children: ReactNode;
}) {
  const { run, pending, error } = useAction();
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button className={className} disabled={pending} onClick={() => (!confirm || window.confirm(confirm)) && run(action)}>
        {children}
      </button>
      {error && <span role="alert" className="error">{error}</span>}
    </span>
  );
}
