import { browserLooksLikeBot } from './botDetection.mjs';
import { isSupabaseConfigured } from './supabase';

type RecordRaceDetailPageViewArgs = {
  siteKey: string;
  siteName: string;
  countryCode: string;
  localeCode: string;
  domainName: string;
  pagePath?: string | null;
  pageUrl?: string | null;
  referrer?: string | null;
};

export async function recordRaceDetailPageView({
  siteKey,
  siteName,
  countryCode,
  localeCode,
  domainName,
  pagePath,
  pageUrl,
  referrer,
}: RecordRaceDetailPageViewArgs): Promise<void> {
  if (!isSupabaseConfigured()) return;
  if (browserLooksLikeBot()) return;
  if (!siteKey.trim() || !countryCode.trim() || !domainName.trim()) return;

  try {
    const response = await fetch('/api/race-detail-page-view', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        siteKey,
        siteName,
        countryCode,
        localeCode,
        domainName,
        pagePath:
          pagePath ?? (typeof window !== 'undefined' ? window.location.pathname : null),
        pageUrl: pageUrl ?? (typeof window !== 'undefined' ? window.location.href : null),
        referrer: referrer ?? (typeof document !== 'undefined' ? document.referrer : null),
      }),
      keepalive: true,
    });
    if (!response.ok && response.status !== 204) {
      throw new Error(`race_detail_page_view_failed:${response.status}`);
    }
  } catch {
    // Tracking should never block the race-detail experience.
  }
}
