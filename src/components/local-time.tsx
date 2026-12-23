"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};
/** A moment in the reader's own time zone. The server doesn't know it, so it sends UTC and the browser corrects it. */
export function LocalTime({ time, dayOnly }: { time: string; dayOnly?: boolean }) {
  const local = useSyncExternalStore(never, () => new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: dayOnly ? undefined : "short" }), () => null);
  return <time dateTime={time}>{local ?? (dayOnly ? time.slice(0, 10) : `${time.slice(0, 16).replace("T", " ")} UTC`)}</time>;
}
