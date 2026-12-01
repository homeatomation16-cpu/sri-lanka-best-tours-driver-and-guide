"use client";

// Navbar button that switches the website between light and dark (remembered for a year).
// Only shown when Admin → Theme allows visitors to choose.
import { createContext, useContext, useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { THEME_COOKIE, type ThemeMode } from "@/lib/themeDefaults";
import { useTheme } from "next-themes";

const ModeCtx = createContext<ThemeMode>("visitor");
export const ThemeModeProvider = ModeCtx.Provider;

export default function ThemeToggle({ className = "" }: { className?: string }) {
  const mode = useContext(ModeCtx);
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Only trust the theme after mount: the server can't know it, so the first render must match the server HTML.
  const dark = mounted && resolvedTheme === "dark";
  if (mode !== "visitor") return null;

  const toggle = () => {
    const next = dark ? "light" : "dark";
    setTheme(next);
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; SameSite=Lax`;
  };

  return (
    <button type="button" onClick={toggle} aria-label={dark ? "Light mode" : "Dark mode"} title={dark ? "Light mode" : "Dark mode"} className={className}>
      {mounted && (dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />)}
    </button>
  );
}
