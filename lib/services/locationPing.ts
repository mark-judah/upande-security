import * as Location from 'expo-location';
import { pingLocation as pingLocationApi } from '@/lib/api/sosAlert';
import { isPatrolTrackingActive } from '@/lib/services/patrolTracking';

/**
 * Lightweight location keep-alive for the nearby-guard SOS alert system.
 *
 * Any logged-in user (not just a guard actively on patrol) should be
 * findable "nearby" for SOS purposes. Full patrol GPS tracking
 * (patrolTracking.ts / submit_patrol_points) is much heavier — background
 * task, 5s interval, SQLite batching/offline queue — and stays guard-only.
 * This is deliberately dumb: a one-shot low-accuracy fix every few minutes,
 * posted straight through with no retry/queue. If it fails (offline, no
 * permission, transient network blip) it's simply skipped until the next
 * tick.
 */

const PING_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

let _interval: ReturnType<typeof setInterval> | null = null;
let _ticking = false;

async function tick(): Promise<void> {
  if (_ticking) return;
  _ticking = true;
  try {
    // Never compete with the full patrol GPS pipeline — a guard who is
    // actively patrolling already has much fresher/more accurate location
    // data flowing through submit_patrol_points.
    const patrolling = await isPatrolTrackingActive();
    if (patrolling) return;

    // REQUEST, not just check — every other location feature in this app
    // (patrolTracking, asset-scan, incident-new) actively requests, so by
    // the time a real patrolling guard reaches this tick permission is
    // already granted. But a logged-in user who never triggers any of
    // those (a non-patrolling "App User" testing SOS, or a guard's very
    // first app open) would otherwise never see the OS permission prompt
    // from this path at all — their Guard Device Token would register fine
    // but last_seen_lat/lng would stay null forever, making them permanently
    // unlocatable for nearby-guard SOS matching. Confirmed live on kaitetv16:
    // two App User tokens registered with last_seen_lat/lng both null.
    const perms = await Location.requestForegroundPermissionsAsync();
    if (perms.status !== 'granted') return;

    const pos = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Low,
    });
    const { latitude, longitude } = pos.coords;
    if (latitude == null || longitude == null) return;

    await pingLocationApi({ lat: latitude, lng: longitude });
  } catch (e) {
    if (__DEV__) console.warn('[locationPing] tick failed:', e);
  } finally {
    _ticking = false;
  }
}

/** Starts the periodic ping. Safe to call multiple times (idempotent). */
export function startLocationPing(): void {
  if (_interval) return;
  tick().catch(() => {});
  _interval = setInterval(() => {
    tick().catch(() => {});
  }, PING_INTERVAL_MS);
}

/**
 * After this phone raises an SOS: an accurate fix every 15 s for 15 minutes,
 * even on patrol, so responders' maps follow the guard if they move or are
 * moved (api/sos_place.py reads it back for the SOS incident).
 */
const SOS_FOLLOW_MS = 15_000;
const SOS_FOLLOW_FOR_MS = 15 * 60 * 1000;
let _follow: ReturnType<typeof setInterval> | null = null;
let _followUntil = 0;

export function startSosFollow(): void {
  _followUntil = Date.now() + SOS_FOLLOW_FOR_MS;
  if (_follow) return;
  const step = async () => {
    if (Date.now() > _followUntil) {
      if (_follow) clearInterval(_follow);
      _follow = null;
      return;
    }
    try {
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      await pingLocationApi({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch (e) {
      if (__DEV__) console.warn('[locationPing] sos follow failed:', e);
    }
  };
  step().catch(() => {});
  _follow = setInterval(() => {
    step().catch(() => {});
  }, SOS_FOLLOW_MS);
}

export function stopLocationPing(): void {
  if (_interval) {
    clearInterval(_interval);
    _interval = null;
  }
}
