export interface MonitorTopic {
  kind: 'vitals' | 'alerts';
  deviceId: string;
}

/**
 * Parses `monitors/{deviceId}/vitals` or `monitors/{deviceId}/alerts`.
 * Command topics and wildcards are rejected.
 */
export function parseMonitorTopic(topic: string): MonitorTopic | null {
  const parts = topic.split('/');
  if (parts.length !== 3 || parts[0] !== 'monitors') {
    return null;
  }
  const [, deviceId, channel] = parts;
  if (!deviceId || deviceId.includes('+') || deviceId.includes('#')) {
    return null;
  }
  if (channel !== 'vitals' && channel !== 'alerts') {
    return null;
  }
  return { kind: channel, deviceId };
}
