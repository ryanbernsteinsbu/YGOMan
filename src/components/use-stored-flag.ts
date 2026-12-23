"use client";

import { useSyncExternalStore } from "react";

const subscribe = (changed: () => void) => {
  window.addEventListener("storage", changed);
  return () => window.removeEventListener("storage", changed);
};

/** An on/off choice this browser remembers. */
export function useStoredFlag(key: string, initial = false): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribe, () => (localStorage.getItem(key) ?? (initial ? "on" : "off")) === "on", () => initial);
  return [on, (next) => {
    localStorage.setItem(key, next ? "on" : "off");
    window.dispatchEvent(new StorageEvent("storage", { key })); // browsers only tell the other tabs
  }];
}
