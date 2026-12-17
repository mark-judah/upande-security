import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { HeadHandoverSummary } from '@/lib/services/api';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

/** Security Head duty at a glance, per farm, filled in by the server: open
 *  incidents, guard handovers disputed or not yet accepted, people inside.
 *  Farms with nothing to report are left out. */
export function HeadSummaryCard({ summary }: { summary: HeadHandoverSummary }) {
  return (
    <View style={s.card}>
      <Text style={s.title}>Duty summary</Text>
      <Text style={s.muted}>
        {summary.farms_covered} farm{summary.farms_covered === 1 ? '' : 's'} covered
        {summary.farms.length ? '' : ' · nothing open at any farm'}
      </Text>
      {summary.farms.map((f) => {
        const bits: string[] = [];
        if (f.open_incidents)
          bits.push(`${f.open_incidents} open incident${f.open_incidents === 1 ? '' : 's'}`);
        if (f.disputed_handovers)
          bits.push(
            `${f.disputed_handovers} disputed handover${f.disputed_handovers === 1 ? '' : 's'}`,
          );
        if (f.pending_handovers)
          bits.push(
            `${f.pending_handovers} handover${f.pending_handovers === 1 ? '' : 's'} not accepted`,
          );
        if (f.visitors_inside)
          bits.push(`${f.visitors_inside} visitor${f.visitors_inside === 1 ? '' : 's'} inside`);
        if (f.still_inside) bits.push(`${f.still_inside} signed in, not out`);
        const alert = f.disputed_handovers > 0 || f.open_incidents > 0;
        return (
          <View key={f.farm} style={s.row}>
            <Ionicons
              name={alert ? 'alert-circle-outline' : 'business-outline'}
              size={18}
              color={alert ? COLORS.warn : COLORS.textSecondary}
            />
            <Text style={s.label}>{f.farm}</Text>
            <Text style={s.value}>{bits.join(' · ')}</Text>
          </View>
        );
      })}
      {summary.open_incidents.length ? (
        <>
          <Text style={[s.title, { marginTop: spacing.sm }]}>Open incidents</Text>
          {summary.open_incidents.slice(0, 15).map((i) => (
            <Text key={i.name} style={s.value}>
              {i.what} · {i.farm} ({i.status || i.severity})
            </Text>
          ))}
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    gap: spacing.sm,
    marginBottom: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  title: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  muted: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  label: {
    width: 100,
    fontFamily: fontFamily.medium,
    fontSize: fontSize.sm,
    color: COLORS.textSecondary,
  },
  value: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.text },
});
