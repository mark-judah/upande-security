// Shim for the two upande_security "nearby guard SOS alert" endpoints.
//
// Unlike every other verb in this app (see lib/services/api.ts), these are
// real whitelisted Frappe *app methods* on the upande_security app we control
// end-to-end — not safe-exec Server Scripts — so they're called by their full
// dotted path instead of the flat snake_case verb convention, and they don't
// go through lib/services/api.ts's `call<T>` helper. They follow the same
// soft-fail-on-`{error}` contract though, so we replicate that check here.
import client from './client';

function unwrap<T>(message: T | { error?: string }): T {
  if (
    message &&
    typeof message === 'object' &&
    'error' in message &&
    (message as { error?: string }).error
  ) {
    throw new Error((message as { error: string }).error);
  }
  return message as T;
}

export type RegisterPushTokenInput = {
  expo_push_token: string;
  platform?: 'ios' | 'android';
  lat?: number;
  lng?: number;
};
export type RegisterPushTokenResult = { registered: true; name: string };

export async function registerPushToken(
  input: RegisterPushTokenInput,
): Promise<RegisterPushTokenResult> {
  const res = await client.post<{ message: RegisterPushTokenResult | { error: string } }>(
    '/api/method/upande_security.api.sos_alert.register_push_token',
    input,
  );
  return unwrap<RegisterPushTokenResult>(res.data.message);
}

export type TriggerNearbyGuardAlertInput = {
  latitude: number;
  longitude: number;
  incident_name?: string;
};
export type NearbyGuardHit = { guard_name: string; distance_m: number };
export type TriggerNearbyGuardAlertResult = {
  alerted: number;
  guards: NearbyGuardHit[];
  push_result: unknown;
};

export async function triggerNearbyGuardAlert(
  input: TriggerNearbyGuardAlertInput,
): Promise<TriggerNearbyGuardAlertResult> {
  const res = await client.post<{ message: TriggerNearbyGuardAlertResult | { error: string } }>(
    '/api/method/upande_security.api.sos_alert.trigger_nearby_guard_alert',
    input,
  );
  return unwrap<TriggerNearbyGuardAlertResult>(res.data.message);
}

// Lightweight periodic location keep-alive for any logged-in user who isn't
// actively being tracked by the full patrol-GPS pipeline (see
// lib/services/locationPing.ts). Just two numbers, no batching, no offline
// queue -- this only needs to be "fresh enough" for nearby-guard SOS lookup,
// not survey-grade.
export type PingLocationInput = { lat: number; lng: number };
export type PingLocationResult = { ok: true };

export async function pingLocation(input: PingLocationInput): Promise<PingLocationResult> {
  const res = await client.post<{ message: PingLocationResult | { error: string } }>(
    '/api/method/upande_security.api.sos_alert.ping_location',
    input,
  );
  return unwrap<PingLocationResult>(res.data.message);
}

// --- Responding to an SOS (api/sos_place.py) ------------------------------

export type SosShape = {
  name: string;
  type: string;
  colour: string;
  inside: boolean;
  distance_m: number;
  geometries: { type: string; coordinates: unknown }[];
};
export type SosResponder = {
  user: string;
  name: string;
  status: 'Responding' | 'Arrived' | 'Stopped';
  distance_m: number | null;
  at: string;
};
export type SosPlace = {
  latitude: number;
  longitude: number;
  farm: string | null;
  farm_distance_m: number;
  inside: { name: string; type: string; farm: string }[];
  nearby: { name: string; type: string; farm: string; distance_m: number; direction: string }[];
  checkpoints: {
    name: string;
    farm: string;
    hint: string;
    distance_m: number;
    direction: string;
    latitude: number;
    longitude: number;
  }[];
  shapes: SosShape[];
  /** "Inside Block 12 (Saboti). 37 m E of Block 10." */
  text: string;
  /** The guard's phone has sent a newer position since the SOS. */
  moved: boolean;
  position_at: string | null;
  responders: SosResponder[];
};

export async function getSosPlace(input: {
  latitude?: number | null;
  longitude?: number | null;
  incident?: string;
}): Promise<SosPlace> {
  const res = await client.get<{ message: SosPlace }>(
    '/api/method/upande_security.api.sos_place.sos_place',
    { params: input },
  );
  return res.data.message;
}

export async function respondToSos(input: {
  incident: string;
  status: SosResponder['status'];
  latitude?: number;
  longitude?: number;
  sos_latitude?: number | null;
  sos_longitude?: number | null;
}): Promise<{ ok: boolean; distance_m: number | null; responders: SosResponder[] }> {
  const res = await client.post<{ message: { ok: boolean; distance_m: number | null; responders: SosResponder[] } }>(
    '/api/method/upande_security.api.sos_place.respond_to_sos',
    input,
  );
  return res.data.message;
}
