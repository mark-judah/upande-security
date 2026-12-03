import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Screen } from '@/src/core/ui/Screen';
import { FormSelect } from '@/components/forms/FormSelect';
import { HostSearchField } from '@/components/forms/HostSearchField';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { api } from '@/lib/services/api';
import type { GateCorrectionField, GateCorrectionRecord } from '@/lib/services/api';
import { fmtTime } from '@/lib/utils/date';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

/**
 * Correct Gate Records - a Security Head fixes what guards typed at the gate
 * (names, IDs, plates, host, purpose, driver, mileage) within the correction
 * window after the guard's last action (Security Ops Settings, 40 min by
 * default). Gate times and statuses are not editable. The server checks the
 * role, the farm and the window again on save, and logs every change on the
 * record (api/gate_corrections.py).
 */

const KIND_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  visit: 'person-outline',
  contractor: 'construct-outline',
  staff: 'id-card-outline',
  attendance: 'id-card-outline',
  vehicle: 'car-outline',
};

type Values = Record<string, string>;

function toText(v: GateCorrectionField['value']): string {
  return v === null || v === undefined ? '' : String(v);
}

function parseServerTime(s: string): number {
  // "2026-12-03 10:15:00.123456" - server local time, no zone.
  return new Date(s.replace(' ', 'T').slice(0, 19)).getTime();
}

export default function CorrectionsScreen() {
  const feedback = useFeedback();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['gate-corrections'],
    queryFn: () => api.listGateCorrections(),
    refetchInterval: 60_000,
  });
  const [openName, setOpenName] = useState<string | null>(null);

  // Minutes left, on the server's clock: offset = server now - phone now.
  // Re-render every 30 s so the minutes left count down.
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30_000);
    return () => clearInterval(id);
  }, []);
  const offset = useMemo(
    () => (query.data ? parseServerTime(query.data.now) - Date.now() : 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query.dataUpdatedAt],
  );
  const minutesLeft = (r: GateCorrectionRecord) =>
    Math.max(0, Math.floor((parseServerTime(r.editable_until) - (Date.now() + offset)) / 60_000));

  const records = (query.data?.records ?? []).filter((r) => minutesLeft(r) > 0);

  return (
    <Screen
      title="Correct Gate Records"
      loading={query.isLoading}
      error={query.error instanceof Error ? query.error.message : undefined}
      onRetry={() => query.refetch()}
      onRefresh={async () => {
        await query.refetch();
      }}
    >
      <Text style={s.intro}>
        Fix what a guard typed at the gate, up to {query.data?.window_minutes ?? 40} minutes after their last action
        on it. Times and statuses stay as recorded; every change is logged on the record.
      </Text>

      {!query.isLoading && records.length === 0 ? (
        <View style={s.empty}>
          <Ionicons name="checkmark-done-outline" size={28} color={COLORS.textMuted} />
          <Text style={s.emptyText}>Nothing keyed in at your gates within the window.</Text>
        </View>
      ) : null}

      {records.map((r) => (
        <View key={r.kind + r.name} style={s.card}>
          <Pressable
            onPress={() => setOpenName(openName === r.name ? null : r.name)}
            style={({ pressed }) => [s.cardHead, pressed && { opacity: 0.7 }]}
          >
            <View style={s.icon}>
              <Ionicons name={KIND_ICONS[r.kind] ?? 'document-outline'} size={20} color={COLORS.text} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.title}>{r.title}</Text>
              <Text style={s.sub} numberOfLines={1}>
                {[r.kind_label, r.subtitle, r.farm].filter(Boolean).join(' · ')}
              </Text>
              <Text style={s.sub}>
                {fmtTime(r.keyed_at)}
                {r.recorded_by ? ` by ${r.recorded_by}` : ''}
              </Text>
            </View>
            <View style={[s.pill, minutesLeft(r) <= 5 && { backgroundColor: COLORS.warn }]}>
              <Text style={s.pillText}>{minutesLeft(r)} min</Text>
            </View>
          </Pressable>
          {openName === r.name ? (
            <CorrectionForm
              record={r}
              onSaved={(changed) => {
                feedback.success(changed ? 'Correction saved' : 'Nothing changed');
                setOpenName(null);
                qc.invalidateQueries({ queryKey: ['gate-corrections'] });
              }}
              onError={(m) => feedback.error(m)}
            />
          ) : null}
        </View>
      ))}
    </Screen>
  );
}

function CorrectionForm({
  record,
  onSaved,
  onError,
}: {
  record: GateCorrectionRecord;
  onSaved: (changed: boolean) => void;
  onError: (message: string) => void;
}) {
  const initial = useMemo(() => {
    const v: Values = {};
    for (const f of record.fields) v[f.fieldname] = toText(f.value);
    return v;
  }, [record]);
  const [values, setValues] = useState<Values>(initial);
  const [names, setNames] = useState<Record<string, string>>(() => {
    const n: Record<string, string> = {};
    for (const f of record.fields) if (f.display) n[f.fieldname] = f.display;
    return n;
  });
  const needsDepartments = record.fields.some((f) => f.type === 'department');
  const departments = useQuery({
    queryKey: ['gate-departments'],
    queryFn: () => api.listDepartments(),
    enabled: needsDepartments,
    staleTime: 10 * 60 * 1000,
  });

  const save = useMutation({
    mutationFn: () => {
      const changed: Record<string, string | number | null> = {};
      for (const f of record.fields) {
        if (values[f.fieldname] !== initial[f.fieldname]) {
          const v = values[f.fieldname].trim();
          changed[f.fieldname] = v === '' ? null : v;
        }
      }
      if (!Object.keys(changed).length) return Promise.resolve({ changed: [] as string[] });
      return api.saveGateCorrection(record.kind, record.name, changed);
    },
    onSuccess: (r) => onSaved(r.changed.length > 0),
    onError: (e) => onError(e instanceof Error ? e.message : 'Could not save the correction'),
  });

  const set = (fieldname: string, v: string) => setValues((prev) => ({ ...prev, [fieldname]: v }));

  return (
    <View style={s.form}>
      {record.fields.map((f) => {
        const value = values[f.fieldname] ?? '';
        if (f.type === 'select') {
          return (
            <FormSelect
              key={f.fieldname}
              label={f.label}
              value={value}
              options={f.options ?? []}
              onChange={(v) => set(f.fieldname, v)}
            />
          );
        }
        if (f.type === 'department') {
          const list = departments.data ?? [];
          return (
            <FormSelect
              key={f.fieldname}
              label={f.label}
              value={list.find((d) => d.name === value)?.label ?? names[f.fieldname] ?? value}
              options={list.map((d) => d.label)}
              onChange={(label) => set(f.fieldname, list.find((d) => d.label === label)?.name ?? '')}
              iconFor={() => 'business-outline'}
            />
          );
        }
        if (f.type === 'employee') {
          return (
            <HostSearchField
              key={f.fieldname}
              label={f.label}
              selectedHostId={value || null}
              selectedHostName={value ? names[f.fieldname] ?? value : null}
              onSelect={(id, name) => {
                set(f.fieldname, id);
                setNames((prev) => ({ ...prev, [f.fieldname]: name }));
              }}
              onClear={() => set(f.fieldname, '')}
            />
          );
        }
        return (
          <View key={f.fieldname} style={{ marginBottom: spacing.md }}>
            <Text style={s.label}>{f.label}</Text>
            <TextInput
              value={value}
              onChangeText={(v) => set(f.fieldname, v)}
              keyboardType={f.type === 'int' ? 'number-pad' : f.type === 'number' ? 'decimal-pad' : 'default'}
              multiline={f.type === 'longtext'}
              autoCapitalize={f.type === 'text' ? 'words' : 'sentences'}
              placeholderTextColor={COLORS.textMuted}
              style={[s.input, f.type === 'longtext' && { minHeight: 64, textAlignVertical: 'top' }]}
            />
          </View>
        );
      })}
      <Pressable
        onPress={() => save.mutate()}
        disabled={save.isPending}
        style={({ pressed }) => [s.save, (pressed || save.isPending) && { opacity: 0.7 }]}
      >
        {save.isPending ? (
          <ActivityIndicator color={COLORS.textOnPrimary} />
        ) : (
          <Text style={s.saveText}>Save correction</Text>
        )}
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  intro: {
    fontFamily: fontFamily.regular,
    fontSize: fontSize.sm,
    color: COLORS.textSecondary,
    marginBottom: spacing.lg,
  },
  empty: { alignItems: 'center', paddingVertical: 32, gap: 8 },
  emptyText: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textMuted },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
    marginBottom: spacing.sm + 2,
    overflow: 'hidden',
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', padding: spacing.md },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  title: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  sub: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted, marginTop: 2 },
  pill: {
    backgroundColor: COLORS.primary,
    borderRadius: borderRadius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginLeft: spacing.sm,
  },
  pillText: { fontFamily: fontFamily.semiBold, fontSize: fontSize.xs, color: COLORS.textOnPrimary },
  form: { paddingHorizontal: spacing.md, paddingBottom: spacing.md, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: spacing.md },
  label: { fontSize: fontSize.sm, color: COLORS.textMuted, marginBottom: spacing.xs },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    minHeight: 44,
    fontSize: fontSize.sm,
    color: COLORS.text,
    backgroundColor: COLORS.surface,
  },
  save: {
    backgroundColor: COLORS.primary,
    borderRadius: borderRadius.md,
    paddingVertical: spacing.md,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  saveText: { color: COLORS.textOnPrimary, fontFamily: fontFamily.semiBold },
});
