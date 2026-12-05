'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';

/** Follows the system light/dark setting. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider attribute="class" defaultTheme="system" enableSystem storageKey="chief-theme">
      {children}
    </NextThemesProvider>
  );
}
