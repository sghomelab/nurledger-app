import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useColorScheme } from 'react-native';
import { colors, colorsDark, withAccent, type Palette } from './tokens';
import {
  getUiTheme,
  setUiTheme,
  type UiTheme,
  getAccent,
  setAccent as persistAccent,
  type AccentId,
} from '../repositories/uiSettingsRepository';

interface ThemeContextValue {
  /** The stored choice — 'system' follows the device scheme. */
  theme: UiTheme;
  /** The resolved dark/light state. */
  isDark: boolean;
  /** The active palette — screens style with this, never with the raw token objects. */
  colors: Palette;
  setTheme: (t: UiTheme) => void;
  /** The stored accent (issue #22) — overlays primary/primarySoft on the palette. */
  accent: AccentId;
  setAccent: (a: AccentId) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Theme provider (issue #22) — light/dark/system, persisted device-local in
 * the `settings` table.
 *
 * Mount it AFTER the DB bootstrap gate (the choice is read from SQLite, and
 * this app is offline-first — no theme fetch, no network). Default is 'light'
 * until the stored value loads, so first paint matches the app's historic look.
 *
 * Screens convert styles to a per-theme build (`useMemo` keyed on `colors`)
 * because `StyleSheet.create` at module scope would freeze light values.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const [theme, setThemeState] = useState<UiTheme>('light');
  const [accent, setAccentState] = useState<AccentId>('indigo');

  useEffect(() => {
    let cancelled = false;
    void Promise.all([getUiTheme(), getAccent()]).then(([t, a]) => {
      if (cancelled) return;
      setThemeState(t);
      setAccentState(a);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setTheme = useCallback((t: UiTheme) => {
    setThemeState(t);
    void setUiTheme(t);
  }, []);

  const setAccent = useCallback((a: AccentId) => {
    setAccentState(a);
    void persistAccent(a); // NOT setAccent — that would recurse into itself
  }, []);

  const isDark = theme === 'dark' || (theme === 'system' && systemScheme === 'dark');
  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      isDark,
      colors: withAccent(isDark ? colorsDark : colors, accent, isDark),
      setTheme,
      accent,
      setAccent,
    }),
    [theme, isDark, accent, setTheme, setAccent],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within <ThemeProvider>');
  return ctx;
}
