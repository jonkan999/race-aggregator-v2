/** True when race-collector-v2 quarantined an organizer letter as the description. */
export function isFeaturedBlocked(row) {
  return row?.payload?.featured_blocked === true;
}
