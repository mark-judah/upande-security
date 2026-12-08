import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { queryClient } from '@/lib/queryClient';

/**
 * Shift handover pushes (api/occurrence_book.py, data.type "shift_handover"):
 * the incoming guard's "handover waiting", the outgoing guard's "accepted /
 * disputed", and a Security Head's "disputed". Arriving, they refresh the
 * handover lists; a tap opens the handover.
 */
export type HandoverPushData = { type: 'shift_handover'; name: string };

export function isHandoverPayload(data: unknown): data is HandoverPushData {
  return (
    !!data &&
    typeof data === 'object' &&
    (data as { type?: unknown }).type === 'shift_handover' &&
    typeof (data as { name?: unknown }).name === 'string'
  );
}

let _openedFor: string | null = null;
let _openedTimer: ReturnType<typeof setTimeout> | null = null;

export function handleHandoverPush(data: HandoverPushData, tapped: boolean): void {
  queryClient.invalidateQueries({ queryKey: ['handovers'] });
  queryClient.invalidateQueries({ queryKey: ['handover', data.name] });
  if (!tapped) {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    return;
  }
  // The same tap can arrive twice (response listener + cold start).
  if (_openedFor === data.name) return;
  _openedFor = data.name;
  if (_openedTimer) clearTimeout(_openedTimer);
  _openedTimer = setTimeout(() => {
    _openedFor = null;
  }, 2000);
  try {
    router.push({ pathname: '/handover-view', params: { name: data.name } });
  } catch (e) {
    if (__DEV__) console.warn('[handoverAlert] could not open the handover:', e);
  }
}
