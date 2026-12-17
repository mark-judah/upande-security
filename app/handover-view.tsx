import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/src/core/ui/Screen';
import { Button } from '@/src/core/ui/Button';
import { Input } from '@/src/core/ui/Input';
import { api, isHeadSummary } from '@/lib/services/api';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { HandoverSummaryCard } from '@/components/ob/HandoverSummaryCard';
import { HeadSummaryCard } from '@/components/ob/HeadSummaryCard';
import { iso } from '@/components/ob/ObEntryCard';
import { fmtDateTime } from '@/lib/utils/date';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

// One handover. The incoming guard checks each item off and accepts or
// disputes it; the outgoing guard sees whether it was taken and can withdraw
// one still waiting; a Security Head just reads it. The server decides who
// may do what - this screen only offers what fits.

const STATUS_COLOR: Record<string, string> = {
  Pending: COLORS.warn,
  Accepted: COLORS.success,
  Disputed: COLORS.danger,
  Cancelled: COLORS.textMuted,
};

export default function HandoverViewScreen() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const qc = useQueryClient();
  const feedback = useFeedback();
  const q = useQuery({ queryKey: ['handover', name], queryFn: () => api.handoverGet(name!), enabled: Boolean(name) });
  const mine = useQuery({ queryKey: ['handovers', 'mine'], queryFn: () => api.handoverMine() });
  const [received, setReceived] = useState<Record<string, boolean>>({});
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [disputing, setDisputing] = useState(false);

  const h = q.data;
  useEffect(() => {
    if (!h?.items) return;
    setReceived(Object.fromEntries(h.items.map((i) => [i.item, i.condition !== 'Missing'])));
  }, [h?.name, h?.items]);

  const isIncoming = Boolean(h && mine.data?.to_take_over.some((x) => x.name === h.name));
  const isOutgoing = Boolean(h && mine.data?.mine.some((x) => x.name === h.name));
  const missing = (h?.items ?? []).filter((i) => !received[i.item]).map((i) => i.item);

  const done = () => {
    qc.invalidateQueries({ queryKey: ['handovers'] });
    qc.invalidateQueries({ queryKey: ['handover', name] });
    qc.invalidateQueries({ queryKey: ['ob'] });
  };
  const respond = useMutation({
    mutationFn: (accept: boolean) =>
      api.handoverRespond(
        name!,
        accept,
        (h?.items ?? []).map((i) => ({ item: i.item, received: Boolean(received[i.item]), remark: remarks[i.item] })),
        note.trim(),
      ),
    onSuccess: (r) => {
      done();
      const head = r.handover_type === 'Security Head';
      if (r.status === 'Accepted') feedback.success(head ? 'You have taken over Security Head duty.' : 'You have taken over the post.');
      else feedback.warning(head ? 'Handover disputed. They have been told.' : 'Handover disputed. Your Security Head has been told.');
      router.replace('/');
    },
    onError: (e) => feedback.error(e instanceof Error ? e.message : 'Could not save'),
  });
  const cancel = useMutation({
    mutationFn: () => api.handoverCancel(name!),
    onSuccess: () => {
      done();
      feedback.success('Handover withdrawn. You can hand over again.');
      router.replace(h?.handover_type === 'Security Head' ? '/handover-head' : '/handover');
    },
    onError: (e) => feedback.error(e instanceof Error ? e.message : 'Could not cancel'),
  });

  return (
    <Screen
      title="Shift Handover"
      loading={q.isLoading}
      error={q.error ? (q.error instanceof Error ? q.error.message : 'Could not load') : null}
      onRetry={() => q.refetch()}
      onRefresh={async () => {
        await Promise.all([q.refetch(), mine.refetch()]);
      }}
    >
      {h ? (
        <>
          <View style={s.card}>
            <View style={s.headRow}>
              <Text style={s.cardTitle}>{h.post || h.farm}</Text>
              <Text style={[s.status, { backgroundColor: STATUS_COLOR[h.status] ?? COLORS.textMuted }]}>{h.status}</Text>
            </View>
            <Text style={s.text}>
              {h.outgoing_name} → {h.incoming_name}
            </Text>
            <Text style={s.muted}>
              Handed over {fmtDateTime(iso(h.handed_over_at))}
              {h.responded_at ? ` · answered ${fmtDateTime(iso(h.responded_at))}` : ''}
            </Text>
            {h.response_note ? <Text style={s.note}>{h.response_note}</Text> : null}
          </View>

          {h.notes ? (
            <View style={s.card}>
              <Text style={s.cardTitle}>
                {h.handover_type === 'Security Head' ? 'Notes for the next Security Head' : 'Notes for the next guard'}
              </Text>
              <Text style={s.text}>{h.notes}</Text>
            </View>
          ) : null}

          {isHeadSummary(h.summary_data) ? (
            <HeadSummaryCard summary={h.summary_data} />
          ) : h.summary_data ? (
            <HandoverSummaryCard summary={h.summary_data} />
          ) : null}

          <Text style={s.section}>Equipment</Text>
          <View style={s.card}>
            {(h.items ?? []).length === 0 ? <Text style={s.muted}>No equipment listed.</Text> : null}
            {(h.items ?? []).map((i) => {
              const canTick = isIncoming && h.status === 'Pending';
              const got = canTick ? received[i.item] : i.received;
              return (
                <View key={i.item} style={s.item}>
                  <Pressable
                    style={s.itemRow}
                    disabled={!canTick}
                    onPress={() => setReceived((r) => ({ ...r, [i.item]: !r[i.item] }))}
                  >
                    {canTick || h.status !== 'Pending' ? (
                      <Ionicons
                        name={got ? 'checkbox' : 'square-outline'}
                        size={22}
                        color={got ? COLORS.success : COLORS.danger}
                      />
                    ) : (
                      <Ionicons name="cube-outline" size={20} color={COLORS.textSecondary} />
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={s.itemName}>
                        {i.item} × {i.qty}
                        {i.expected_qty && i.expected_qty !== i.qty ? ` (should be ${i.expected_qty})` : ''}
                      </Text>
                      <Text style={[s.muted, i.condition !== 'Good' && { color: COLORS.danger }]}>
                        {i.condition}
                        {i.remark ? ` - ${i.remark}` : ''}
                      </Text>
                    </View>
                  </Pressable>
                  {canTick && !got ? (
                    <TextInput
                      style={s.remark}
                      placeholder="What is missing or wrong?"
                      placeholderTextColor={COLORS.textMuted}
                      value={remarks[i.item] ?? ''}
                      onChangeText={(t) => setRemarks((r) => ({ ...r, [i.item]: t }))}
                      maxLength={140}
                    />
                  ) : null}
                </View>
              );
            })}
          </View>

          {isIncoming && h.status === 'Pending' ? (
            <>
              {disputing || missing.length ? (
                <Input
                  placeholder={missing.length ? 'Anything else to add (optional)' : 'What is wrong with the handover?'}
                  value={note}
                  onChangeText={setNote}
                  multiline
                  numberOfLines={3}
                  maxLength={2000}
                  style={{ minHeight: 70, textAlignVertical: 'top' }}
                />
              ) : null}
              {missing.length ? (
                <Text style={[s.muted, { color: COLORS.danger, marginBottom: spacing.sm }]}>
                  Not received: {missing.join(', ')}. Taking over will be recorded as disputed and your Security
                  Head told.
                </Text>
              ) : null}
              <Button
                label={missing.length ? 'Take Over, Report Missing Items' : 'Accept and Take Over'}
                iconLeft="checkmark-circle-outline"
                onPress={() => respond.mutate(true)}
                loading={respond.isPending}
              />
              {!disputing && !missing.length ? (
                <Button
                  label="Dispute Handover"
                  variant="ghost"
                  onPress={() => setDisputing(true)}
                  style={{ marginTop: spacing.sm }}
                />
              ) : !missing.length ? (
                <Button
                  label="Send Dispute"
                  variant="outline"
                  color={COLORS.danger}
                  disabled={!note.trim()}
                  onPress={() => respond.mutate(false)}
                  loading={respond.isPending}
                  style={{ marginTop: spacing.sm }}
                />
              ) : null}
            </>
          ) : null}

          {isOutgoing && h.status === 'Pending' ? (
            <Button
              label="Withdraw Handover"
              variant="outline"
              onPress={() => cancel.mutate()}
              loading={cancel.isPending}
              style={{ marginTop: spacing.md }}
            />
          ) : null}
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
    gap: spacing.xs,
    marginBottom: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardTitle: { flex: 1, fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  status: {
    color: '#fff',
    fontFamily: fontFamily.semiBold,
    fontSize: fontSize.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
  },
  text: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.text },
  muted: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted },
  note: { fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.danger },
  section: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text, marginBottom: spacing.sm },
  item: { gap: spacing.xs, paddingVertical: spacing.xs },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  itemName: { fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text },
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
});
