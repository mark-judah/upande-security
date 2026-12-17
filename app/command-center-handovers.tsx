import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/src/core/ui/Screen';
import { Segmented } from '@/src/core/ui/Segmented';
import { api } from '@/lib/services/api';
import { useIsSecurityHead } from '@/lib/hooks/useSessionInfo';
import { ObEntryCard, iso } from '@/components/ob/ObEntryCard';
import { fmtDateTime } from '@/lib/utils/date';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

// Command Center > Shift Handovers: every handover at the Security Head's
// farms (last 2 days) - pending, accepted, disputed - and the farms' Occurrence
// Book for the last 24 hours. Scoped by the server (User Permissions).

type View_ = 'handovers' | 'book';
const STATUSES = [null, 'Pending', 'Disputed', 'Accepted', 'Cancelled'] as const;
const STATUS_COLOR: Record<string, string> = {
  Pending: COLORS.warn,
  Accepted: COLORS.success,
  Disputed: COLORS.danger,
  Cancelled: COLORS.textMuted,
};

export default function CommandCenterHandoversScreen() {
  const [view, setView] = useState<View_>('handovers');
  const isHead = useIsSecurityHead();
  const [status, setStatus] = useState<string | null>(null);
  const board = useQuery({
    queryKey: ['handovers', 'board', status],
    queryFn: () => api.handoverBoard(status ? { status } : {}),
    enabled: view === 'handovers',
  });
  const book = useQuery({ queryKey: ['ob', 'board'], queryFn: () => api.obList({ hours: 24 }), enabled: view === 'book' });
  const active = view === 'handovers' ? board : book;

  return (
    <Screen
      title="Shift Handovers"
      loading={active.isLoading}
      error={active.error ? (active.error instanceof Error ? active.error.message : 'Could not load') : null}
      onRetry={() => active.refetch()}
      onRefresh={async () => {
        await active.refetch();
      }}
    >
      <Segmented<View_>
        value={view}
        options={[
          { value: 'handovers', label: 'Handovers' },
          { value: 'book', label: 'Occurrence Book' },
        ]}
        onChange={setView}
      />
      <View style={{ height: spacing.md }} />

      {view === 'handovers' && isHead ? (
        <Pressable style={s.headBtn} onPress={() => router.push('/handover-head')}>
          <Ionicons name="shield-outline" size={20} color="#fff" />
          <Text style={s.headBtnText}>Hand over my Security Head duty</Text>
          <Ionicons name="chevron-forward" size={18} color="#fff" />
        </Pressable>
      ) : null}
      {view === 'handovers' ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
            {STATUSES.map((st) => (
              <Pressable key={st ?? 'all'} style={[s.chip, status === st && s.chipOn]} onPress={() => setStatus(st)}>
                <Text style={[s.chipText, status === st && s.chipTextOn]}>{st ?? 'All'}</Text>
              </Pressable>
            ))}
          </ScrollView>
          {(board.data ?? []).length === 0 ? <Text style={s.muted}>No handovers in the last 2 days.</Text> : null}
          {(board.data ?? []).map((h) => (
            <Pressable
              key={h.name}
              style={s.row}
              onPress={() => router.push({ pathname: '/handover-view', params: { name: h.name } })}
            >
              <View style={[s.dot, { backgroundColor: STATUS_COLOR[h.status] ?? COLORS.textMuted }]} />
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>
                  {h.post || h.farm}
                  {h.post ? ` · ${h.farm}` : ''}
                </Text>
                <Text style={s.rowSub}>
                  {h.outgoing_name} → {h.incoming_name} · {fmtDateTime(iso(h.handed_over_at))}
                </Text>
                {h.response_note ? (
                  <Text style={[s.rowSub, { color: COLORS.danger }]} numberOfLines={2}>
                    {h.response_note}
                  </Text>
                ) : null}
              </View>
              <Text style={[s.badge, { color: STATUS_COLOR[h.status] ?? COLORS.textMuted }]}>{h.status}</Text>
              <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
            </Pressable>
          ))}
        </>
      ) : (
        <>
          {(book.data?.entries ?? []).length === 0 ? <Text style={s.muted}>Nothing written in the last 24 hours.</Text> : null}
          {(book.data?.entries ?? []).map((e) => (
            <View key={e.name}>
              <Text style={s.farm}>{e.farm}</Text>
              <ObEntryCard e={e} />
            </View>
          ))}
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  headBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: COLORS.primary,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  headBtnText: { flex: 1, fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: '#fff' },
  chips: { gap: spacing.xs, paddingBottom: spacing.md },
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
  muted: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textMuted },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  dot: { width: 10, height: 10, borderRadius: 5 },
  rowTitle: { fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text },
  rowSub: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted },
  badge: { fontFamily: fontFamily.semiBold, fontSize: fontSize.xs },
  farm: { fontFamily: fontFamily.medium, fontSize: fontSize.xs, color: COLORS.textSecondary, marginBottom: 2 },
});
