import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { Screen } from '@/src/core/ui/Screen';
import { Button } from '@/src/core/ui/Button';
import { Input } from '@/src/core/ui/Input';
import { api, type HandoverItem, type HandoverSearchHit } from '@/lib/services/api';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { HandoverSummaryCard } from '@/components/ob/HandoverSummaryCard';
import { fmtDateTime } from '@/lib/utils/date';
import { iso } from '@/components/ob/ObEntryCard';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

// End of shift: hand the post over to the next guard - the post's equipment
// (from Security Ops Settings), notes for the next shift, and a summary the
// server fills in. The incoming guard accepts or disputes it on their phone.
// Farms without a roster (or when the listed guard isn't the one taking over)
// search for the person instead.

const CONDITIONS: HandoverItem['condition'][] = ['Good', 'Needs Attention', 'Missing'];

export default function HandoverScreen() {
  const qc = useQueryClient();
  const feedback = useFeedback();
  // One retry only: a refusal (e.g. no farm) should show at once, not after
  // React Query's default 3 retries with back-off.
  const prep = useQuery({ queryKey: ['handovers', 'prepare'], queryFn: () => api.handoverPrepare(), retry: 1 });
  const [items, setItems] = useState<HandoverItem[]>([]);
  const [notes, setNotes] = useState('');
  const [incoming, setIncoming] = useState<string | null>(null);
  const [newItem, setNewItem] = useState('');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [picked, setPicked] = useState<HandoverSearchHit | null>(null);
  // Not on the roster: the server knows no post, so the guard keys it in.
  const [postText, setPostText] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const search = useQuery({
    queryKey: ['handovers', 'search', debounced],
    queryFn: () => api.handoverSearch(debounced),
    enabled: debounced.length >= 2,
    staleTime: 60_000,
    // No retries: each keystroke is a new search, and a refusal should show at once.
    retry: false,
    // Keep the last results on screen while the next search loads.
    placeholderData: keepPreviousData,
  });

  const pickCandidate = (user: string) => {
    setIncoming(user);
    setPicked(null);
  };
  const pickHit = (hit: HandoverSearchHit) => {
    setIncoming(hit.user);
    setPicked(hit);
    setQuery('');
    setDebounced('');
  };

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
    const sameFirst = prep.data.candidates[0];
    if (sameFirst?.same_post && prep.data.candidates.filter((c) => c.same_post).length === 1) setIncoming(sameFirst.user);
  }, [prep.data]);

  const submit = useMutation({
    mutationFn: () => api.handoverSubmit(incoming!, items, notes.trim(), prep.data?.post ? undefined : postText.trim()),
    onSuccess: (h) => {
      feedback.success(`Handed over to ${h.incoming_name}. Waiting for them to accept.`);
      qc.invalidateQueries({ queryKey: ['handovers'] });
      qc.invalidateQueries({ queryKey: ['ob'] });
      router.replace({ pathname: '/handover-view', params: { name: h.name } });
    },
    onError: (e) => feedback.error(e instanceof Error ? e.message : 'Could not hand over'),
  });

  const update = (i: number, patch: Partial<HandoverItem>) =>
    setItems((list) => list.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const p = prep.data;
  const pending = p?.pending;

  return (
    <Screen
      title="Hand Over Post"
      loading={prep.isLoading}
      error={prep.error ? (prep.error instanceof Error ? prep.error.message : 'Could not load') : null}
      onRetry={() => prep.refetch()}
    >
      {pending ? (
        <View style={s.card}>
          <Text style={s.cardTitle}>Already handed over</Text>
          <Text style={s.text}>
            Waiting for {pending.incoming_name} to accept (handed over {fmtDateTime(iso(pending.handed_over_at))}).
          </Text>
          <Button
            label="Open Handover"
            variant="outline"
            onPress={() => router.replace({ pathname: '/handover-view', params: { name: pending.name } })}
          />
        </View>
      ) : p ? (
        <>
          <View style={s.card}>
            <Text style={s.cardTitle}>
              {p.post || p.farm}
              {p.post ? ` · ${p.farm}` : ''}
            </Text>
            <Text style={s.muted}>
              Shift {fmtDateTime(iso(p.shift_start))}
              {p.shift_end ? ` - ${fmtDateTime(iso(p.shift_end))}` : ''} · {p.entries.length} OB entries
            </Text>
          </View>

          {!p.post ? (
            <View style={s.card}>
              <Text style={s.cardTitle}>Which post are you handing over?</Text>
              <Input
                placeholder="e.g. Main Gate, Pack House"
                value={postText}
                onChangeText={setPostText}
                autoCapitalize="words"
                maxLength={140}
              />
              {(p.post_options ?? []).length ? (
                <View style={[s.conds, { flexWrap: 'wrap' }]}>
                  {(p.post_options ?? []).map((g) => (
                    <Pressable
                      key={g}
                      style={[s.cond, postText === g && s.condGood]}
                      onPress={() => setPostText(g)}
                    >
                      <Text style={[s.condText, postText === g && s.condTextOn]}>{g}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          <HandoverSummaryCard summary={p.summary} />

          <Text style={s.section}>Equipment</Text>
          <View style={s.card}>
            {items.length === 0 ? (
              <Text style={s.muted}>No equipment is listed for this post. Add what you are handing over.</Text>
            ) : null}
            {items.map((it, i) => (
              <View key={`${it.item}-${i}`} style={s.item}>
                <View style={s.itemHead}>
                  <Text style={s.itemName}>{it.item}</Text>
                  <View style={s.qty}>
                    <Pressable hitSlop={8} onPress={() => update(i, { qty: Math.max(0, it.qty - 1) })}>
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
                      style={[s.cond, it.condition === c && (c === 'Good' ? s.condGood : s.condBad)]}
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
                  setItems((l) => [...l, { item: newItem.trim(), expected_qty: 0, qty: 1, condition: 'Good', remark: '' }]);
                  setNewItem('');
                }}
              >
                <Ionicons name="add-circle" size={28} color={newItem.trim() ? COLORS.text : COLORS.border} />
              </Pressable>
            </View>
          </View>

          <Text style={s.section}>For the next guard</Text>
          <Input
            placeholder="Open issues, visitors expected, anything they must know"
            value={notes}
            onChangeText={setNotes}
            multiline
            numberOfLines={4}
            maxLength={4000}
            style={{ minHeight: 90, textAlignVertical: 'top' }}
          />

          <Text style={s.section}>Who is taking over?</Text>
          {p.candidates.length === 0 ? (
            <Text style={[s.muted, { marginBottom: spacing.sm }]}>
              Nobody is on the roster to take over here.
            </Text>
          ) : null}
          {p.candidates.map((c) => (
            <Pressable key={c.user} style={[s.cand, incoming === c.user && s.candOn]} onPress={() => pickCandidate(c.user)}>
              <Ionicons
                name={incoming === c.user ? 'radio-button-on' : 'radio-button-off'}
                size={20}
                color={COLORS.text}
              />
              <View style={{ flex: 1 }}>
                <Text style={s.itemName}>{c.name}</Text>
                <Text style={s.muted}>
                  {c.post || 'Same farm'} · from {fmtDateTime(iso(c.starts))}
                  {c.same_post ? ' · this post' : ''}
                </Text>
              </View>
            </Pressable>
          ))}

          {picked ? (
            <Pressable
              style={[s.cand, s.candOn]}
              onPress={() => {
                setPicked(null);
                setIncoming(null);
              }}
            >
              <Ionicons name="radio-button-on" size={20} color={COLORS.text} />
              <View style={{ flex: 1 }}>
                <Text style={s.itemName}>{picked.name}</Text>
                <Text style={s.muted}>{hitDetail(picked)}</Text>
              </View>
            </Pressable>
          ) : null}

          <Text style={[s.muted, { marginBottom: spacing.xs }]}>
            {p.candidates.length ? 'Not on the list? Search for the person taking over:' : 'Search for the person taking over:'}
          </Text>
          <View style={{ marginBottom: spacing.sm }}>
            <Input
              placeholder="Search name or employee number"
              value={query}
              onChangeText={setQuery}
              autoCorrect={false}
              autoCapitalize="words"
            />
            {query.trim().length > 0 && query.trim().length < 2 ? (
              <Text style={s.muted}>Type at least 2 letters.</Text>
            ) : null}
            {search.isFetching ? <Text style={s.muted}>Searching...</Text> : null}
            {search.error ? (
              <Text style={s.muted}>
                {search.error instanceof Error ? search.error.message : 'Search failed'}
              </Text>
            ) : null}
            {debounced.length >= 2 && search.data && search.data.length === 0 && !search.isFetching ? (
              <Text style={s.muted}>
                Nobody with an app login matches "{debounced}". They need a login to accept the handover.
              </Text>
            ) : null}
            {(debounced.length >= 2 ? search.data ?? [] : [])
              .filter((h) => h.user !== picked?.user)
              .map((h) => (
                <Pressable key={h.user} style={s.cand} onPress={() => pickHit(h)}>
                  <Ionicons name="person-outline" size={20} color={COLORS.text} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.itemName}>{h.name}</Text>
                    <Text style={s.muted}>{hitDetail(h)}</Text>
                  </View>
                </Pressable>
              ))}
          </View>

          <Button
            label="Hand Over"
            iconLeft="swap-horizontal"
            onPress={() => submit.mutate()}
            disabled={!incoming || (!p.post && !postText.trim())}
            loading={submit.isPending}
            style={{ marginTop: spacing.md }}
          />
        </>
      ) : null}
    </Screen>
  );
}

function hitDetail(h: HandoverSearchHit) {
  return [h.ref, h.designation, h.farm ? (h.same_farm ? h.farm : `${h.farm} (other farm)`) : '']
    .filter(Boolean)
    .join(' · ');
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
  section: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text, marginBottom: spacing.sm },
  item: { gap: spacing.xs, paddingBottom: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.border },
  itemHead: { flexDirection: 'row', alignItems: 'center' },
  itemName: { flex: 1, fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text },
  qty: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  qtyText: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text, minWidth: 36, textAlign: 'center' },
  conds: { flexDirection: 'row', gap: spacing.xs },
  cond: { paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border },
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
