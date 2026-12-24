"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { isAttended } from "./attended";

/** Loads the page's data again now and then, while someone is looking at it. */
export function Refresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => { if (isAttended(10)) router.refresh(); }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
