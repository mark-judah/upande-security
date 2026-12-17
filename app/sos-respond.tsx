import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import * as Location from 'expo-location';
import { useMutation, useQuery } from '@tanstack/react-query';
import { SosResponderMap } from '@/components/sos/SosResponderMap';
import { getSosPlace, respondToSos, type SosResponder } from '@/lib/api/sosAlert';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { Button } from '@/src/core/ui/Button';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

// The guard said "I'm responding" to another guard's SOS. The map stays up and
// guides them in: their own position, the guard's latest position (followed
// while the guard's phone keeps sending), the line and distance between, and
// the mapped block / feature the guard is in. Heads see who is responding.

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

function distanceBearing(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const toR = (d: number) => (d * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat);
  const dLng = toR(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  const d = 2 * R * Math.asin(Math.sqrt(h));
  const y = Math.sin(dLng) * Math.cos(toR(b.lat));
  const x = Math.cos(toR(a.lat)) * Math.sin(toR(b.lat)) - Math.sin(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.cos(dLng);
  const brg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return { d, dir: DIRS[Math.round(brg / 45) % 8] };
}

function fmtDistance(m: number) {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

export default function SosRespondScreen() {
  const feedback = useFeedback();
  const params = useLocalSearchParams<{
    guard_name?: string;
    latitude?: string;
    longitude?: string;
    incident_name?: string;
    place?: string;
  }>();
  const guardName = params.guard_name || 'The guard';
  const incident = params.incident_name || '';
  const lat0 = params.latitude ? Number(params.latitude) : NaN;
  const lng0 = params.longitude ? Number(params.longitude) : NaN;
  const sent = Number.isFinite(lat0) && Number.isFinite(lng0) ? { lat: lat0, lng: lng0 } : null;

  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  const [status, setStatus] = useState<SosResponder['status']>('Responding');

  const place = useQuery({
    queryKey: ['sos-place', incident, lat0, lng0],
    queryFn: () => getSosPlace({ latitude: sent?.lat, longitude: sent?.lng, incident: incident || undefined }),
    enabled: Boolean(sent || incident),
    refetchInterval: 20_000,
    retry: 1,
  });
  const p = place.data;
  const target = p ? { lat: p.latitude, lng: p.longitude } : sent;

  // Follow this phone.
  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let gone = false;
    (async () => {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted' || gone) return;
      sub = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 3000, distanceInterval: 3 },
        (pos) => setMe({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      );
      if (gone) sub.remove();
    })().catch(() => {});
    return () => {
      gone = true;
      sub?.remove();
    };
  }, []);

  // Tell the server where we are every minute while responding (heads see the distance).
  const meRef = useRef(me);
  meRef.current = me;
  const send = (st: SosResponder['status']) =>
    respondToSos({
      incident,
      status: st,
      latitude: meRef.current?.lat,
      longitude: meRef.current?.lng,
      sos_latitude: sent?.lat,
      sos_longitude: sent?.lng,
    });
  useEffect(() => {
    if (!incident || status !== 'Responding') return;
    const t = setInterval(() => send('Responding').catch(() => {}), 60_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incident, status]);

  const mark = useMutation({
    mutationFn: (st: SosResponder['status']) => send(st),
    onSuccess: (_r, st) => {
      setStatus(st);
      if (st === 'Arrived') feedback.success('Marked as arrived. Your Security Head has been told.');
      if (st === 'Stopped') router.replace('/');
    },
    onError: (e, st) => {
      if (st === 'Stopped') router.replace('/');
      else feedback.error(e instanceof Error ? e.message : 'Could not send');
    },
  });

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      confirmStop();
      return true;
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function confirmStop() {
    Alert.alert('Stop responding?', 'Your Security Head will be told you are no longer on the way.', [
      { text: 'Keep going', style: 'cancel' },
      { text: 'Stop', style: 'destructive', onPress: () => (incident ? mark.mutate('Stopped') : router.replace('/')) },
    ]);
  }

  function openNavigation() {
    if (!target) return;
    const q = `${target.lat},${target.lng}`;
    Linking.openURL(`google.navigation:q=${q}&mode=w`).catch(() =>
      Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${q}&travelmode=walking`).catch(() => {}),
    );
  }

  const db = me && target ? distanceBearing(me, target) : null;
  const near = db ? db.d <= 30 : false;
  const placeText = p?.text || params.place || '';
  const others = (p?.responders ?? []).filter((r) => r.status !== 'Stopped');

  return (
    <View style={s.root}>
      <SafeAreaView style={s.top} edges={['top', 'left', 'right']}>
        <View style={s.titleRow}>
          <Ionicons name="alert-circle" size={22} color="#fff" />
          <Text style={s.title} numberOfLines={1}>
            {guardName} needs help
          </Text>
          {status === 'Arrived' ? <Text style={s.badge}>Arrived</Text> : null}
        </View>
        {placeText ? <Text style={s.place}>{placeText}</Text> : null}
        <Text style={s.dist}>
          {db
            ? `${fmtDistance(db.d)} ${db.dir} of you · about ${Math.max(1, Math.round(db.d / 80))} min walk`
            : 'Finding your position...'}
        </Text>
        {p?.moved && p.position_at ? (
          <Text style={s.small}>Following their phone · last update {p.position_at.slice(11, 16)}</Text>
        ) : null}
      </SafeAreaView>

      <View style={{ flex: 1 }}>
        <SosResponderMap
          target={target}
          me={me}
          label={guardName}
          shapes={p?.shapes ?? []}
          checkpoints={p?.checkpoints ?? []}
        />
      </View>

      <SafeAreaView style={s.bottom} edges={['bottom', 'left', 'right']}>
        {p && (p.inside.length || p.nearby.length) ? (
          <Text style={s.info} numberOfLines={2}>
            {p.inside.length ? `In: ${p.inside.map((i) => i.name).join(' › ')}` : ''}
            {p.inside.length && p.nearby.length ? '  ·  ' : ''}
            {p.nearby.length
              ? `Near: ${p.nearby
                  .slice(0, 3)
                  .map((n) => `${n.name} (${n.distance_m} m)`)
                  .join(', ')}`
              : ''}
          </Text>
        ) : null}
        {others.length ? (
          <Text style={s.info} numberOfLines={2}>
            Responding:{' '}
            {others
              .map((r) => `${r.name}${r.status === 'Arrived' ? ' (arrived)' : r.distance_m != null ? ` (${r.distance_m} m)` : ''}`)
              .join(', ')}
          </Text>
        ) : null}
        <View style={s.row}>
          <Pressable style={s.nav} onPress={openNavigation} disabled={!target}>
            <Ionicons name="navigate" size={18} color={COLORS.text} />
            <Text style={s.navText}>Google Maps</Text>
          </Pressable>
          {status !== 'Arrived' ? (
            <Button
              label="I've arrived"
              iconLeft="checkmark-circle-outline"
              onPress={() => mark.mutate('Arrived')}
              disabled={!incident}
              loading={mark.isPending}
              style={near ? { flex: 1, backgroundColor: COLORS.success } : { flex: 1 }}
            />
          ) : (
            <Button label="Done" iconLeft="home-outline" onPress={() => router.replace('/')} style={{ flex: 1 }} />
          )}
        </View>
        {status !== 'Arrived' ? (
          <Pressable onPress={confirmStop} hitSlop={8}>
            <Text style={s.stop}>Stop responding</Text>
          </Pressable>
        ) : null}
      </SafeAreaView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#111' },
  top: { backgroundColor: COLORS.danger, paddingHorizontal: spacing.md, paddingBottom: spacing.sm, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingTop: spacing.sm },
  title: { flex: 1, fontFamily: fontFamily.bold, fontSize: fontSize.lg, color: '#fff' },
  badge: {
    fontFamily: fontFamily.semiBold,
    fontSize: fontSize.xs,
    color: COLORS.danger,
    backgroundColor: '#fff',
    borderRadius: borderRadius.full,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  place: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: '#fff' },
  dist: { fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: 'rgba(255,255,255,0.9)' },
  small: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: 'rgba(255,255,255,0.8)' },
  bottom: { backgroundColor: COLORS.surface, padding: spacing.md, gap: spacing.sm },
  info: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textSecondary },
  row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
  },
  navText: { fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text },
  stop: { textAlign: 'center', fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.danger, paddingTop: 4 },
});
