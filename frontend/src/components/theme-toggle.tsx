"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";

import { nextTheme, parseTheme, resolveTheme, THEME_STORAGE_KEY, type ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";

const listeners = new Set<() => void>();
let stored: ThemePreference | null = null;

function getSnapshot(): ThemePreference {
  if (stored) return stored;
  try {
    stored = parseTheme(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    stored = "system";
  }
  return stored;
}

function getServerSnapshot(): ThemePreference {
  return "system";
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function setPreference(value: ThemePreference) {
  stored = value;
  try {
    localStorage.setItem(THEME_STORAGE_KEY, value);
  } catch {
    // Storage may be unavailable; the choice still applies for this session.
  }
  for (const listener of listeners) listener();
}

export function ThemeInit() {
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      let pref: ThemePreference = "system";
      try {
        pref = parseTheme(localStorage.getItem(THEME_STORAGE_KEY));
      } catch {
        // Storage may be unavailable; fall back to the system preference.
      }
      const dark = resolveTheme(pref, media.matches) === "dark";
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);
  return null;
}

export function ThemeToggle({ className }: { className?: string }) {
  const pref = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = resolveTheme(pref, media.matches) === "dark";
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
    };
    apply();
    if (pref !== "system") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [pref]);

  const next = nextTheme(pref);
  const label = `Theme: ${pref}. Use ${next}`;
  const Icon = pref === "light" ? Sun : pref === "dark" ? Moon : Monitor;

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => setPreference(next)}
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <Icon className="size-4" />
    </button>
  );
}
