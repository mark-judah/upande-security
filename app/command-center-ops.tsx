import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { format, subDays } from 'date-fns';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Screen } from '@/src/core/ui/Screen';
import { api, type OpsScope } from '@/lib/services/api';
import { ChipRow } from '@/components/command/OpsKit';
import { AccessSection, AlertsSection, BadgesSection, GateSection, IncidentsSection, ItemsSection } from '@/components/command/OpsSections';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

/**
 * Operations - every security transaction in one place for Command Center
 * users: visitors (on site / expected / left), access control (staff
 * movements, company vehicles, deliveries, dispatch), incidents, access alerts and the
 * watchlist, badges and stickers, and items carried through the gate - with
 * the actions on each (check in/out, update an incident, close a watchlist
 * entry, mark a badge or sticker, settle an item).
 *
 * It reads the same endpoints as the web Security Dashboard
 * (upande_security.api.dashboard_v2), so the server decides what each user
 * may see and do; a section someone has no access to shows its own error.
 */

type Section = 'gate' | 'access' | 'incidents' | 'alerts' | 'badges' | 'items';
type Period = 'today' | '7d' | '30d';

const PERIODS: { value: Period; label: string; days: number }[] = [
  { value: 'today', label: 'Today', days: 0 },
  { value: '7d', label: '7 days', days: 6 },
  { value: '30d', label: '30 days', days: 29 },
];

export default function OperationsScreen() {
  const qc = useQueryClient();
  const boot = useQuery({ queryKey: ['ops', 'bootstrap'], queryFn: () => api.opsBootstrap(), staleTime: 10 * 60_000 });
  const features = boot.data?.features ?? {};
  const canWatchlist = !!boot.data?.can_watchlist && features.feature_watchlist !== false;
  const showStickers = features.feature_vehicle_stickers !== false;
  const showItems = features.feature_carried_items !== false;

  const sections = useMemo(
    () =>
      [
        { value: 'gate', label: 'Visitors' },
        { value: 'access', label: 'Access control' },
        { value: 'incidents', label: 'Incidents' },
        { value: 'alerts', label: canWatchlist ? 'Alerts & watchlist' : 'Alerts' },
        { value: 'badges', label: showStickers ? 'Badges & stickers' : 'Badges' },
        showItems && { value: 'items', label: 'Items' },
      ].filter(Boolean) as { value: Section; label: string }[],
    [canWatchlist, showStickers, showItems],
  );

  const [section, setSection] = useState<Section>('gate');
  const [period, setPeriod] = useState<Period>('today');
  const [farm, setFarm] = useState('');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setSearch(typed.trim()), 400);
    return () => clearTimeout(id);
  }, [typed]);

  const scope: OpsScope = useMemo(() => {
    const today = new Date();
    const days = PERIODS.find((p) => p.value === period)!.days;
    return {
      from_date: format(subDays(today, days), 'yyyy-MM-dd'),
      to_date: format(today, 'yyyy-MM-dd'),
      farm: farm || undefined,
      search: search || undefined,
    };
  }, [period, farm, search]);

  const farms = boot.data?.farms ?? [];

  return (
    <Screen
      title="Operations"
      onRefresh={async () => {
        await qc.invalidateQueries({ queryKey: ['ops'] });
      }}
    >
      <ChipRow options={sections} value={section} onChange={(v) => setSection(v as Section)} wrap />

      <View style={s.filters}>
        <ChipRow options={PERIODS} value={period} onChange={(v) => setPeriod(v as Period)} />
        {farms.length > 1 ? (
          <ChipRow
            options={[{ value: '', label: 'All farms' }, ...farms.map((f) => ({ value: f.name, label: f.name }))]}
            value={farm}
            onChange={setFarm}
          />
        ) : null}
        <View style={s.search}>
          <Ionicons name="search" size={16} color={COLORS.textMuted} />
          <TextInput
            style={s.searchInput}
            value={typed}
            onChangeText={setTyped}
            placeholder="Search name, ID, phone, plate…"
            placeholderTextColor={COLORS.textMuted}
            returnKeyType="search"
          />
          {typed ? <Ionicons name="close-circle" size={16} color={COLORS.textMuted} onPress={() => setTyped('')} /> : null}
        </View>
      </View>

      {section === 'gate' ? <GateSection scope={scope} /> : null}
      {section === 'access' ? <AccessSection scope={scope} /> : null}
      {section === 'incidents' ? <IncidentsSection scope={scope} /> : null}
      {section === 'alerts' ? <AlertsSection scope={scope} canWatchlist={canWatchlist} /> : null}
      {section === 'badges' ? <BadgesSection scope={scope} showStickers={showStickers} /> : null}
      {section === 'items' ? <ItemsSection scope={scope} /> : null}

      {boot.error ? <Text style={s.note}>Could not load farms: {(boot.error as Error).message}</Text> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  filters: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: borderRadius.md,
    padding: spacing.sm,
    paddingBottom: spacing.xs,
    marginBottom: spacing.md,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.bg,
    borderRadius: borderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
    paddingHorizontal: spacing.sm,
    marginBottom: spacing.xs,
  },
  searchInput: {
    flex: 1,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    fontFamily: fontFamily.regular,
    fontSize: fontSize.sm,
    color: COLORS.text,
  },
  note: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted, marginTop: spacing.md },
});
