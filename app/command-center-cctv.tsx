import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/src/core/ui/Screen';
import { Segmented } from '@/src/core/ui/Segmented';
import { StreamPlayer, ticketId } from '@/components/cctv/StreamPlayer';
import { api, type CctvCamera, type CctvStreamTicket } from '@/lib/services/api';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

// Command Center > CCTV. Who sees what is set per person in the ERP (CCTV
// Viewer: sites or cameras, live and/or recordings); this screen only shows
// what the server hands back, and the server checks every stream again.

type Mode = 'live' | 'recordings';
// How far back a recording starts; it runs up to now.
const RANGES = [
  { minutes: 15, label: '15 min' },
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hour' },
  { minutes: 120, label: '2 hours' },
  { minutes: 240, label: '4 hours' },
] as const;

/** Site time as the server takes it: "YYYY-MM-DD HH:mm:ss" (phone and site share Kenya time). */
function serverTime(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export default function CommandCenterCctvScreen() {
  const access = useQuery({ queryKey: ['cctv-access'], queryFn: () => api.cctvAccess(), staleTime: 60_000 });
  const allowed = access.data?.enabled ? access.data : null;
  const cameras = useQuery({
    queryKey: ['cctv-cameras'],
    queryFn: () => api.cctvCameras(),
    enabled: Boolean(allowed?.live || allowed?.playback),
    staleTime: 60_000,
  });

  const [farm, setFarm] = useState<string | null>(null);
  const [camera, setCamera] = useState<CctvCamera | null>(null);
  const [mode, setMode] = useState<Mode>('live');
  const [hd, setHd] = useState(false);
  const [range, setRange] = useState<number>(15);
  // A new recording window each time one is asked for (it ends "now").
  const [playKey, setPlayKey] = useState(0);
  const liveToken = useRef<string | null>(null);

  const farms = useMemo(
    () => Array.from(new Set((cameras.data ?? []).map((c) => c.farm || 'Other'))).sort(),
    [cameras.data],
  );
  const shown = (cameras.data ?? []).filter((c) => !farm || (c.farm || 'Other') === farm);

  useEffect(() => {
    if (allowed && !allowed.live && allowed.playback) setMode('recordings');
  }, [allowed]);

  // Close the live view log entry when the stream goes away.
  const endLive = () => {
    const id = liveToken.current;
    liveToken.current = null;
    if (id) api.cctvEndLive(id).catch(() => undefined);
  };
  useEffect(() => endLive, []);

  const pick = (c: CctvCamera) => {
    endLive();
    setCamera(c);
    setPlayKey((n) => n + 1);
  };

  const getTicket = (): Promise<CctvStreamTicket> => {
    if (!camera) return Promise.reject(new Error('Pick a camera.'));
    if (mode === 'live') return api.cctvLiveTicket(camera.name, hd ? 'main' : 'sub');
    const end = new Date();
    const start = new Date(end.getTime() - range * 60_000);
    return api.cctvPlayback(camera.name, serverTime(start), serverTime(end));
  };

  const loading = access.isLoading || (allowed && cameras.isLoading);
  const error = access.error || cameras.error;

  return (
    <Screen
      title="CCTV"
      loading={Boolean(loading)}
      error={error ? (error instanceof Error ? error.message : 'Could not load CCTV') : null}
      onRetry={() => {
        access.refetch();
        cameras.refetch();
      }}
      onRefresh={async () => {
        await Promise.all([access.refetch(), cameras.refetch()]);
      }}
    >
      {!allowed ? (
        <View style={s.empty}>
          <Ionicons name="videocam-off-outline" size={34} color={COLORS.textMuted} />
          <Text style={s.emptyTitle}>No CCTV access</Text>
          <Text style={s.emptyText}>
            Cameras are opened to people one by one. Ask a system administrator to add you as a CCTV Viewer in the
            ERP.
          </Text>
        </View>
      ) : (
        <>
          {camera ? (
            <View style={s.player}>
              <View style={s.playerHead}>
                <View style={{ flex: 1 }}>
                  <Text style={s.camTitle} numberOfLines={1}>
                    {camera.camera_name || camera.name}
                  </Text>
                  <Text style={s.camSub} numberOfLines={1}>
                    {[camera.farm, camera.zone, camera.gate].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Pressable
                  hitSlop={10}
                  onPress={() => {
                    endLive();
                    setCamera(null);
                  }}
                  accessibilityLabel="Close camera"
                >
                  <Ionicons name="close" size={22} color={COLORS.text} />
                </Pressable>
              </View>

              {allowed.live && allowed.playback ? (
                <Segmented<Mode>
                  value={mode}
                  options={[
                    { value: 'live', label: 'Live' },
                    { value: 'recordings', label: 'Recordings' },
                  ]}
                  onChange={(m) => {
                    endLive();
                    setMode(m);
                    setPlayKey((n) => n + 1);
                  }}
                />
              ) : null}

              {mode === 'recordings' ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
                  {RANGES.map((r) => (
                    <Pressable
                      key={r.minutes}
                      style={[s.chip, range === r.minutes && s.chipOn]}
                      onPress={() => {
                        setRange(r.minutes);
                        setPlayKey((n) => n + 1);
                      }}
                    >
                      <Text style={[s.chipText, range === r.minutes && s.chipTextOn]}>Last {r.label}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              ) : (
                <Pressable
                  style={s.hd}
                  onPress={() => {
                    endLive();
                    setHd((v) => !v);
                    setPlayKey((n) => n + 1);
                  }}
                >
                  <Ionicons name={hd ? 'checkbox' : 'square-outline'} size={18} color={COLORS.text} />
                  <Text style={s.hdText}>Full quality (uses more data)</Text>
                </Pressable>
              )}

              <StreamPlayer
                key={`${camera.name}-${mode}-${hd}-${range}-${playKey}`}
                label={camera.camera_name || camera.name}
                getTicket={getTicket}
                onTicket={(t) => {
                  if (mode === 'live') liveToken.current = ticketId(t);
                }}
              />
            </View>
          ) : null}

          {farms.length > 1 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
              {[null, ...farms].map((f) => (
                <Pressable key={f ?? 'all'} style={[s.chip, farm === f && s.chipOn]} onPress={() => setFarm(f)}>
                  <Text style={[s.chipText, farm === f && s.chipTextOn]}>{f ?? 'All sites'}</Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : null}

          {cameras.isFetching && !cameras.data ? <ActivityIndicator color={COLORS.text} /> : null}
          {!shown.length && !cameras.isFetching ? (
            <View style={s.empty}>
              <Ionicons name="videocam-outline" size={30} color={COLORS.textMuted} />
              <Text style={s.emptyText}>No cameras you may watch here yet.</Text>
            </View>
          ) : null}
          {shown.map((c) => {
            const offline = c.status && c.status !== 'Online';
            return (
              <Pressable
                key={c.name}
                style={[s.row, camera?.name === c.name && s.rowOn]}
                onPress={() => pick(c)}
                accessibilityLabel={`Watch ${c.camera_name || c.name}`}
              >
                <View style={[s.dot, { backgroundColor: offline ? COLORS.danger : COLORS.success }]} />
                <View style={{ flex: 1 }}>
                  <Text style={s.rowTitle} numberOfLines={1}>
                    {c.camera_name || c.name}
                  </Text>
                  <Text style={s.rowSub} numberOfLines={1}>
                    {[c.farm, c.zone, c.role].filter(Boolean).join(' · ')}
                    {offline ? ` · ${c.status}` : ''}
                  </Text>
                </View>
                <Ionicons name="play-circle-outline" size={24} color={COLORS.text} />
              </Pressable>
            );
          })}
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  empty: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl, paddingHorizontal: spacing.lg },
  emptyTitle: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  emptyText: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textMuted, textAlign: 'center' },
  player: {
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    gap: spacing.sm,
    marginBottom: spacing.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  playerHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  camTitle: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  camSub: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted },
  hd: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  hdText: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.text },
  chips: { gap: spacing.xs, paddingBottom: spacing.sm },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  chipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.text },
  chipTextOn: { color: COLORS.textOnPrimary },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  rowOn: { borderColor: COLORS.primary, borderWidth: 1 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  rowTitle: { fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text },
  rowSub: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted },
});
