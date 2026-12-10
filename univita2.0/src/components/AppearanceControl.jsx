import React, { useLayoutEffect } from 'react';

// The administrative workspace now uses a fixed light appearance.
// Keep the existing exported integration points to avoid changing auth or routing.
export const resolveAppearance = () => 'light';
export function clearLocalStoragePreservingAppearance(storage = window.localStorage) {
  storage.clear();
}
export function AppearanceProvider({ children }) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-uv-theme', 'light');
    return () => root.removeAttribute('data-uv-theme');
  }, []);
  return <>{children}</>;
}
export function useWorkspaceScope(enabled) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (enabled) root.setAttribute('data-uv-app', 'active');
    else root.removeAttribute('data-uv-app');
    return () => root.removeAttribute('data-uv-app');
  }, [enabled]);
}
// Compatibility for any remaining consumers outside the supplied source.
export function AppearanceControl() { return null; }
