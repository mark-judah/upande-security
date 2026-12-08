import { type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

/** Small building blocks shared by the Operations dashboard sections. */

export type ChipOption = { value: string; label: string; count?: number };

export function ChipRow({
  options,
  value,
  onChange,
  wrap,
}: {
  options: ChipOption[];
  value: string;
  onChange: (v: string) => void;
  /** Lay the chips out over several lines instead of one sideways-scrolling row. */
  wrap?: boolean;
}) {
  const chips = options.map((o) => {
    const on = o.value === value;
    return (
      <Pressable key={o.value} onPress={() => onChange(o.value)} style={[k.chip, on && k.chipOn, wrap && { marginBottom: 6 }]}>
        <Text style={[k.chipText, on && k.chipTextOn]}>
          {o.label}
          {o.count !== undefined ? `  ${o.count}` : ''}
        </Text>
      </Pressable>
    );
  });
  if (wrap) return <View style={k.chipWrap}>{chips}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={k.chipRow} contentContainerStyle={{ paddingRight: spacing.md }}>
      {chips}
    </ScrollView>
  );
}

const PILL_COLORS: Record<string, string> = {
  danger: COLORS.danger,
  warn: COLORS.warn,
  success: COLORS.success,
  muted: COLORS.textMuted,
  info: '#1E88E5',
};

export type PillTone = keyof typeof PILL_COLORS;

export function Pill({ label, tone = 'muted' }: { label: string; tone?: PillTone }) {
  const c = PILL_COLORS[tone];
  return (
    <View style={[k.pill, { borderColor: c, backgroundColor: c + '1A' }]}>
      <Text style={[k.pillText, { color: c }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function RowCard({
  icon,
  title,
  pill,
  lines,
  onPress,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  pill?: ReactNode;
  lines: (string | null | undefined | false)[];
  onPress?: () => void;
}) {
  const shown = lines.filter(Boolean) as string[];
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [k.row, pressed && { opacity: 0.7 }]}>
      {icon ? (
        <View style={k.rowIcon}>
          <Ionicons name={icon} size={18} color={COLORS.text} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <View style={k.rowHead}>
          <Text style={k.rowTitle} numberOfLines={1}>
            {title}
          </Text>
          {pill}
        </View>
        {shown.map((l, i) => (
          <Text key={i} style={k.rowLine} numberOfLines={2}>
            {l}
          </Text>
        ))}
      </View>
      {onPress ? <Ionicons name="ellipsis-vertical" size={16} color={COLORS.textMuted} style={{ marginLeft: 4 }} /> : null}
    </Pressable>
  );
}

export function Kpis({ items }: { items: { label: string; value: string | number; tone?: PillTone }[] }) {
  return (
    <View style={k.kpis}>
      {items.map((it) => (
        <View key={it.label} style={k.kpi}>
          <Text style={[k.kpiValue, it.tone ? { color: PILL_COLORS[it.tone] } : null]}>{it.value}</Text>
          <Text style={k.kpiLabel}>{it.label}</Text>
        </View>
      ))}
    </View>
  );
}

/** Loading / error / empty states plus "Show more", around a list. */
export function ListState({
  loading,
  error,
  empty,
  emptyText,
  shown,
  total,
  onMore,
  children,
}: {
  loading: boolean;
  error?: unknown;
  empty: boolean;
  emptyText: string;
  shown: number;
  total: number;
  onMore?: () => void;
  children: ReactNode;
}) {
  if (loading) return <ActivityIndicator style={{ marginVertical: spacing.xl }} color={COLORS.text} />;
  if (error) {
    return (
      <View style={k.error}>
        <Ionicons name="alert-circle-outline" size={18} color={COLORS.danger} />
        <Text style={k.errorText}>{error instanceof Error ? error.message : 'Could not load this list.'}</Text>
      </View>
    );
  }
  if (empty) return <Text style={k.empty}>{emptyText}</Text>;
  return (
    <View>
      {children}
      {onMore && shown < total ? (
        <Pressable onPress={onMore} style={k.more}>
          <Text style={k.moreText}>
            Show more ({shown} of {total})
          </Text>
        </Pressable>
      ) : (
        <Text style={k.count}>
          {total} record{total === 1 ? '' : 's'}
        </Text>
      )}
    </View>
  );
}

export type SheetAction = { label: string; tone?: PillTone; onPress: () => void };

/** A bottom sheet of actions for one record (Android alerts take only 3 buttons). */
export function ActionSheet({
  title,
  subtitle,
  actions,
  onClose,
  children,
}: {
  title: string | null;
  subtitle?: string;
  actions: SheetAction[];
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <Modal visible={!!title} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={k.backdrop} onPress={onClose} />
      <View style={k.sheet}>
        <Text style={k.sheetTitle}>{title}</Text>
        {subtitle ? <Text style={k.sheetSub}>{subtitle}</Text> : null}
        {children ? <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled">{children}</ScrollView> : null}
        {actions.map((a) => (
          <Pressable
            key={a.label}
            onPress={a.onPress}
            style={({ pressed }) => [k.sheetBtn, pressed && { opacity: 0.6 }]}
          >
            <Text style={[k.sheetBtnText, a.tone ? { color: PILL_COLORS[a.tone] } : null]}>{a.label}</Text>
          </Pressable>
        ))}
        <Pressable onPress={onClose} style={k.sheetBtn}>
          <Text style={[k.sheetBtnText, { color: COLORS.textMuted }]}>Close</Text>
        </Pressable>
      </View>
    </Modal>
  );
}

/** "2026-12-08 14:05:33.12" -> "8 Dec 14:05" (server local time, shown as is). */
export function when(v?: string | null): string {
  if (!v) return '';
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (!m) return String(v);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = `${Number(m[3])} ${months[Number(m[2]) - 1]}`;
  return m[4] ? `${day} ${m[4]}:${m[5]}` : day;
}

export const kitStyles = StyleSheet.create({
  section: {
    fontFamily: fontFamily.semiBold,
    fontSize: fontSize.sm,
    color: COLORS.textSecondary,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  label: { fontFamily: fontFamily.semiBold, fontSize: fontSize.xs, color: COLORS.textSecondary, marginTop: spacing.sm },
  body: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.text, marginTop: 2 },
});

const k = StyleSheet.create({
  chipRow: { flexGrow: 0, marginBottom: spacing.sm },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: spacing.xs },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    marginRight: spacing.xs + 2,
  },
  chipOn: { backgroundColor: COLORS.text, borderColor: COLORS.text },
  chipText: { fontFamily: fontFamily.semiBold, fontSize: fontSize.xs, color: COLORS.text },
  chipTextOn: { color: COLORS.textOnPrimary },
  pill: { borderWidth: 1, borderRadius: borderRadius.full, paddingHorizontal: 8, paddingVertical: 1, marginLeft: 6, maxWidth: 140 },
  pillText: { fontFamily: fontFamily.semiBold, fontSize: 10 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rowTitle: { flex: 1, fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text },
  rowLine: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textSecondary, marginTop: 2 },
  kpis: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: spacing.sm },
  kpi: {
    width: '25%',
    padding: 4,
  },
  kpiValue: {
    fontFamily: fontFamily.semiBold,
    fontSize: fontSize.lg,
    color: COLORS.text,
    textAlign: 'center',
    backgroundColor: COLORS.surfaceAlt,
    borderTopLeftRadius: borderRadius.md,
    borderTopRightRadius: borderRadius.md,
    paddingTop: spacing.sm,
  },
  kpiLabel: {
    fontFamily: fontFamily.regular,
    fontSize: 10,
    color: COLORS.textMuted,
    textAlign: 'center',
    backgroundColor: COLORS.surfaceAlt,
    borderBottomLeftRadius: borderRadius.md,
    borderBottomRightRadius: borderRadius.md,
    paddingBottom: spacing.sm,
  },
  error: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    backgroundColor: COLORS.danger + '14',
    marginVertical: spacing.sm,
  },
  errorText: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.danger },
  empty: {
    fontFamily: fontFamily.regular,
    fontSize: fontSize.sm,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginVertical: spacing.xl,
  },
  more: { padding: spacing.md, alignItems: 'center' },
  moreText: { fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text },
  count: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted, textAlign: 'center', marginVertical: spacing.sm },
  backdrop: { flex: 1, backgroundColor: COLORS.overlay },
  sheet: {
    backgroundColor: COLORS.bg,
    borderTopLeftRadius: borderRadius.lg,
    borderTopRightRadius: borderRadius.lg,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
  },
  sheetTitle: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  sheetSub: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted, marginTop: 2, marginBottom: spacing.sm },
  sheetBtn: { paddingVertical: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.border },
  sheetBtnText: { fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text, textAlign: 'center' },
});
