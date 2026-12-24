"use client";

import { SunMoon } from "lucide-react";
import { type Theme, THEMES } from "./themes";

/** Goes from light to dark to dark fantasy, and remembers it. Until someone presses it, it is dark fantasy. */
export function ThemeButton() {
  function next() {
    const { dataset } = document.documentElement;
    dataset.theme = THEMES[(THEMES.indexOf(dataset.theme as Theme) + 1) % THEMES.length];
    document.cookie = `theme=${dataset.theme}; path=/; max-age=31536000; samesite=lax`; // a cookie, so the server's first page already has it
  }
  return <button className="btn" aria-label="Change the theme" title="Change the theme: light, dark or dark fantasy" onClick={next}><SunMoon /></button>;
}
