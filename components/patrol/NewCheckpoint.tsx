import { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { api, type CreatedCheckpoint } from '@/lib/services/api';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { useGateFarm, useGateFarms } from '@/lib/hooks/useGateFarm';
import { collectReadings, type GpsFix } from '@/lib/utils/gps';
import { Button } from '@/src/core/ui/Button';
import { Card } from '@/src/core/ui/Card';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

const READINGS = 10;

/**
 * Security Head / System Manager: add a patrol checkpoint standing where it
 * goes. The server creates it (with its QR) and sets its position from the
 * GPS readings in one step (checkpoints.create_checkpoint). The QR is then
 * printed and fixed at that spot.
 */
export function NewCheckpoint() {
  const feedback = useFeedback();
  const qc = useQueryClient();
  const here = useGateFarm().farm;
  const farms = useGateFarms(true);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [hint, setHint] = useState('');
  const [farm, setFarm] = useState<string | null>(null);
  const [readings, setReadings] = useState<GpsFix[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [made, setMade] = useState<CreatedCheckpoint | null>(null);
  const chosenFarm = farm ?? here ?? null;
  const busy = readings !== null || saving;

  async function create() {
    if (name.trim().length < 2) return feedback.warning('Give the checkpoint a name');
    if (!chosenFarm) return feedback.warning('Choose the farm');
    setMade(null);
    setReadings([]);
    try {
      const got = await collectReadings({ count: READINGS, onUpdate: setReadings });
      setReadings(null);
      if (!got) return feedback.warning('Location permission is needed to place a checkpoint');
      setSaving(true);
      const r = await api.createCheckpoint({
        checkpoint_name: name.trim(),
        farm: chosenFarm,
        location_hint: hint.trim() || undefined,
        readings: got.readings.map(({ latitude, longitude, accuracy }) => ({ latitude, longitude, accuracy })),
        mocked: got.mocked ? 1 : 0,
      });
      setMade(r);
      qc.invalidateQueries({ queryKey: ['checkpoints-for-setup'] });
      if (r.has_position) feedback.success(`${r.checkpoint_name} created (±${r.accuracy_m} m)`);
      else feedback.warning(`${r.checkpoint_name} created, but its position was not set: ${r.position_error}`);
      setName('');
      setHint('');
    } catch (e) {
      feedback.error(e instanceof Error ? e.message : 'Could not create the checkpoint');
    } finally {
      setReadings(null);
      setSaving(false);
    }
  }

  const best = readings?.reduce<number | null>(
    (m, r) => (r.accuracy !== null && (m === null || r.accuracy < m) ? r.accuracy : m),
    null,
  );

  if (!open) {
    return (
      <Button
        label="NEW CHECKPOINT"
        iconLeft="add-circle-outline"
        variant="outline"
        onPress={() => setOpen(true)}
        style={{ marginTop: spacing.sm }}
      />
    );
  }

  return (
    <Card style={{ marginTop: spacing.md, gap: spacing.sm }}>
      <View style={s.head}>
        <Text style={s.title}>New checkpoint</Text>
        <Pressable hitSlop={10} onPress={() => setOpen(false)} disabled={busy}>
          <Ionicons name="close" size={20} color={COLORS.text} />
        </Pressable>
      </View>
      <Text style={s.muted}>Stand right where the QR label will go, in the open, then tap Create here.</Text>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder="Name, e.g. Block 4 water tank"
        placeholderTextColor={COLORS.textMuted}
        editable={!busy}
        maxLength={140}
        style={s.input}
      />
      <TextInput
        value={hint}
        onChangeText={setHint}
        placeholder="Where exactly (optional), e.g. on the pole behind the tank"
        placeholderTextColor={COLORS.textMuted}
        editable={!busy}
        maxLength={500}
        style={s.input}
      />
      <Text style={s.label}>FARM</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {(farms.data ?? []).map((f) => (
          <Pressable
            key={f.farm}
            onPress={() => setFarm(f.farm)}
            disabled={busy}
            style={[s.chip, chosenFarm === f.farm && s.chipOn]}
          >
            <Text style={[s.chipText, chosenFarm === f.farm && s.chipTextOn]}>{f.farm}</Text>
          </Pressable>
        ))}
        {!farms.data?.length && chosenFarm ? (
          <View style={[s.chip, s.chipOn]}>
            <Text style={[s.chipText, s.chipTextOn]}>{chosenFarm}</Text>
          </View>
        ) : null}
      </ScrollView>

      {readings !== null || saving ? (
        <View style={{ alignItems: 'center', paddingVertical: spacing.sm }}>
          <ActivityIndicator color={COLORS.text} />
          <Text style={s.muted}>
            {saving
              ? 'Creating…'
              : `Reading ${readings?.length ?? 0} / ${READINGS}${best != null ? ` · best ±${Math.round(best)} m` : ''} - keep still`}
          </Text>
        </View>
      ) : (
        <Button label="CREATE HERE" iconLeft="locate-outline" onPress={create} disabled={busy} />
      )}

      {made ? (
        <View style={s.made}>
          <Text style={s.madeTitle}>
            {made.checkpoint} · {made.checkpoint_name}
          </Text>
          <Text style={s.muted}>
            {made.farm} ·{' '}
            {made.has_position ? `position set (±${made.accuracy_m} m)` : `position not set - ${made.position_error}`}
          </Text>
          {made.qr_image ? <Image source={{ uri: made.qr_image }} style={s.qr} resizeMode="contain" /> : null}
          <Text style={[s.muted, { textAlign: 'center' }]}>
            Print this QR (dashboard → Checkpoints) and fix it here.
            {made.has_position ? '' : ' Then scan it with Scan & set position to place it.'}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  label: { fontFamily: fontFamily.semiBold, fontSize: fontSize.xs, color: COLORS.textMuted, letterSpacing: 0.6 },
  muted: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textMuted },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: fontSize.md,
    color: COLORS.text,
    backgroundColor: COLORS.surface,
  },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border },
  chipOn: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  chipText: { fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.text },
  chipTextOn: { color: COLORS.textOnPrimary },
  made: {
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    backgroundColor: COLORS.bgMuted,
    alignItems: 'center',
    gap: 6,
  },
  madeTitle: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text, textAlign: 'center' },
  qr: { width: 160, height: 160, backgroundColor: '#fff' },
});
