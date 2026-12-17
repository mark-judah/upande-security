import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/src/core/ui/Screen';
import { Button } from '@/src/core/ui/Button';
import { Input } from '@/src/core/ui/Input';
import { api, type HandoverItem } from '@/lib/services/api';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { HeadSummaryCard } from '@/components/ob/HeadSummaryCard';
import { fmtDateTime } from '@/lib/utils/date';
import { iso } from '@/components/ob/ObEntryCard';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

// Security Head hands their duty (every farm they cover) to the next Security
// Head: items, notes, and a per-farm summary the server fills in (open
// incidents, disputed / unaccepted guard handovers, people inside). The
// incoming head accepts or disputes it on the same handover screen guards use.

const CONDITIONS: HandoverItem['condition'][] = ['Good', 'Needs Attention', 'Missing'];

export default function HeadHandoverScreen() {
  const qc = useQueryClient();
  const feedback = useFeedback();
  const prep = useQuery({
    queryKey: ['handovers', 'prepare-head'],
    queryFn: () => api.headHandoverPrepare(),
    retry: 1,
  });
  const [items, setItems] = useState<HandoverItem[]>([]);
  const [notes, setNotes] = useState('');
  const [incoming, setIncoming] = useState<string | null>(null);
  const [newItem, setNewItem] = useState('');
  const [filter, setFilter] = useState('');

  useEffect(() => {
    if (!prep.data) return;
    setItems(
      prep.data.equipment.map((e) => ({
        item: e.item,
        expected_qty: e.expected_qty,
        qty: e.expected_qty,
        condition: 'Good',
        remark: '',
      })),
    );
    if (prep.data.candidates.length === 1) setIncoming(prep.data.candidates[0].user);
  }, [prep.data]);

  const submit = useMutation({
    mutationFn: () => api.headHandoverSubmit(incoming!, items, notes.trim()),
    onSuccess: (h) => {
      feedback.success(`Handed over to ${h.incoming_name}. Waiting for them to accept.`);
      qc.invalidateQueries({ queryKey: ['handovers'] });
      router.replace({ pathname: '/handover-view', params: { name: h.name } });
    },
    onError: (e) => feedback.error(e instanceof Error ? e.message : 'Could not hand over'),
  });

  const update = (i: number, patch: Partial<HandoverItem>) =>
    setItems((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const p = prep.data;
  const pending = p?.pending;
  const f = filter.trim().toLowerCase();
  const heads = (p?.candidates ?? []).filter(
    (c) => !f || c.name.toLowerCase().includes(f) || c.user.includes(f),
  );

  return (
    <Screen
      title="Hand Over Security Head Duty"
      loading={prep.isLoading}
      error={
        prep.error ? (prep.error instanceof Error ? prep.error.message : 'Could not load') : null
      }
      onRetry={() => prep.refetch()}
    >
      {pending ? (
        <View style={s.card}>
          <Text style={s.cardTitle}>Already handed over</Text>
          <Text style={s.text}>
            Waiting for {pending.incoming_name} to accept (handed over{' '}
            {fmtDateTime(iso(pending.handed_over_at))}).
          </Text>
          <Button
            label="Open Handover"
            variant="outline"
            onPress={() =>
              router.replace({ pathname: '/handover-view', params: { name: pending.name } })
            }
          />
        </View>
      ) : p ? (
        <>
          <View style={s.card}>
            <Text style={s.cardTitle}>Security Head duty</Text>
            <Text style={s.muted}>
              {p.farms.length} farm{p.farms.length === 1 ? '' : 's'}:{' '}
              {p.farms.slice(0, 8).join(', ')}
              {p.farms.length > 8 ? '...' : ''}
            </Text>
            <Text style={s.muted}>On duty since {fmtDateTime(iso(p.since))}</Text>
          </View>

          <HeadSummaryCard summary={p.summary} />

          <Text style={s.section}>Equipment</Text>
          <View style={s.card}>
            {items.length === 0 ? (
              <Text style={s.muted}>
                Nothing is listed for Security Head duty. Add what you are handing over (keys,
                radio, phone...).
              </Text>
            ) : null}
            {items.map((it, i) => (
              <View key={`${it.item}-${i}`} style={s.item}>
                <View style={s.itemHead}>
                  <Text style={s.itemName}>{it.item}</Text>
                  <View style={s.qty}>
                    <Pressable
                      hitSlop={8}
                      onPress={() => update(i, { qty: Math.max(0, it.qty - 1) })}
                    >
                      <Ionicons name="remove-circle-outline" size={24} color={COLORS.text} />
                    </Pressable>
                    <Text style={s.qtyText}>
                      {it.qty}
                      {it.expected_qty ? `/${it.expected_qty}` : ''}
                    </Text>
                    <Pressable hitSlop={8} onPress={() => update(i, { qty: it.qty + 1 })}>
                      <Ionicons name="add-circle-outline" size={24} color={COLORS.text} />
                    </Pressable>
                  </View>
                </View>
                <View style={s.conds}>
                  {CONDITIONS.map((c) => (
                    <Pressable
                      key={c}
                      style={[
                        s.cond,
                        it.condition === c && (c === 'Good' ? s.condGood : s.condBad),
                      ]}
                      onPress={() => update(i, { condition: c, qty: c === 'Missing' ? 0 : it.qty })}
                    >
                      <Text style={[s.condText, it.condition === c && s.condTextOn]}>{c}</Text>
                    </Pressable>
                  ))}
                </View>
                {it.condition !== 'Good' ? (
                  <TextInput
                    style={s.remark}
                    placeholder="What is wrong with it?"
                    placeholderTextColor={COLORS.textMuted}
                    value={it.remark}
                    onChangeText={(t) => update(i, { remark: t })}
                    maxLength={140}
                  />
                ) : null}
              </View>
            ))}
            <View style={s.addRow}>
              <TextInput
                style={[s.remark, { flex: 1 }]}
                placeholder="Add another item"
                placeholderTextColor={COLORS.textMuted}
                value={newItem}
                onChangeText={setNewItem}
                maxLength={140}
              />
              <Pressable
                hitSlop={8}
                disabled={!newItem.trim()}
                onPress={() => {
                  setItems((l) => [
                    ...l,
                    {
                      item: newItem.trim(),
                      expected_qty: 0,
                      qty: 1,
                      condition: 'Good',
                      remark: '',
                    },
                  ]);
                  setNewItem('');
                }}
              >
                <Ionicons
                  name="add-circle"
                  size={28}
                  color={newItem.trim() ? COLORS.text : COLORS.border}
                />
              </Pressable>
            </View>
          </View>

          <Text style={s.section}>For the next Security Head</Text>
          <Input
            placeholder="Open issues, follow-ups, guards to watch, anything they must know"
            value={notes}
            onChangeText={setNotes}
            multiline
            numberOfLines={4}
            maxLength={4000}
            style={{ minHeight: 90, textAlignVertical: 'top' }}
          />

          <Text style={s.section}>Who is taking over?</Text>
          {p.candidates.length === 0 ? (
            <Text style={s.muted}>No other Security Head covers these farms.</Text>
          ) : null}
          {p.candidates.length > 5 ? (
            <View style={{ marginBottom: spacing.sm }}>
              <Input
                placeholder="Search Security Heads"
                value={filter}
                onChangeText={setFilter}
                autoCorrect={false}
              />
            </View>
          ) : null}
          {heads.map((c) => (
            <Pressable
              key={c.user}
              style={[s.cand, incoming === c.user && s.candOn]}
              onPress={() => setIncoming(c.user)}
            >
              <Ionicons
                name={incoming === c.user ? 'radio-button-on' : 'radio-button-off'}
                size={20}
                color={COLORS.text}
              />
              <View style={{ flex: 1 }}>
                <Text style={s.itemName}>{c.name}</Text>
                <Text style={s.muted}>{c.farms}</Text>
              </View>
            </Pressable>
          ))}

          <Button
            label="Hand Over Duty"
            iconLeft="swap-horizontal"
            onPress={() => submit.mutate()}
            disabled={!incoming}
            loading={submit.isPending}
            style={{ marginTop: spacing.md }}
          />
        </>
      ) : null}
    </Screen>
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
  cardTitle: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  text: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.text },
  muted: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted },
  section: {
    fontFamily: fontFamily.semiBold,
    fontSize: fontSize.md,
    color: COLORS.text,
    marginBottom: spacing.sm,
  },
  item: {
    gap: spacing.xs,
    paddingBottom: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  itemHead: { flexDirection: 'row', alignItems: 'center' },
  itemName: { flex: 1, fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text },
  qty: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  qtyText: {
    fontFamily: fontFamily.semiBold,
    fontSize: fontSize.md,
    color: COLORS.text,
    minWidth: 36,
    textAlign: 'center',
  },
  conds: { flexDirection: 'row', gap: spacing.xs },
  cond: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  condGood: { backgroundColor: COLORS.success, borderColor: COLORS.success },
  condBad: { backgroundColor: COLORS.warn, borderColor: COLORS.warn },
  condText: { fontFamily: fontFamily.medium, fontSize: fontSize.xs, color: COLORS.text },
  condTextOn: { color: '#fff' },
  remark: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    fontFamily: fontFamily.regular,
    fontSize: fontSize.sm,
    color: COLORS.text,
  },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  candOn: { borderColor: COLORS.primary, borderWidth: 1.5 },
});
