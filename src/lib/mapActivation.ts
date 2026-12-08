/** Matches the list CSS that hides `.map-placeholder` until the mobile toggle. */
export const CALENDAR_MAP_NARROW_MEDIA = '(max-width: 56em)';

/**
 * Calendar Mapbox should boot only when the map pane is on screen.
 * Narrow layouts keep the map `display: none` until the mobile toggle;
 * wide layouts show it unless the desktop toggle has closed it.
 * With neither flag, the island is unmanaged and loads as before.
 */
export function shouldActivateCalendarMap(input: {
  narrowLayout: boolean;
  mobileMapOpen?: boolean;
  desktopMapOpen?: boolean;
}): boolean {
  if (input.mobileMapOpen == null && input.desktopMapOpen == null) return true;
  return input.narrowLayout ? input.mobileMapOpen === true : input.desktopMapOpen !== false;
}
