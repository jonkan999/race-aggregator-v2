type MapboxNamespace = typeof import('mapbox-gl').default;

let loading: Promise<MapboxNamespace> | null = null;

/**
 * Load Mapbox GL and its CSS as a separate chunk. Call this only after a
 * visitor asks for the map, or after the calendar map pane is actually shown.
 * Importing the module evaluates Mapbox and blocks the main thread, so it must
 * stay out of the initial race-page and calendar bundles.
 */
export function loadMapbox(): Promise<MapboxNamespace> {
  if (!loading) {
    loading = import('mapbox-gl').then(async (mod) => {
      await import('mapbox-gl/dist/mapbox-gl.css');
      return mod.default ?? (mod as unknown as MapboxNamespace);
    });
  }
  return loading;
}
