import * as Location from 'expo-location';
import * as Haptics from 'expo-haptics';
import { createIncidentReport } from '@/lib/api/incidents';
import { triggerNearbyGuardAlert } from '@/lib/api/sosAlert';
import { getActivePatrol } from '@/lib/services/patrolDb';
import { flushAllPatrolPending } from '@/lib/services/patrolGpsSync';
import { toFrappeDateTime } from '@/lib/utils/date';
import { callEmergencyNumber, type EmergencyCallResult } from '@/lib/utils/emergencyCall';
import { startSosFollow } from '@/lib/services/locationPing';

// Resolved lazily so the app still boots in runtimes that don't include the
// native module (Expo Go, a stale dev client). When unavailable, SOS becomes a
// silent no-op until the user rebuilds the dev client.
type VolumeListener = { remove: () => void };
type VolumeManagerLike = {
  addVolumeListener: (cb: (e: unknown) => void) => VolumeListener;
};
let _volumeManager: VolumeManagerLike | null | undefined;
function getVolumeManager(): VolumeManagerLike | null {
  if (_volumeManager !== undefined) return _volumeManager;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-volume-manager') as {
      VolumeManager?: VolumeManagerLike;
    };
    _volumeManager = mod?.VolumeManager ?? null;
  } catch (e) {
    if (__DEV__) {
      console.warn(
        '[sos] react-native-volume-manager unavailable — SOS disabled until a dev build that includes it. Error:',
        e,
      );
    }
    _volumeManager = null;
  }
  return _volumeManager;
}

/**
 * SOS detection via rapid / held volume-button presses.
 *
 * We listen to VolumeManager's volume-change events. Holding a volume button
 * fires repeat events at ~100 ms on Android; pressing it many times quickly
 * does the same. A human is extremely unlikely to produce >= 5 volume events
 * within 3 seconds during normal use, so that threshold is the trigger.
 *
 * Limitation: this only fires while the app is in the foreground (the OS
 * delivers volume events to the focused app). Even with an Android foreground
 * service active (from patrol tracking), a locked screen won't route key
 * events here — the guard needs the phone unlocked.
 */

const TRIGGER_THRESHOLD = 5;
const WINDOW_MS = 3_000;
const COOLDOWN_MS = 30_000;

type SosResult =
  | {
      status: 'sent';
      incidentName: string;
      location: string;
      call: EmergencyCallResult;
      alertedGuards?: number;
    }
  | {
      status: 'partial';
      incidentName: string;
      location: string;
      error: string;
      call: EmergencyCallResult;
      alertedGuards?: number;
    }
  | { status: 'error'; error: string; call: EmergencyCallResult };

let _subscription: { remove: () => void } | null = null;
let _events: number[] = [];
let _lastTrigger = 0;
let _firing = false;
let _onFired: ((result: SosResult) => void) | null = null;

export function startSosListener(onFired: (result: SosResult) => void): void {
  stopSosListener();
  _onFired = onFired;
  const vm = getVolumeManager();
  if (!vm) return; // native module missing — SOS disabled
  try {
    _subscription = vm.addVolumeListener(() => {
      const now = Date.now();
      _events.push(now);
      _events = _events.filter((t) => now - t < WINDOW_MS);

      if (
        !_firing &&
        _events.length >= TRIGGER_THRESHOLD &&
        now - _lastTrigger > COOLDOWN_MS
      ) {
        _lastTrigger = now;
        _events = [];
        _firing = true;
        triggerSos()
          .then((r) => _onFired?.(r))
          .catch((e) => {
            if (__DEV__) console.warn('[sos] trigger error:', e);
          })
          .finally(() => {
            _firing = false;
          });
      }
    });
  } catch (e) {
    if (__DEV__) console.warn('[sos] listener failed to attach:', e);
  }
}

export function stopSosListener(): void {
  if (_subscription) {
    try {
      _subscription.remove();
    } catch {
      // ignore
    }
    _subscription = null;
  }
  _events = [];
  _onFired = null;
}

async function triggerSos(): Promise<SosResult> {
  // Haptic first so the guard knows something happened.
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});

  // The call is the most time-critical part — fire it before anything that
  // touches the network. Never let a call failure block incident reporting.
  let call: EmergencyCallResult;
  try {
    call = await callEmergencyNumber();
  } catch {
    call = { placed: false, method: 'dialer', reason: 'launch_failed' };
  }

  // Get the best location we can in a hurry — never block longer than 4s.
  // Raw numbers are kept alongside the formatted string so they can be
  // passed to trigger_nearby_guard_alert below without re-parsing.
  let locationText = '';
  let rawLat: number | null = null;
  let rawLng: number | null = null;
  try {
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
    ]);
    if (pos && 'coords' in pos) {
      rawLat = pos.coords.latitude;
      rawLng = pos.coords.longitude;
      locationText = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
    }
  } catch {
    // fall through to last-known
  }
  if (!locationText) {
    try {
      const last = await Location.getLastKnownPositionAsync();
      if (last) {
        rawLat = last.coords.latitude;
        rawLng = last.coords.longitude;
        locationText = `${last.coords.latitude.toFixed(6)}, ${last.coords.longitude.toFixed(6)} (last known)`;
      }
    } catch {
      // ignore
    }
  }
  if (!locationText) locationText = 'Location unavailable';

  // Create the SOS incident. Severity: Critical. Nature: must exist as an
  // Incident Category on the server (user created "SOS").
  let incidentName = '';
  try {
    const created = await createIncidentReport({
      incident_datetime: toFrappeDateTime(),
      location: locationText,
      nature_of_incident: 'SOS',
      severity: 'Critical',
      description: 'SOS',
    });
    incidentName = created.name;
    startSosFollow();
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'incident create failed';
    return { status: 'error', error: msg, call };
  }

  // Best-effort: fan the alert out to every other nearby guard so whoever's
  // physically closest can respond. Never lets a failure here change the
  // SosResult status — that's fully determined by call/incident/patrol-flush
  // outcomes above and below.
  let alertedGuards: number | undefined;
  if (locationText !== 'Location unavailable' && rawLat != null && rawLng != null) {
    try {
      const alertResult = await triggerNearbyGuardAlert({
        latitude: rawLat,
        longitude: rawLng,
        incident_name: incidentName,
      });
      alertedGuards = alertResult.alerted;
    } catch (e) {
      if (__DEV__) console.warn('[sos] nearby guard alert failed:', e);
    }
  }

  // Also flush any queued patrol GPS points.
  let flushError: string | null = null;
  try {
    const active = await getActivePatrol();
    if (active && !active.stoppedAt) {
      await flushAllPatrolPending(active.patrolTag);
    }
  } catch (e) {
    flushError = e instanceof Error ? e.message : 'patrol flush failed';
  }

  if (flushError) {
    return {
      status: 'partial',
      incidentName,
      location: locationText,
      error: flushError,
      call,
      alertedGuards,
    };
  }
  return { status: 'sent', incidentName, location: locationText, call, alertedGuards };
}
