import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/src/core/ui/Screen';
import { Button } from '@/src/core/ui/Button';
import { Input } from '@/src/core/ui/Input';
import { api, type ObEntry } from '@/lib/services/api';
import { ObEntryCard } from '@/components/ob/ObEntryCard';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

// The guard's Occurrence Book: what happened on the shift, written as it
// happens - numbered per farm like the paper OB, never edited (a mistake gets a
// correction entry). The end of the shift is the Hand Over button.

const CATEGORIES = [
  'Routine',
  'Patrol',
  'Visitor',
  'Vehicle',
  'Keys / Equipment',
  'Power / Utilities',
  'Suspicious Activity',
  'Incident',
  'Other',
];

export default function OccurrenceBookScreen() {
  const qc = useQueryClient();
  const feedback = useFeedback();
  const book = useQuery({ queryKey: ['ob', 'mine'], queryFn: () => api.obList({ hours: 24 }) });
  const handovers = useQuery({ queryKey: ['handovers', 'mine'], queryFn: () => api.handoverMine(), refetchInterval: 60_000 });

  const [category, setCategory] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [correcting, setCorrecting] = useState<ObEntry | null>(null);

  const add = useMutation({
    mutationFn: () =>
      api.obAdd({ category: correcting ? 'Other' : category!, details: details.trim(), correction_of: correcting?.name }),
    onSuccess: (e) => {
      feedback.success(`Written as OB ${e.ob_number}`);
      setDetails('');
      setCategory(null);
      setCorrecting(null);
      qc.invalidateQueries({ queryKey: ['ob'] });
    },
    onError: (e) => feedback.error(e instanceof Error ? e.message : 'Could not write the entry'),
  });

  const waiting = handovers.data?.to_take_over ?? [];
  const lastMine = handovers.data?.mine?.[0];
  const canSave = details.trim().length >= 3 && (correcting || category);

  return (
    <Screen
      title="Occurrence Book"
      loading={book.isLoading}
      error={book.error ? (book.error instanceof Error ? book.error.message : 'Could not load the book') : null}
      onRetry={() => book.refetch()}
      onRefresh={async () => {
        await Promise.all([book.refetch(), handovers.refetch()]);
      }}
    >
      {waiting.map((h) => (
        <Pressable
          key={h.name}
          style={s.banner}
          onPress={() => router.push({ pathname: '/handover-view', params: { name: h.name } })}
        >
          <Ionicons name="swap-horizontal" size={22} color="#fff" />
          <View style={{ flex: 1 }}>
            <Text style={s.bannerTitle}>Handover waiting for you</Text>
            <Text style={s.bannerText}>
              {h.outgoing_name} handed {h.post || h.farm} over. Check and accept it.
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color="#fff" />
        </Pressable>
      ))}

      <View style={s.card}>
        <Text style={s.cardTitle}>{correcting ? `Correct OB ${correcting.ob_number}` : 'New entry'}</Text>
        {correcting ? (
          <View style={s.correcting}>
            <Text style={s.correctingText} numberOfLines={3}>
              {correcting.details}
            </Text>
            <Pressable onPress={() => setCorrecting(null)} hitSlop={8}>
              <Text style={s.link}>Cancel correction</Text>
            </Pressable>
          </View>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
            {CATEGORIES.map((c) => (
              <Pressable key={c} style={[s.chip, category === c && s.chipOn]} onPress={() => setCategory(c)}>
                <Text style={[s.chipText, category === c && s.chipTextOn]}>{c}</Text>
              </Pressable>
            ))}
          </ScrollView>
        )}
        <Input
          placeholder={correcting ? 'What the entry should have said' : 'What happened, where, who was involved'}
          value={details}
          onChangeText={setDetails}
          multiline
          numberOfLines={3}
          maxLength={4000}
          style={{ minHeight: 80, textAlignVertical: 'top' }}
        />
        <Button
          label={correcting ? 'Write Correction' : 'Write in OB'}
          iconLeft="create-outline"
          onPress={() => add.mutate()}
          disabled={!canSave}
          loading={add.isPending}
        />
        <Text style={s.hint}>Entries cannot be changed once written. Long-press an entry to correct it.</Text>
      </View>

      <Button
        label={lastMine?.status === 'Pending' ? `Handover waiting for ${lastMine.incoming_name}` : 'Hand Over Post'}
        iconLeft="swap-horizontal-outline"
        variant="outline"
        onPress={() => router.push('/handover')}
        style={{ marginBottom: spacing.lg }}
      />

      <Text style={s.section}>
        {book.data?.farm ? `${book.data.farm} - last 24 hours` : 'Last 24 hours'}
      </Text>
      {(book.data?.entries ?? []).length === 0 ? (
        <Text style={s.empty}>Nothing written in the book yet.</Text>
      ) : null}
      {(book.data?.entries ?? []).map((e) => (
        <ObEntryCard key={e.name} e={e} onCorrect={(x) => setCorrecting(x)} />
      ))}
    </Screen>
  );
}

const s = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: COLORS.warn,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  bannerTitle: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: '#fff' },
  bannerText: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: '#fff' },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    gap: spacing.sm,
    marginBottom: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  cardTitle: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  chips: { gap: spacing.xs },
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
  correcting: { backgroundColor: COLORS.bgMuted, borderRadius: borderRadius.md, padding: spacing.sm, gap: 4 },
  correctingText: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textSecondary },
  link: { fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.danger },
  hint: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted },
  section: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text, marginBottom: spacing.sm },
  empty: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textMuted },
});
