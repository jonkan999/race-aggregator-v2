import { useEffect, useRef, useState } from 'react';
import { loadMapbox } from '../lib/loadMapbox';

export default function RaceDetailMapIsland(props: {
  mapboxToken: string;
  latitude: number | null;
  longitude: number | null;
  zoom: number;
  markerLabel: string;
  mapNotConfiguredMessage: string;
  showMapLabel: string;
}) {
  const { mapboxToken, latitude, longitude, zoom, markerLabel, mapNotConfiguredMessage, showMapLabel } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const [activated, setActivated] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!activated) return;
    if (!mapboxToken.trim()) {
      setError(mapNotConfiguredMessage);
      return;
    }
    if (latitude == null || longitude == null || !containerRef.current) return;

    const container = containerRef.current;
    let cancelled = false;
    let map: { remove: () => void; off: (type: string, handler: () => void) => void } | null = null;
    let popup: { remove: () => void } | null = null;
    let onError: (() => void) | null = null;

    (async () => {
      try {
        const mapboxgl = await loadMapbox();
        if (cancelled) return;

        mapboxgl.accessToken = mapboxToken;
        const instance = new mapboxgl.Map({
          container,
          style: 'mapbox://styles/mapbox/light-v10',
          center: [longitude, latitude],
          zoom,
        });
        map = instance;
        instance.addControl(new mapboxgl.NavigationControl(), 'top-right');

        const nextPopup = new mapboxgl.Popup({
          offset: 20,
          focusAfterOpen: false,
          closeOnClick: false,
        }).setText(markerLabel);
        popup = nextPopup;
        new mapboxgl.Marker({ color: '#e2701b' })
          .setLngLat([longitude, latitude])
          .setPopup(nextPopup)
          .addTo(instance);

        onError = () => {
          if (!cancelled) setError(mapNotConfiguredMessage);
        };
        instance.on('error', onError);
        instance.on('load', () => {
          if (cancelled) return;
          instance.resize();
          nextPopup.addTo(instance);
          setReady(true);
          container.focus();
        });
      } catch (cause) {
        console.error('Race detail map failed to initialize', cause);
        if (!cancelled) setError(mapNotConfiguredMessage);
      }
    })();

    return () => {
      cancelled = true;
      if (map && onError) map.off('error', onError);
      popup?.remove();
      map?.remove();
    };
  }, [activated, latitude, longitude, mapNotConfiguredMessage, mapboxToken, markerLabel, zoom]);

  if (!mapboxToken.trim() || error) {
    return <div className="race-detail-map__fallback">{error ?? mapNotConfiguredMessage}</div>;
  }

  if (latitude == null || longitude == null) {
    return <div className="race-detail-map__fallback" />;
  }

  const actionLabel = showMapLabel.trim();
  const accessibleName = [actionLabel, markerLabel.trim()].filter(Boolean).join(', ');

  return (
    <div className="race-detail-map__canvas">
      {ready ? null : (
        <button
          type="button"
          className="race-detail-map__activate"
          data-testid="race-detail-map-activate"
          aria-busy={activated}
          aria-label={accessibleName || undefined}
          disabled={activated}
          onClick={() => setActivated(true)}
        >
          <svg className="race-detail-map__pin" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="currentColor"
              d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z"
            />
          </svg>
          {markerLabel.trim() ? <span className="race-detail-map__place">{markerLabel}</span> : null}
          {actionLabel ? (
            <span className="race-detail-map__activate-label">
              {activated ? <span className="race-detail-map__spinner" aria-hidden="true" /> : null}
              {actionLabel}
            </span>
          ) : null}
        </button>
      )}
      <div
        ref={containerRef}
        className="race-detail-map__live"
        tabIndex={activated ? -1 : undefined}
        aria-label={activated ? markerLabel : undefined}
        aria-busy={activated && !ready}
      />
    </div>
  );
}
