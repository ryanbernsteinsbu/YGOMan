/** In the order the button goes through them. `fantasy` is the dark fantasy look in app/fantasy.css. */
export const THEMES = ["light", "dark", "fantasy"] as const;
export type Theme = (typeof THEMES)[number];
export const isTheme = (name: string | undefined): name is Theme => (THEMES as readonly (string | undefined)[]).includes(name);
