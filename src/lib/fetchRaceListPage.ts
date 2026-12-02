import { getSupabaseBrowserClient } from './supabase';
import {
  fetchRaceListFromCachedApi,
  type RaceListRpcParams,
  type RaceListRpcResult,
} from './fetchRaceListFromCachedApi';

export type { RaceListRpcParams, RaceListRpcResult };

/**
 * Prefer the same-origin cached API so repeat visits and bots hit the CDN.
 * Fall back to the public list RPC only when the function is missing (local
 * preview). Production failures are surfaced so browsers do not pull the list
 * from Supabase.
 */
export async function fetchRaceListPage(params: RaceListRpcParams): Promise<RaceListRpcResult> {
  const hostname = typeof window === 'undefined' ? undefined : window.location.hostname;
  const cached = await fetchRaceListFromCachedApi(params, fetch, hostname);
  if (cached.ok) return cached.data;
  if (cached.reason === 'failed') {
    throw new Error('race-list API failed');
  }

  const sb = getSupabaseBrowserClient();
  const { data, error } = await sb.rpc('get_races_list_page', params);
  if (error) throw error;
  return data as RaceListRpcResult;
}
