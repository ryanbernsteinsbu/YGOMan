"use client";

import { useSyncExternalStore } from "react";

const pad = (n: number) => String(n).padStart(2, "0");
function localToday() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A due day. Only the browser knows the reader's time zone, so it decides whether the day has passed. */
export function DueDate({ date, lent }: { date: string; lent: boolean }) {
  const today = useSyncExternalStore(() => () => {}, localToday, () => null);
  const late = today !== null && date < today;
  // The "T00:00" makes this local midnight. Without it the date is read as UTC and can shift by a day.
  const text = today === null ? date : new Date(`${date}T00:00`).toLocaleDateString(undefined, { dateStyle: "medium" });
  return <span className={late && lent ? "text-danger" : ""}>{late ? "Was due" : "Due"} {text}</span>;
}
