"use client";

import { SunMoon } from "lucide-react";
import { isTheme, THEMES } from "./themes";

/** Goes from light to dark to dark fantasy, and remembers it. Until someone presses it, the app follows their device. */
export function ThemeButton() {
  function next() {
    const { dataset } = document.documentElement;
    const now = isTheme(dataset.theme) ? dataset.theme : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    dataset.theme = THEMES[(THEMES.indexOf(now) + 1) % THEMES.length];
    document.cookie = `theme=${dataset.theme}; path=/; max-age=31536000; samesite=lax`; // a cookie, so the server's first page already has it
  }
  return <button className="btn" aria-label="Change the theme" title="Change the theme: light, dark or dark fantasy" onClick={next}><SunMoon /></button>;
}
