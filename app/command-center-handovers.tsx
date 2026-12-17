import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { format, subDays } from 'date-fns';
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
// farms - pending, accepted, disputed - and the farms' Occurrence Book. Recent
// by default (2 days / 24 hours), or any farm and day picked. Scoped by the
// server (User Permissions).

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
  const [farm, setFarm] = useState('');
  const [date, setDate] = useState<string | null>(null); // yyyy-MM-dd, null = recent
  const [picking, setPicking] = useState(false);
  const farms = useQuery({ queryKey: ['ops', 'bootstrap'], queryFn: () => api.opsBootstrap(), staleTime: 300_000 });
  const scope = { ...(farm ? { farm } : {}), ...(date ? { date } : {}) };
  const board = useQuery({
    queryKey: ['handovers', 'board', status, farm, date],
    queryFn: () => api.handoverBoard({ ...scope, ...(status ? { status } : {}) }),
    enabled: view === 'handovers',
  });
  const book = useQuery({
    queryKey: ['ob', 'board', farm, date],
    queryFn: () => api.obList({ ...scope, hours: 24 }),
    enabled: view === 'book',
  });
  const today = format(new Date(), 'yyyy-MM-dd');
  const yesterday = format(subDays(new Date(), 1), 'yyyy-MM-dd');
  const recentLabel = view === 'handovers' ? 'Last 2 days' : 'Last 24 h';
  const when = date ? (date === today ? 'today' : date === yesterday ? 'yesterday' : `on ${date}`) : null;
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
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
        {[
          { v: null, l: recentLabel },
          { v: today, l: 'Today' },
          { v: yesterday, l: 'Yesterday' },
        ].map((d) => (
          <Pressable key={d.l} style={[s.chip, date === d.v && s.chipOn]} onPress={() => setDate(d.v)}>
            <Text style={[s.chipText, date === d.v && s.chipTextOn]}>{d.l}</Text>
          </Pressable>
        ))}
        <Pressable
          style={[s.chip, date && date !== today && date !== yesterday ? s.chipOn : null]}
          onPress={() => setPicking(true)}
        >
          <Text style={[s.chipText, date && date !== today && date !== yesterday ? s.chipTextOn : null]}>
            {date && date !== today && date !== yesterday ? date : 'Pick a day'}
          </Text>
        </Pressable>
      </ScrollView>
      {picking ? (
        <DateTimePicker
          value={date ? new Date(`${date}T12:00:00`) : new Date()}
          mode="date"
          maximumDate={new Date()}
          onChange={(e, d) => {
            if (Platform.OS === 'android') setPicking(false);
            if (e.type === 'set' && d) {
              setDate(format(d, 'yyyy-MM-dd'));
              setPicking(false);
            }
          }}
        />
      ) : null}
      {(farms.data?.farms ?? []).length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
          {[{ name: '' }, ...(farms.data?.farms ?? [])].map((f) => (
            <Pressable key={f.name || 'all'} style={[s.chip, farm === f.name && s.chipOn]} onPress={() => setFarm(f.name)}>
              <Text style={[s.chipText, farm === f.name && s.chipTextOn]}>{f.name || 'All farms'}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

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
          {(board.data ?? []).length === 0 ? <Text style={s.muted}>No handovers {when ?? 'in the last 2 days'}{farm ? ` at ${farm}` : ''}.</Text> : null}
          {(board.data ?? []).map((h) => (
            <Pressable
              key={h.name}
              style={s.row}
              onPress={() => router.push({ pathname: '/handover-view', params: { name: h.name } })}
            >
              <View style={[s.dot, { backgroundColor: STATUS_COLOR[h.status] ?? COLORS.textMuted }]} />
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>
                  {h.handover_type === 'Security Head'
                    ? `Security Head duty · ${(h.farms ?? [h.farm]).length} farm${(h.farms ?? [h.farm]).length === 1 ? '' : 's'}`
                    : `${h.post || h.farm}${h.post ? ` · ${h.farm}` : ''}`}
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
          {(book.data?.entries ?? []).length === 0 ? <Text style={s.muted}>Nothing written {when ?? 'in the last 24 hours'}{farm ? ` at ${farm}` : ''}.</Text> : null}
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
