import { View, Text, TextInput, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, spacing, borderRadius, fontFamily, fontSize } from '@/src/core/theme';

export type PersonnelDraft = { key: string; full_name: string; id_number: string };

let nextKey = 1;
export const newPersonnelDraft = (full_name = '', id_number = ''): PersonnelDraft => ({
  key: `p${nextKey++}`,
  full_name,
  id_number,
});

/**
 * Everyone else an Other Visit's service provider sent, besides the contact
 * person on the form above (who is the team leader): name and ID each. Saved
 * on the visit's Personnel Sent table, as for contractors.
 */
export function PersonnelList({
  rows,
  onChange,
  disabled,
}: {
  rows: PersonnelDraft[];
  onChange: (rows: PersonnelDraft[]) => void;
  disabled?: boolean;
}) {
  const update = (key: string, patch: Partial<PersonnelDraft>) =>
    onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={s.title}>Other personnel</Text>
      <Text style={s.hint}>Everyone else the provider sent. The person above is the team leader.</Text>
      {rows.map((r, i) => (
        <View key={r.key} style={s.row}>
          <Text style={s.num}>{i + 1}</Text>
          <View style={{ flex: 1, gap: 6 }}>
            <TextInput
              value={r.full_name}
              onChangeText={(v) => update(r.key, { full_name: v })}
              placeholder="Full name"
              placeholderTextColor={COLORS.textMuted}
              autoCapitalize="words"
              editable={!disabled}
              style={s.input}
            />
            <TextInput
              value={r.id_number}
              onChangeText={(v) => update(r.key, { id_number: v })}
              placeholder="ID number (optional)"
              placeholderTextColor={COLORS.textMuted}
              keyboardType="number-pad"
              editable={!disabled}
              style={s.input}
            />
          </View>
          <Pressable
            onPress={() => onChange(rows.filter((x) => x.key !== r.key))}
            disabled={disabled}
            hitSlop={8}
            accessibilityLabel={`Remove person ${i + 1}`}
          >
            <Ionicons name="close-circle" size={22} color={COLORS.textMuted} />
          </Pressable>
        </View>
      ))}
      <Pressable
        onPress={() => onChange([...rows, newPersonnelDraft()])}
        disabled={disabled}
        style={({ pressed }) => [s.add, pressed && { opacity: 0.7 }]}
      >
        <Ionicons name="add-circle-outline" size={18} color={COLORS.text} />
        <Text style={s.addText}>Add person</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  title: { fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text },
  hint: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted, marginBottom: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
    marginBottom: spacing.sm,
  },
  num: { width: 18, textAlign: 'center', fontFamily: fontFamily.semiBold, color: COLORS.textSecondary },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    fontSize: 14,
    color: COLORS.text,
    backgroundColor: COLORS.surface,
  },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
    paddingVertical: 12,
  },
  addText: { fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.text },
});
