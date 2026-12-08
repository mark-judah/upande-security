import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ObEntry } from '@/lib/services/api';
import { fmtDateTime } from '@/lib/utils/date';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

/** Server datetimes ("YYYY-MM-DD HH:mm:ss") for date-fns parseISO. */
export const iso = (s?: string | null) => (s ? s.replace(' ', 'T') : undefined);

export function ObEntryCard({ e, onCorrect }: { e: ObEntry; onCorrect?: (e: ObEntry) => void }) {
  const special = e.category === 'Handover' || e.category === 'Takeover' || e.category === 'Correction';
  return (
    <Pressable
      style={[s.entry, special && s.entrySpecial]}
      onLongPress={onCorrect && e.category !== 'Correction' ? () => onCorrect(e) : undefined}
      delayLongPress={400}
    >
      <View style={s.entryHead}>
        <Text style={s.obNo}>OB {e.ob_number}</Text>
        <Text style={s.cat}>{e.category}</Text>
        <Text style={s.time}>{fmtDateTime(iso(e.entry_time))}</Text>
      </View>
      <Text style={s.details}>{e.details}</Text>
      <Text style={s.by}>
        {e.guard_name}
        {e.post ? ` · ${e.post}` : ''}
        {e.correction_of ? ' · corrects an earlier entry' : ''}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  entry: {
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
    gap: 4,
  },
  entrySpecial: { borderLeftWidth: 3, borderLeftColor: COLORS.warn },
  entryHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  obNo: { fontFamily: fontFamily.bold, fontSize: fontSize.sm, color: COLORS.text },
  cat: { flex: 1, fontFamily: fontFamily.medium, fontSize: fontSize.xs, color: COLORS.textSecondary },
  time: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted },
  details: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.text },
  by: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted },
});
