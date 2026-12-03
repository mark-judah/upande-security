import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ServiceProvider, ServiceProviderPerson } from '@/lib/services/api';
import { fmtDateTime } from '@/lib/utils/date';
import { COLORS, spacing, borderRadius, fontFamily, fontSize } from '@/src/core/theme';

/**
 * Other Visit search results: service providers from the Supplier list or
 * keyed in on earlier visits, and - always last - registering the typed name
 * as a new provider. A new provider is stored on the visit only, never added
 * to Supplier; the next search finds it under "Previous visits".
 */
export function ProviderResults({
  query,
  results,
  onPick,
}: {
  query: string;
  results: ServiceProvider[];
  onPick: (provider: ServiceProvider) => void;
}) {
  const typed = query.trim();
  const exact = results.some((r) => r.provider.trim().toLowerCase() === typed.toLowerCase());
  return (
    <View style={{ marginBottom: spacing.md }}>
      {results.length ? (
        results.map((r) => (
          <Pressable
            key={`${r.source}:${r.provider}`}
            onPress={() => onPick(r)}
            style={({ pressed }) => [s.row, pressed && { opacity: 0.7 }]}
          >
            <Ionicons
              name={r.source === 'supplier' ? 'business-outline' : 'time-outline'}
              size={20}
              color={COLORS.text}
            />
            <View style={{ flex: 1 }}>
              <Text style={s.name} numberOfLines={1}>
                {r.provider}
              </Text>
              <Text style={s.sub} numberOfLines={1}>
                {r.source === 'supplier' ? 'Supplier' : 'Previous visits'}
                {r.other_visit_type ? ` · ${r.other_visit_type}` : ''}
                {r.last_visit ? ` · last ${fmtDateTime(r.last_visit)}` : ''}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
          </Pressable>
        ))
      ) : (
        <View style={s.notFound}>
          <Ionicons name="information-circle-outline" size={18} color={COLORS.warn} />
          <Text style={s.notFoundText}>
            “{typed}” is not on the supplier list or any earlier visit.
          </Text>
        </View>
      )}
      {typed.length >= 2 && !exact ? (
        <Pressable
          onPress={() =>
            onPick({ provider: typed, source: 'previous', supplier: null, people: [], other_visit_type: null })
          }
          style={({ pressed }) => [s.newBtn, pressed && { opacity: 0.8 }]}
        >
          <Ionicons name="add-circle-outline" size={18} color={COLORS.textOnPrimary} />
          <Text style={s.newText} numberOfLines={1}>
            Register “{typed}” as a new provider
          </Text>
        </Pressable>
      ) : null}
      {typed.length >= 2 && !exact ? (
        <Text style={s.hint}>New providers are kept on their visits only, not added to the supplier list.</Text>
      ) : null}
    </View>
  );
}

/** One-tap fill for the people a provider sent before. */
export function ProviderPeople({
  people,
  onPick,
}: {
  people: ServiceProviderPerson[];
  onPick: (person: ServiceProviderPerson) => void;
}) {
  if (!people.length) return null;
  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={s.peopleTitle}>Sent before — tap to fill in</Text>
      <View style={s.chips}>
        {people.map((p) => (
          <Pressable
            key={`${p.id_number}:${p.name}`}
            onPress={() => onPick(p)}
            style={({ pressed }) => [s.chip, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name="person-outline" size={14} color={COLORS.text} />
            <Text style={s.chipText} numberOfLines={1}>
              {p.name}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
    backgroundColor: COLORS.surface,
    marginBottom: spacing.sm,
  },
  name: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  sub: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textSecondary, marginTop: 2 },
  notFound: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    backgroundColor: '#FFFBEB',
    marginBottom: spacing.sm,
  },
  notFoundText: { flex: 1, fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.text },
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.primary,
    borderRadius: borderRadius.md,
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
  },
  newText: { color: COLORS.textOnPrimary, fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, flexShrink: 1 },
  hint: {
    fontFamily: fontFamily.regular,
    fontSize: fontSize.xs,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  peopleTitle: {
    fontFamily: fontFamily.medium,
    fontSize: fontSize.xs,
    color: COLORS.textSecondary,
    marginBottom: 6,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.full,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: 220,
  },
  chipText: { fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.text, flexShrink: 1 },
});
