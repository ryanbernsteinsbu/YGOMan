let last = 0;
const note = () => { last = performance.now(); };
if (typeof window !== "undefined") for (const event of ["pointermove", "pointerdown", "keydown", "wheel"]) window.addEventListener(event, note, { passive: true, capture: true });

/**
 * If someone looked at this page and used it in the last minutes. Pages left open otherwise keep asking for news day and
 * night, and a hosted database that never sleeps uses up its free hours.
 */
export const isAttended = (minutes: number) => document.visibilityState === "visible" && performance.now() - last < minutes * 60_000;
