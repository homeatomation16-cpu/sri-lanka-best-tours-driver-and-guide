"use client";

import { ThemeProvider } from "next-themes";
import type { ReactNode } from "react";

// Sets both the `dark` class (Tailwind / globals.css) and `data-theme` (theme.css rules).
// When Admin → Theme forces light or dark, that mode is locked in with forcedTheme.
export default function ThemeProviders({ children, forced }: { children: ReactNode; forced?: "light" | "dark" }) {
  return (
    <ThemeProvider attribute={["class", "data-theme"]} defaultTheme="system" enableSystem forcedTheme={forced} disableTransitionOnChange>
      {children}
    </ThemeProvider>
  );
}
