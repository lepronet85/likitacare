import { computed, effect, Injectable, inject, signal, untracked } from '@angular/core';
import { formatDuration } from './format';
import { MonitorStore } from './monitor-store.service';
import { hasNewAudibleAlarm, isMuteActive, selectAlarmSound, type AlarmSoundKind } from './sound-logic';

const MUTE_DURATION_MS = 120_000;

export type SoundStateKind = 'disabled' | 'idle' | 'muted' | 'playing';

export interface SoundStateView {
  kind: SoundStateKind;
  label: string;
  remainingLabel: string | null;
}

/**
 * Sound alarm state machine.
 *
 * - Critical alarms loop alarm-critical.wav while active and not acknowledged.
 * - Technical alarms loop alarm-technical.wav (lower priority).
 * - Only one sound at a time: critical wins over technical.
 * - Browsers require a user gesture before playing audio: `enable()` is called
 *   by the "Activer le son" button and unlocks both audio elements.
 * - "Couper 2 min" mutes all current alarms; a new audible alarm cancels the
 *   mute immediately; when the timer expires the sound resumes if still needed.
 */
@Injectable({ providedIn: 'root' })
export class AlarmSoundService {
  private readonly store = inject(MonitorStore);

  private readonly criticalAudio = this.createAudio('/sounds/alarm-critical.wav');
  private readonly technicalAudio = this.createAudio('/sounds/alarm-technical.wav');
  private mutedAlarmIds = new Set<string>();

  readonly enabled = signal(false);
  readonly muteUntil = signal<number | null>(null);

  /** Sound that should play for the current alarms (before mute/activation). */
  readonly desiredSound = computed<AlarmSoundKind | null>(() => selectAlarmSound(this.store.activeAlarms()));

  readonly isMuted = computed(() => isMuteActive(this.store.clock(), this.muteUntil()));

  readonly mutedRemainingMs = computed(() => {
    const until = this.muteUntil();
    if (until === null) {
      return 0;
    }
    return Math.max(0, until - this.store.clock());
  });

  /** Sound actually playing right now (enabled + alarm needed + not muted). */
  readonly currentSound = computed<AlarmSoundKind | null>(() => {
    if (!this.enabled() || this.isMuted()) {
      return null;
    }
    return this.desiredSound();
  });

  /** True when an alarm needs sound but the browser audio is not activated yet. */
  readonly needsActivation = computed(() => !this.enabled() && this.desiredSound() !== null);

  readonly state = computed<SoundStateView>(() => {
    if (!this.enabled()) {
      return { kind: 'disabled', label: 'Son désactivé', remainingLabel: null };
    }
    if (this.isMuted()) {
      return {
        kind: 'muted',
        label: 'Son coupé',
        remainingLabel: formatDuration(this.mutedRemainingMs()),
      };
    }
    if (this.currentSound() !== null) {
      return { kind: 'playing', label: 'Alarme sonore', remainingLabel: null };
    }
    return { kind: 'idle', label: 'Son actif', remainingLabel: null };
  });

  constructor() {
    this.criticalAudio?.setAttribute('preload', 'auto');
    this.technicalAudio?.setAttribute('preload', 'auto');

    // Playback side effect: play exactly the selected sound, stop the other.
    effect(() => {
      const target = this.currentSound();
      this.syncAudio(target);
    });

    // Mute supervision: expiry, new alarm relaunch, all alarms cleared.
    effect(() => {
      const until = this.muteUntil();
      if (until === null) {
        return;
      }
      const clock = this.store.clock();
      const alarms = this.store.activeAlarms();
      if (selectAlarmSound(alarms) === null) {
        untracked(() => this.cancelMute());
        return;
      }
      if (hasNewAudibleAlarm(alarms, this.mutedAlarmIds)) {
        untracked(() => this.cancelMute());
        return;
      }
      if (clock >= until) {
        untracked(() => this.cancelMute());
      }
    });
  }

  /** Called by the "Activer le son" button (user gesture required by browsers). */
  enable(): void {
    if (this.enabled()) {
      return;
    }
    this.enabled.set(true);
    const target = this.currentSound();
    if (target !== null) {
      this.syncAudio(target);
      // Silently unlock the other audio element during the same gesture.
      const other = target === 'critical' ? this.technicalAudio : this.criticalAudio;
      this.unlockSilently(other);
    } else {
      this.unlockSilently(this.criticalAudio);
      this.unlockSilently(this.technicalAudio);
    }
  }

  /** "Couper le son 2 min": mutes current alarms; new alarms cancel the mute. */
  muteForTwoMinutes(): void {
    if (!this.enabled() || this.store.activeAlarms().length === 0) {
      return;
    }
    this.mutedAlarmIds = new Set(
      this.store
        .activeAlarms()
        .filter((alarm) => alarm.active && alarm.acknowledgedAt === null)
        .map((alarm) => alarm.alertId),
    );
    this.muteUntil.set(this.store.clock() + MUTE_DURATION_MS);
    this.syncAudio(null);
  }

  /** Manual unmute (and internal reset when the mute expires or a new alarm appears). */
  cancelMute(): void {
    this.muteUntil.set(null);
    this.mutedAlarmIds = new Set();
    this.syncAudio(this.currentSound());
  }

  private syncAudio(target: AlarmSoundKind | null): void {
    if (target === 'critical') {
      this.stopAudio(this.technicalAudio);
      this.playAudio(this.criticalAudio);
    } else if (target === 'technical') {
      this.stopAudio(this.criticalAudio);
      this.playAudio(this.technicalAudio);
    } else {
      this.stopAudio(this.criticalAudio);
      this.stopAudio(this.technicalAudio);
    }
  }

  private playAudio(audio: HTMLAudioElement | null): void {
    if (!audio) {
      return;
    }
    audio.loop = true;
    audio.muted = false;
    if (!audio.paused) {
      return;
    }
    try {
      const result = audio.play();
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          // Autoplay policy blocked playback: ask for activation again.
          if (this.enabled()) {
            this.enabled.set(false);
          }
        });
      }
    } catch {
      if (this.enabled()) {
        this.enabled.set(false);
      }
    }
  }

  private stopAudio(audio: HTMLAudioElement | null): void {
    if (!audio) {
      return;
    }
    if (!audio.paused) {
      audio.pause();
    }
    if (audio.muted && audio.currentTime === 0) {
      return;
    }
    if (audio.currentTime !== 0) {
      try {
        audio.currentTime = 0;
      } catch {
        // Ignore media errors on an unloaded element.
      }
    }
  }

  private unlockSilently(audio: HTMLAudioElement | null): void {
    if (!audio) {
      return;
    }
    audio.muted = true;
    try {
      const result = audio.play();
      const reset = (): void => {
        // If the element started playing for real in the meantime, keep it playing.
        if (!audio.muted) {
          return;
        }
        audio.pause();
        audio.currentTime = 0;
        audio.muted = false;
      };
      if (result && typeof result.then === 'function') {
        result.then(reset).catch(() => {
          audio.muted = false;
        });
      } else {
        reset();
      }
    } catch {
      audio.muted = false;
    }
  }

  private createAudio(src: string): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') {
      return null;
    }
    const audio = new Audio();
    audio.src = src;
    audio.loop = true;
    audio.preload = 'auto';
    return audio;
  }
}
