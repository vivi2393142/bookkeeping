import * as React from "react";

const PREFIX = "moneylog_swr_v1:";
const PRIVACY_KEY = "moneylog_privacy_hide_amounts";
const PRIVACY_EVENT = "moneylog-privacy-change";

export function readClientCache<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeClientCache<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function usePrivacyMask(): [boolean, () => void] {
  const [hidden, setHidden] = React.useState(false);

  React.useEffect(() => {
    try {
      setHidden(window.localStorage.getItem(PRIVACY_KEY) === "1");
    } catch {}
    const onSync = () => {
      try {
        setHidden(window.localStorage.getItem(PRIVACY_KEY) === "1");
      } catch {}
    };
    window.addEventListener(PRIVACY_EVENT, onSync);
    return () => window.removeEventListener(PRIVACY_EVENT, onSync);
  }, []);

  const toggle = React.useCallback(() => {
    setHidden((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(PRIVACY_KEY, next ? "1" : "0");
        window.dispatchEvent(new Event(PRIVACY_EVENT));
      } catch {}
      return next;
    });
  }, []);

  return [hidden, toggle];
}
