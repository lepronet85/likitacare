import type { AlarmView } from './models';

export type AlarmSoundKind = 'critical' | 'technical';

/** An alarm that should produce sound: still active and not acknowledged yet. */
export function isAudibleAlarm(alarm: AlarmView): boolean {
  return alarm.active && alarm.acknowledgedAt === null && (alarm.severity === 'critical' || alarm.type === 'technical');
}

/**
 * Picks the single sound to play: critical alarms have priority over
 * technical ones. Returns null when no alarm requires sound.
 */
export function selectAlarmSound(alarms: AlarmView[]): AlarmSoundKind | null {
  let hasTechnical = false;
  for (const alarm of alarms) {
    if (!isAudibleAlarm(alarm)) {
      continue;
    }
    if (alarm.severity === 'critical') {
      return 'critical';
    }
    if (alarm.type === 'technical') {
      hasTechnical = true;
    }
  }
  return hasTechnical ? 'technical' : null;
}

/**
 * A new audible alarm (raised while the sound was muted) must immediately
 * relaunch the sound, even if alarms that existed at mute time are still active.
 */
export function hasNewAudibleAlarm(alarms: AlarmView[], mutedAlarmIds: ReadonlySet<string>): boolean {
  return alarms.some((alarm) => isAudibleAlarm(alarm) && !mutedAlarmIds.has(alarm.alertId));
}

export function isMuteActive(clockMs: number, muteUntil: number | null): boolean {
  return muteUntil !== null && clockMs < muteUntil;
}
