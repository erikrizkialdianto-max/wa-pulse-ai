export interface DisconnectTracker {
  offlineSince: number | null;
  alerted: boolean;
}

/** Keputusan per tick scheduler: "alert" bila offline melewati ambang dan belum pernah diperingatkan episode ini. */
export function disconnectAlertDue(
  tracker: DisconnectTracker,
  now: number,
  thresholdMs = 5 * 60_000,
): boolean {
  return tracker.offlineSince !== null && !tracker.alerted && now - tracker.offlineSince >= thresholdMs;
}
