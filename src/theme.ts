// Dark mode or light mode (Settings on the home screen): dark unless the player chose light. Saved on
// the device, apart from the progress (Reset progress keeps it), as the sound's choice.
// Light mode puts the class light-mode on <html>; the dark looks (for now the Ranked screens:
// tokens.css, ranked.css) are written for html:not(.light-mode).
import { Preferences } from "@capacitor/preferences";

const KEY = "theme-v1";
let dark = true;

export async function loadTheme() {
  try {
    const { value } = await Preferences.get({ key: KEY });
    dark = value !== "light";
  } catch {
    dark = true;
  }
  apply();
}

export const darkMode = () => dark;

export function setDarkMode(value: boolean) {
  dark = value;
  apply();
  void Preferences.set({ key: KEY, value: dark ? "dark" : "light" }).catch(() => {});
}

function apply() {
  document.documentElement.classList.toggle("light-mode", !dark);
}
