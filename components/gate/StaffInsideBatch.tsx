import { useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type CheckedInStaffRow } from '@/lib/services/api';
import { useFeatureFlag } from '@/lib/hooks/useSessionInfo';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { COLORS, borderRadius, fontFamily, fontSize, spacing } from '@/src/core/theme';

/**
 * Staff tab: everyone signed in and not yet out, with a box to tick each -
 * so a guard can sign a group out together (end of a shift, a bus leaving).
 *
 * Uses the same calls as the one-by-one check-out (list_checked_in_staff,
 * staff_gate_checkout), one person after another. Someone with registered
 * personal items still inside is left out of a batch: their items are
 * checked at the gate one person at a time, as before.
 */
type Outcome = { name: string; who: string; ok: boolean; note?: string };

function hhmm(v?: string) {
  const m = v?.match(/(\d{1,2}):(\d{2})/);
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
}

export function StaffInsideBatch() {
  const feedback = useFeedback();
  const qc = useQueryClient();
  const itemsEnabled = useFeatureFlag('feature_carried_items');
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcomes, setOutcomes] = useState<Outcome[] | null>(null);

  const inside = useQuery({
    queryKey: ['staff-inside-batch'],
    queryFn: () => api.listCheckedInStaff(),
    refetchInterval: open ? 60_000 : false,
    staleTime: 20_000,
  });
  // Stepped out for a while (temporary exit) is not "inside" to check out.
  const rows = (inside.data?.staff ?? []).filter((r) => !r.custom_temp_exit_time);
  const q = search.trim().toLowerCase();
  const shown = useMemo(
    () =>
      rows.filter(
        (r) =>
          !q ||
          (r.employee_name ?? '').toLowerCase().includes(q) ||
          r.employee.toLowerCase().includes(q) ||
          (r.department ?? '').toLowerCase().includes(q),
      ),
    [rows, q],
  );
  const busy = progress !== null;
  // Only those still on the list count (someone may have been checked out elsewhere).
  const pickedCount = rows.filter((r) => picked.has(r.name)).length;
  const allShownPicked = shown.length > 0 && shown.every((r) => picked.has(r.name));

  const toggle = (name: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(name)) n.delete(name);
      else n.add(name);
      return n;
    });
  const toggleAll = () =>
    setPicked((p) => {
      const n = new Set(p);
      if (allShownPicked) shown.forEach((r) => n.delete(r.name));
      else shown.forEach((r) => n.add(r.name));
      return n;
    });

  async function run(list: CheckedInStaffRow[]) {
    setOutcomes(null);
    setProgress({ done: 0, total: list.length });
    const out: Outcome[] = [];
    for (const r of list) {
      const who = r.employee_name || r.employee;
      try {
        if (itemsEnabled) {
          const items = (await api.getStaffItems(r.name)).items ?? [];
          const still = items.filter((i) => (i.exit_status ?? 'Inside') === 'Inside');
          if (still.length) {
            out.push({ name: r.name, who, ok: false, note: `has ${still.length} item(s) to check - check out on their own` });
            setProgress({ done: out.length, total: list.length });
            continue;
          }
        }
        await api.checkOutStaffAttendance(r.name);
        out.push({ name: r.name, who, ok: true });
      } catch (e) {
        out.push({ name: r.name, who, ok: false, note: e instanceof Error ? e.message : 'failed' });
      }
      setProgress({ done: out.length, total: list.length });
    }
    setProgress(null);
    setOutcomes(out);
    const ok = out.filter((o) => o.ok).length;
    const left = out.length - ok;
    if (left) feedback.warning(`${ok} checked out, ${left} not - see the list`);
    else feedback.success(`${ok} checked out`);
    setPicked((p) => {
      const n = new Set(p);
      out.filter((o) => o.ok).forEach((o) => n.delete(o.name));
      return n;
    });
    qc.invalidateQueries({ queryKey: ['staff-inside-batch'] });
    qc.invalidateQueries({ queryKey: ['checked-in-staff'] });
    qc.invalidateQueries({ queryKey: ['staff-attendance-today'] });
  }

  function confirmRun() {
    const list = rows.filter((r) => picked.has(r.name));
    if (!list.length) return;
    Alert.alert(
      `Check out ${list.length} ${list.length === 1 ? 'person' : 'people'}?`,
      'Each is signed out now, at your gate. Anyone with personal items still inside is left for you to check out on their own.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Check out', style: 'destructive', onPress: () => void run(list) },
      ],
    );
  }

  return (
    <View
      style={{
        marginTop: spacing.md,
        borderWidth: 1,
        borderColor: COLORS.border,
        borderRadius: borderRadius.md,
        backgroundColor: COLORS.surface,
      }}
    >
      <Pressable
        onPress={() => setOpen((o) => !o)}
        style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.md, gap: spacing.sm }}
        accessibilityRole="button"
      >
        <Ionicons name="people-outline" size={20} color={COLORS.text} />
        <Text style={{ flex: 1, fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text }}>
          Staff inside now{inside.data ? ` (${rows.length})` : ''}
        </Text>
        <Text style={{ fontSize: fontSize.xs, color: COLORS.textMuted, fontFamily: fontFamily.regular }}>
          check out several
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.textMuted} />
      </Pressable>

      {open ? (
        <View style={{ paddingHorizontal: spacing.md, paddingBottom: spacing.md, gap: spacing.sm }}>
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search name, staff number or department"
            placeholderTextColor={COLORS.textMuted}
            editable={!busy}
            style={{
              borderWidth: 1,
              borderColor: COLORS.border,
              borderRadius: borderRadius.md,
              paddingHorizontal: spacing.md,
              paddingVertical: 8,
              fontSize: fontSize.sm,
              color: COLORS.text,
            }}
          />

          {inside.isLoading ? <ActivityIndicator color={COLORS.text} /> : null}
          {!inside.isLoading && !rows.length ? (
            <Text style={{ color: COLORS.textMuted, fontSize: fontSize.sm }}>No staff signed in right now.</Text>
          ) : null}

          {shown.length ? (
            <Pressable onPress={toggleAll} disabled={busy} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name={allShownPicked ? 'checkbox' : 'square-outline'} size={22} color={COLORS.primary} />
              <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text }}>
                {allShownPicked ? 'Unselect all' : `Select all${q ? ' shown' : ''} (${shown.length})`}
              </Text>
            </Pressable>
          ) : null}

          {shown.map((r) => {
            const on = picked.has(r.name);
            const result = outcomes?.find((o) => o.name === r.name && !o.ok);
            return (
              <Pressable
                key={r.name}
                onPress={() => toggle(r.name)}
                disabled={busy}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  paddingVertical: 8,
                  borderTopWidth: 1,
                  borderTopColor: COLORS.border,
                }}
              >
                <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? COLORS.primary : COLORS.textMuted} />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text }}>
                    {r.employee_name || r.employee}
                  </Text>
                  <Text style={{ fontSize: fontSize.xs, color: COLORS.textMuted }}>
                    {[r.employee, r.department, r.in_time ? `in ${hhmm(r.in_time)}` : ''].filter(Boolean).join(' · ')}
                  </Text>
                  {result ? (
                    <Text style={{ fontSize: fontSize.xs, color: COLORS.danger, marginTop: 2 }}>{result.note}</Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}

          {progress ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 8 }}>
              <ActivityIndicator color={COLORS.text} />
              <Text style={{ color: COLORS.textMuted, fontSize: fontSize.sm }}>
                Checking out {progress.done} / {progress.total}…
              </Text>
            </View>
          ) : pickedCount ? (
            <Pressable
              onPress={confirmRun}
              style={{
                backgroundColor: COLORS.danger,
                borderRadius: borderRadius.md,
                paddingVertical: 12,
                alignItems: 'center',
                flexDirection: 'row',
                justifyContent: 'center',
                gap: 6,
              }}
              accessibilityRole="button"
            >
              <Ionicons name="log-out-outline" size={18} color="#fff" />
              <Text style={{ color: '#fff', fontFamily: fontFamily.semiBold, fontSize: fontSize.md }}>
                Check out selected ({pickedCount})
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
