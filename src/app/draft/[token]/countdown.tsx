"use client";

import { useEffect, useState } from "react";

/** Seconds until `deadline`, which is on this browser's own clock. */
export function useSecondsLeft(deadline: number, of: number) {
  const [left, setLeft] = useState(of);
  useEffect(() => {
    const update = () => setLeft(Math.max(0, Math.ceil((deadline - performance.now()) / 1000)));
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [deadline]);
  return left;
}
