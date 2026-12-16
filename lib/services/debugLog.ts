/**
 * Debug log: what went wrong talking to the server, sent back so a "network
 * error" a guard reports can be told apart - no signal on the phone, the
 * server too slow, or the server answering with an error.
 *
 * lib/api/client.ts calls recordRequestFailure for every request that got no
 * answer or a 5xx/408/429, and recordSlowRequest for one that took over
 * SLOW_MS. Entries are kept on the phone (AsyncStorage, the newest
 * MAX_ENTRIES) and uploaded to upande_security.api.app_devices.report_app_debug_log
 * when the app comes to the foreground, when the phone gets its connection
 * back, and from Settings > Send debug log. An upload that fails - including
 * a server that does not have the endpoint yet - keeps them for the next try.
 *
 * Repeats of the same failure on the same call within a minute are folded
 * into one entry with a count, so a patrol sync retrying offline does not
 * push everything else out.
 */
import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { AppState, AppStateStatus, Platform } from 'react-native';

const KEY = 'debug_log_v1';
const MAX_ENTRIES = 300;
const SLOW_MS = 10000;
const FOLD_MS = 60000;
const AUTO_UPLOAD_GAP_MS = 2 * 60 * 1000;
const ENDPOINT = '/api/method/upande_security.api.app_devices.report_app_debug_log';

export type DebugKind = 'timeout' | 'no_response' | 'server_error' | 'http_error' | 'slow';

export interface DebugEntry {
  at: number; // epoch ms, first occurrence
  last_at: number;
  count: number;
  kind: DebugKind;
  method: string;
  path: string;
  status: number;
  code: string;
  duration_ms: number;
  network: string; // wifi / cellular / none / unknown
  internet: number; // 1 reachable, 0 not, -1 unknown
  message: string;
}

let entries: DebugEntry[] | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let uploading: Promise<number> | null = null;
let lastAutoUpload = 0;

async function load(): Promise<DebugEntry[]> {
  if (entries) return entries;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    entries = raw ? (JSON.parse(raw) as DebugEntry[]) : [];
  } catch {
    entries = [];
  }
  return entries;
}

function scheduleSave(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    AsyncStorage.setItem(KEY, JSON.stringify(entries ?? [])).catch(() => {});
  }, 1500);
}

function pathOf(config?: InternalAxiosRequestConfig): string {
  const url = config?.url ?? '';
  return url.replace(/^https?:\/\/[^/]+/, '').split('?')[0].slice(0, 200);
}

async function networkNow(): Promise<{ network: string; internet: number }> {
  try {
    const s = await NetInfo.fetch();
    const internet = s.isInternetReachable === null ? -1 : s.isInternetReachable ? 1 : 0;
    return { network: s.isConnected === false ? 'none' : String(s.type ?? 'unknown'), internet };
  } catch {
    return { network: 'unknown', internet: -1 };
  }
}

async function add(e: Omit<DebugEntry, 'at' | 'last_at' | 'count' | 'network' | 'internet'>): Promise<void> {
  try {
    const list = await load();
    const now = Date.now();
    const prev = list[list.length - 1];
    if (prev && prev.kind === e.kind && prev.path === e.path && prev.status === e.status && now - prev.last_at < FOLD_MS) {
      prev.count += 1;
      prev.last_at = now;
      prev.duration_ms = Math.max(prev.duration_ms, e.duration_ms);
    } else {
      list.push({ ...e, at: now, last_at: now, count: 1, ...(await networkNow()) });
      if (list.length > MAX_ENTRIES) list.splice(0, list.length - MAX_ENTRIES);
    }
    scheduleSave();
  } catch {
    // Logging must never break a request.
  }
}

function startedAt(config?: InternalAxiosRequestConfig): number {
  return (config as { _startedAt?: number } | undefined)?._startedAt ?? 0;
}

/** Request interceptor: stamp the start time. */
export function markRequestStart(config: InternalAxiosRequestConfig): void {
  (config as { _startedAt?: number })._startedAt = Date.now();
}

/** Response interceptor (success): note a request that was answered but slowly. */
export function recordSlowRequest(config: InternalAxiosRequestConfig | undefined, status: number): void {
  const t0 = startedAt(config);
  if (!t0 || Date.now() - t0 < SLOW_MS || pathOf(config) === ENDPOINT) return;
  add({
    kind: 'slow',
    method: (config?.method ?? 'get').toUpperCase(),
    path: pathOf(config),
    status,
    code: '',
    duration_ms: Date.now() - t0,
    message: '',
  });
}

/** Response interceptor (failure): note no answer, a timeout, or a 5xx/408/429. */
export function recordRequestFailure(err: AxiosError): void {
  const status = err.response?.status ?? 0;
  if (status && status < 500 && status !== 408 && status !== 429) return; // the app's own business errors
  if (pathOf(err.config) === ENDPOINT) return;
  const t0 = startedAt(err.config);
  const timedOut = err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT' || /timeout/i.test(err.message ?? '');
  add({
    kind: status >= 500 ? 'server_error' : status ? 'http_error' : timedOut ? 'timeout' : 'no_response',
    method: (err.config?.method ?? 'get').toUpperCase(),
    path: pathOf(err.config),
    status,
    code: String(err.code ?? ''),
    duration_ms: t0 ? Date.now() - t0 : 0,
    message: String(err.message ?? '').slice(0, 200),
  });
}

export async function pendingCount(): Promise<number> {
  return (await load()).length;
}

/** Send what is stored; returns how many were sent. Throws on failure only
 *  when `manual` (the Settings button shows the reason). */
export function uploadDebugLog(manual = false): Promise<number> {
  if (uploading) return uploading;
  uploading = (async () => {
    const list = await load();
    if (!list.length) return 0;
    const baseURL = await AsyncStorage.getItem('instanceurl');
    const cookie = await AsyncStorage.getItem('cookie');
    if (!baseURL || !cookie) return 0;
    const batch = list.slice(0, 200);
    try {
      // Plain axios, not the app client: no farm injection, no logout
      // handling, and this upload never logs itself.
      await axios.post(
        `${baseURL}${ENDPOINT}`,
        {
          entries: JSON.stringify(batch),
          app_version: Constants.expoConfig?.version ?? '',
          update_id: Updates.updateId ?? '',
          device_model: deviceModel(),
          os_version: String(Platform.Version ?? ''),
          platform: Platform.OS,
          manual: manual ? 1 : 0,
        },
        {
          headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-Frappe-CSRF-Token': 'token' },
          timeout: 20000,
        },
      );
      // Drop what was sent; anything logged meanwhile stays.
      entries = (entries ?? []).filter((e) => !batch.includes(e));
      await AsyncStorage.setItem(KEY, JSON.stringify(entries));
      return batch.length;
    } catch (e) {
      if (manual) {
        const status = (e as AxiosError).response?.status;
        throw new Error(
          status === 404 || status === 417
            ? 'The server is not ready for debug logs yet. They stay on this phone and will be sent later.'
            : 'Could not reach the server. The log stays on this phone and will be sent later.',
        );
      }
      return 0;
    }
  })().finally(() => {
    uploading = null;
  });
  return uploading;
}

function autoUpload(): void {
  const now = Date.now();
  if (now - lastAutoUpload < AUTO_UPLOAD_GAP_MS) return;
  lastAutoUpload = now;
  uploadDebugLog().catch(() => {});
}

function deviceModel(): string {
  const c = Platform.constants as { Manufacturer?: string; Model?: string; Brand?: string };
  return [c.Manufacturer ?? c.Brand, c.Model].filter(Boolean).join(' ') || Constants.deviceName || '';
}

/** Upload on foreground and when the connection comes back. Idempotent. */
let stopFns: (() => void)[] | null = null;
export function startDebugLogUploads(): () => void {
  if (!stopFns) {
    autoUpload();
    const app = AppState.addEventListener('change', (s: AppStateStatus) => {
      if (s === 'active') autoUpload();
    });
    let wasOnline = true;
    const net = NetInfo.addEventListener((s) => {
      const online = s.isConnected !== false && s.isInternetReachable !== false;
      if (online && !wasOnline) autoUpload();
      wasOnline = online;
    });
    stopFns = [() => app.remove(), net];
  }
  return () => {
    stopFns?.forEach((f) => f());
    stopFns = null;
  };
}
