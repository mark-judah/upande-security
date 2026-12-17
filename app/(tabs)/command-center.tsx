import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/src/core/ui/Screen';
import { useCanReviewHandovers, useFeatureFlagOn, useSessionInfo } from '@/lib/hooks/useSessionInfo';
import { api } from '@/lib/services/api';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

// Sub-screens are top-level Stack routes (app/command-center-*.tsx),
// pushed from here — this app doesn't nest routes under a tab folder
// anywhere else (e.g. Incidents pushes to /incident-new, Patrol to
// /patrol-active), so this landing screen follows that established
// convention rather than introducing app/(tabs)/command-center/*.tsx.
const ENTRIES: {
  key: string;
  route:
    | '/command-center-ops'
    | '/command-center-shifts'
    | '/command-center-performance'
    | '/command-center-patrol-map'
    | '/command-center-settings'
    | '/command-center-corrections'
    | '/command-center-cctv'
    | '/command-center-handovers'
    | '/command-center-visits';
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  hint: string;
}[] = [
  {
    key: 'ops',
    route: '/command-center-ops',
    icon: 'grid-outline',
    title: 'Operations',
    hint: 'Every gate record, incident, alert, badge and item - and act on them',
  },
  {
    key: 'visits',
    route: '/command-center-visits',
    icon: 'checkmark-done-outline',
    title: 'Visit Approvals',
    hint: 'Visits waiting for a host: approve, reject, reschedule or send to another host',
  },
  {
    key: 'shifts',
    route: '/command-center-shifts',
    icon: 'calendar-outline',
    title: 'Shift Planning',
    hint: 'Coverage board and guard assignments, by farm and shift',
  },
  {
    key: 'performance',
    route: '/command-center-performance',
    icon: 'trophy-outline',
    title: 'Guard Performance',
    hint: 'Guard ranking: patrol coverage, distance, scans and incidents, by farm',
  },
  {
    key: 'patrol-map',
    route: '/command-center-patrol-map',
    icon: 'map-outline',
    title: 'Patrol Map',
    hint: "Every guard's patrol track for the period; tap a guard to zoom",
  },
  {
    key: 'handovers',
    route: '/command-center-handovers',
    icon: 'swap-horizontal-outline',
    title: 'Shift Handovers',
    hint: 'Who handed over to whom, disputes, and the farms\' Occurrence Book',
  },
  {
    key: 'cctv',
    route: '/command-center-cctv',
    icon: 'videocam-outline',
    title: 'CCTV',
    hint: 'Live cameras and recordings - only the ones the ERP lets you watch',
  },
  {
    key: 'corrections',
    route: '/command-center-corrections',
    icon: 'create-outline',
    title: 'Correct Gate Records',
    hint: 'Fix what guards typed at the gate, within the correction window',
  },
  {
    key: 'settings',
    route: '/command-center-settings',
    icon: 'settings-outline',
    title: 'Security Ops Settings',
    hint: 'Alert thresholds and the Command Center allowlist',
  },
];

// Operations is the all-in-one view of security transactions (gate,
// incidents, alerts, watchlist, badges, stickers, items) with their actions.
export default function CommandCenterScreen() {
  // Correct Gate Records only where the site has switched it on.
  const correctionsEnabled = useFeatureFlagOn('feature_gate_record_corrections');
  // CCTV only for people the ERP has made CCTV Viewers (cctv/tokens.py my_access).
  const cctv = useQuery({ queryKey: ['cctv-access'], queryFn: () => api.cctvAccess(), staleTime: 60_000, retry: false });
  const canReviewHandovers = useCanReviewHandovers();
  // Visit Approvals: whoever the visit workflow lets review (Security Head,
  // Visit Approver, System Manager). The count doubles as the check.
  const roles = useSessionInfo().data?.roles ?? [];
  const canReviewVisits = roles.some((r) => r === 'Security Head' || r === 'Visit Approver' || r === 'System Manager');
  const queue = useQuery({
    queryKey: ['visit-review-queue'],
    queryFn: () => api.reviewQueue(),
    enabled: canReviewVisits,
    refetchInterval: 60_000,
    retry: false,
  });
  const waiting = queue.data?.length ?? 0;
  const entries = ENTRIES.filter(
    (e) =>
      (e.key !== 'corrections' || correctionsEnabled) &&
      (e.key !== 'cctv' || Boolean(cctv.data?.enabled)) &&
      (e.key !== 'handovers' || canReviewHandovers) &&
      (e.key !== 'visits' || canReviewVisits),
  );
  return (
    <Screen title="Command Center">
      <Text style={s.intro}>
        Everything security in one place: operations, shifts, guard performance, the patrol map and settings.
      </Text>

      {entries.map((entry) => (
        <Pressable
          key={entry.key}
          onPress={() => router.push(entry.route)}
          style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
        >
          <View style={s.rowIcon}>
            <Ionicons name={entry.icon} size={22} color={COLORS.text} />
          </View>
          <View style={s.rowBody}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Text style={s.rowTitle}>{entry.title}</Text>
              {entry.key === 'visits' && waiting > 0 ? (
                <Text style={s.count}>{waiting}</Text>
              ) : null}
            </View>
            <Text style={s.rowHint} numberOfLines={2}>
              {entry.hint}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
        </Pressable>
      ))}
    </Screen>
  );
}

const s = StyleSheet.create({
  count: {
    minWidth: 22,
    textAlign: 'center',
    fontFamily: fontFamily.semiBold,
    fontSize: fontSize.xs,
    color: '#fff',
    backgroundColor: COLORS.danger,
    borderRadius: 11,
    paddingHorizontal: 6,
    paddingVertical: 1,
    overflow: 'hidden',
  },
  intro: {
    fontFamily: fontFamily.regular,
    fontSize: fontSize.sm,
    color: COLORS.textSecondary,
    marginBottom: spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
    padding: spacing.md,
    marginBottom: spacing.sm + 2,
  },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  rowBody: { flex: 1 },
  rowTitle: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  rowHint: {
    fontFamily: fontFamily.regular,
    fontSize: fontSize.xs,
    color: COLORS.textMuted,
    marginTop: 2,
  },
});
