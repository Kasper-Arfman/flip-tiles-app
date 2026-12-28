// Dark mode or light mode (Settings on the home screen): light unless the player chose dark. Saved on
// the device, apart from the progress, as the sound's choice (Reset progress sets it back: home.ts).
// Light mode puts the class light-mode on <html>; the dark looks (the Ranked screens and a level:
// tokens.css, ranked.css) are written for html:not(.light-mode).
import { Preferences } from "@capacitor/preferences";

const KEY = "theme-v1";
let dark = false;

export async function loadTheme() {
  try {
    const { value } = await Preferences.get({ key: KEY });
    dark = value === "dark";
  } catch {
    dark = false;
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
