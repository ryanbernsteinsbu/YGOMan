"use client";

import { SunMoon } from "lucide-react";

/** Switches between light and dark, and remembers it. Until someone presses it, the app follows their device. */
export function ThemeButton() {
  function toggle() {
    const { dataset } = document.documentElement;
    const dark = dataset.theme ? dataset.theme === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    dataset.theme = dark ? "light" : "dark";
    document.cookie = `theme=${dataset.theme}; path=/; max-age=31536000; samesite=lax`; // a cookie, so the server's first page already has it
  }
  return <button className="btn" aria-label="Switch between light and dark" title="Switch between light and dark" onClick={toggle}><SunMoon /></button>;
}
