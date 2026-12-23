"use client";

import { useEffect, useRef } from "react";

/** Asks before leaving while there is something to warn about. The browser's own Back button can't be stopped. */
export function useLeaveWarning(warnings: string[]) {
  const current = useRef(warnings);
  useEffect(() => { current.current = warnings; }, [warnings]);
  useEffect(() => {
    function onClick(e: MouseEvent) {
      const link = (e.target as Element).closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank" || link.download || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (!current.current.length || window.confirm(`Before you leave this deck:\n\n${current.current.slice(0, 8).join("\n")}\n\nLeave anyway?`)) return;
      e.preventDefault();
      e.stopPropagation();
    }
    // Closing the tab: browsers show their own wording.
    const onUnload = (e: BeforeUnloadEvent) => { if (current.current.length) e.preventDefault(); };
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onUnload);
    return () => { document.removeEventListener("click", onClick, true); window.removeEventListener("beforeunload", onUnload); };
  }, []);
}
