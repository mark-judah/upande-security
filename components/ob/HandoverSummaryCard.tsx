import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { HandoverSummary } from '@/lib/services/api';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

/** The shift at a glance, filled in by the server from records already kept:
 *  visitors and staff still inside, vehicles, incidents, scans, OB entries. */
export function HandoverSummaryCard({ summary }: { summary: HandoverSummary }) {
  const rows: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string }[] = [
    {
      icon: 'people-outline',
      label: 'Visitors inside',
      value: summary.visitors_inside.length
        ? `${summary.visitors_inside.length}: ${summary.visitors_inside.map((v) => v.visitor).slice(0, 8).join(', ')}`
        : 'None',
    },
    { icon: 'log-in-outline', label: 'Signed in, not out', value: String(summary.still_inside) },
    {
      icon: 'car-outline',
      label: 'Vehicles inside',
      value: summary.vehicles_inside.length ? summary.vehicles_inside.slice(0, 10).join(', ') : 'None',
    },
    {
      icon: 'warning-outline',
      label: 'Incidents this shift',
      value: summary.incidents.length
        ? summary.incidents.map((i) => `${i.what} (${i.status || i.severity})`).join('; ')
        : 'None',
    },
    { icon: 'qr-code-outline', label: 'Checkpoint scans', value: String(summary.checkpoint_scans) },
    { icon: 'book-outline', label: 'OB entries', value: String(summary.ob_entries) },
  ];
  return (
    <View style={s.card}>
      <Text style={s.title}>Shift summary</Text>
      {rows.map((r) => (
        <View key={r.label} style={s.row}>
          <Ionicons name={r.icon} size={18} color={COLORS.textSecondary} />
          <Text style={s.label}>{r.label}</Text>
          <Text style={s.value}>{r.value}</Text>
        </View>
      ))}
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
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  label: { width: 130, fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.textSecondary },
  value: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.text },
});
