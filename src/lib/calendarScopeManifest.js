import { createHash } from 'node:crypto';
import path from 'node:path';

export function calendarScopeManifestDir() {
  const override = process.env.CALENDAR_SCOPE_MANIFEST_DIR?.trim();
  if (override) return override;
  return path.join(process.cwd(), '.cache', 'calendar-scope-manifest');
}

export function normalizeCalendarPathname(pathname) {
  const value = String(pathname || '/');
  if (value === '/') return '/';
  const withLeading = value.startsWith('/') ? value : `/${value}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export function calendarScopeManifestFile(pathname) {
  const normalized = normalizeCalendarPathname(pathname);
  const name = createHash('sha1').update(normalized).digest('hex');
  return path.join(calendarScopeManifestDir(), `${name}.json`);
}

export function distHtmlForPathname(distDir, pathname) {
  const normalized = normalizeCalendarPathname(pathname);
  if (normalized === '/') return path.join(distDir, 'index.html');
  const relative = normalized.replace(/^\/+|\/+$/g, '');
  return path.join(distDir, relative, 'index.html');
}
