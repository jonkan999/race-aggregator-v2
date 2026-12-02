export type RaceListRpcParams = {
  p_country_code: string;
  p_page: number;
  p_page_size: number;
  p_county: string | null;
  p_origin_country: string | null;
  p_include_neighboring: boolean;
  p_neighbor_countries: string[] | null;
  p_race_type: string | null;
  p_date_from: string | null;
  p_date_to: string | null;
  p_month: number | null;
  p_distance_min_km: number | null;
  p_distance_max_km: number | null;
};

export type RaceListRpcResult = {
  total?: number;
  rows?: unknown[];
};

export type CachedRaceListFetch =
  | { ok: true; data: RaceListRpcResult }
  | { ok: false; reason: 'missing' | 'failed' };

export function toRaceListSearchParams(params: RaceListRpcParams): URLSearchParams {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value == null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      search.set(key, value.join(','));
      continue;
    }
    if (typeof value === 'boolean') {
      search.set(key, value ? 'true' : 'false');
      continue;
    }
    search.set(key, String(value));
  }
  return search;
}

export function isLocalPreviewHost(hostname: string | undefined) {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

/**
 * Try the same-origin cached API, retrying once on a transient failure.
 * `missing` means the function is not deployed (local preview). `failed` is a
 * production error; callers should not fall back to the public list RPC, which
 * would pull the list from Supabase in the browser.
 */
export async function fetchRaceListFromCachedApi(
  params: RaceListRpcParams,
  fetchImpl: typeof fetch = fetch,
  hostname?: string,
): Promise<CachedRaceListFetch> {
  let sawMissing = false;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const response = await fetchImpl(`/api/race-list?${toRaceListSearchParams(params).toString()}`, {
        headers: { accept: 'application/json' },
      });
      const contentType = response.headers.get('content-type') ?? '';
      if (response.ok && contentType.includes('application/json')) {
        return { ok: true, data: (await response.json()) as RaceListRpcResult };
      }
      if (response.status === 404) {
        sawMissing = true;
        break;
      }
      if (attempt === 1 && response.status >= 500) continue;
      return { ok: false, reason: 'failed' };
    } catch {
      if (attempt === 1) continue;
      return { ok: false, reason: isLocalPreviewHost(hostname) ? 'missing' : 'failed' };
    }
  }
  return { ok: false, reason: sawMissing ? 'missing' : 'failed' };
}
