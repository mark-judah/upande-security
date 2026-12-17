import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert as RNAlert,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Screen } from '@/src/core/ui/Screen';
import { Button } from '@/src/core/ui/Button';
import { Input } from '@/src/core/ui/Input';
import { api, type EmployeeHit, type ReviewQueueVisit, type ReviewVisitInput } from '@/lib/services/api';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { WORKFLOW_META } from '@/constants/workflowStates';
import { fmtDateTime, toFrappeDateTime } from '@/lib/utils/date';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

// Command Center > Visit Approvals: visits waiting on a host or secretary that
// this user may act on (visit_review.review_queue), for Security Heads and
// Visit Approvers. Same workflow actions as Desk; each is recorded on the
// visit under the reviewer's name and the host and gate are told as usual.

const APPROVE = ['Approve Visit', 'Approve on Behalf of Host'];
const REJECT = 'Reject Visit';
const RESCHEDULE = 'Reschedule';
const REDIRECT = 'Redirect to Another Host';
const FORWARD = 'Forward to Host';

export default function VisitApprovalsScreen() {
  const q = useQuery({
    queryKey: ['visit-review-queue'],
    queryFn: () => api.reviewQueue(),
    refetchInterval: 60_000,
  });
  const [typed, setTyped] = useState('');
  const term = typed.trim().toLowerCase();
  const rows = (q.data ?? []).filter(
    (v) =>
      !term ||
      [v.customer_name, v.customer_organization, v.host_name, v.customer_phone_number].some(
        (x) => x && x.toLowerCase().includes(term),
      ),
  );
  return (
    <Screen
      title="Visit Approvals"
      loading={q.isLoading}
      error={q.error ? (q.error instanceof Error ? q.error.message : 'Could not load') : null}
      onRetry={() => q.refetch()}
      onRefresh={async () => {
        await q.refetch();
      }}
    >
      <Text style={s.intro}>
        Visits waiting for a host or secretary in the last 7 days. Approving here approves on the host's behalf; the host
        and the gate are told.
      </Text>
      {(q.data ?? []).length > 5 ? (
        <View style={{ marginBottom: spacing.md }}>
          <Input placeholder="Search visitor, company or host" value={typed} onChangeText={setTyped} autoCorrect={false} />
        </View>
      ) : null}
      {q.data && rows.length === 0 ? <Text style={s.muted}>Nothing waiting for review.</Text> : null}
      {rows.map((v) => (
        <ReviewCard key={v.name} v={v} />
      ))}
    </Screen>
  );
}

function ReviewCard({ v }: { v: ReviewQueueVisit }) {
  const qc = useQueryClient();
  const feedback = useFeedback();
  const [picker, setPicker] = useState<null | 'date' | 'time'>(null);
  const [when, setWhen] = useState<Date>(() => {
    const d = v.scheduled_time ? new Date(v.scheduled_time.replace(' ', 'T')) : new Date();
    return isNaN(d.getTime()) ? new Date() : d;
  });
  const [redirecting, setRedirecting] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const review = useMutation({
    mutationFn: (input: ReviewVisitInput) => api.reviewVisit(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['visit-review-queue'] });
      qc.invalidateQueries({ queryKey: ['ops'] });
      qc.invalidateQueries({ queryKey: ['my-visits'] });
    },
  });
  const actions = v.actions ?? [];
  const approve = actions.find((a) => APPROVE.includes(a));
  const meta = WORKFLOW_META[v.workflow_state as keyof typeof WORKFLOW_META];

  async function run(input: Omit<ReviewVisitInput, 'name'>, done: string) {
    try {
      await review.mutateAsync({ name: v.name, ...input });
      feedback.success(done);
    } catch (e) {
      feedback.error(e instanceof Error ? e.message : 'Could not update the visit');
    }
  }

  function onPick(event: DateTimePickerEvent, d?: Date) {
    if (Platform.OS === 'android') setPicker(null);
    if (event.type === 'dismissed' || !d) return;
    setWhen(d);
    if (Platform.OS === 'android' && picker === 'date') {
      setPicker('time');
      return;
    }
    RNAlert.alert('Reschedule visit?', `Move ${v.customer_name}'s visit to ${d.toLocaleString()}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reschedule',
        onPress: () =>
          run({ action: RESCHEDULE, scheduled_time: toFrappeDateTime(d) }, `Moved to ${d.toLocaleString()}`),
      },
    ]);
  }

  return (
    <View style={s.card}>
      <View style={s.row}>
        <Text style={s.name} numberOfLines={1}>
          {v.customer_name}
        </Text>
        <View style={[s.pill, { borderColor: meta?.color ?? COLORS.textMuted }]}>
          <Text style={[s.pillText, { color: meta?.color ?? COLORS.textMuted }]} numberOfLines={1}>
            {v.workflow_state.replace('Pending ', '')}
          </Text>
        </View>
      </View>
      <Text style={s.sub}>
        {[v.custom_visitor_type, v.customer_organization].filter(Boolean).join(' · ')}
      </Text>
      <Line icon="person-outline" text={`Host: ${v.host_name || v.custom_meet_with || 'none'}`} />
      {v.scheduled_time ? <Line icon="time-outline" text={fmtDateTime(v.scheduled_time)} /> : null}
      {v.customer_phone_number ? (
        <Pressable onPress={() => Linking.openURL(`tel:${v.customer_phone_number}`)}>
          <Line icon="call-outline" text={v.customer_phone_number} link />
        </Pressable>
      ) : null}
      {v.customer_details ? <Text style={s.purpose}>{v.customer_details}</Text> : null}
      <Text style={s.muted}>Booked {fmtDateTime(v.creation)}</Text>

      <View style={s.actions}>
        {approve ? (
          <Button
            label="Approve"
            iconLeft="checkmark-circle-outline"
            color={COLORS.success}
            loading={review.isPending}
            onPress={() =>
              RNAlert.alert('Approve visit?', `Approve ${v.customer_name}'s visit on behalf of the host?`, [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Approve', onPress: () => run({ action: approve }, `${v.customer_name} approved`) },
              ])
            }
            style={s.actionBtn}
          />
        ) : null}
        {actions.includes(REJECT) ? (
          <Button
            label="Reject"
            variant="outline"
            color={COLORS.danger}
            iconLeft="close-circle-outline"
            disabled={review.isPending}
            onPress={() => setRejecting(true)}
            style={s.actionBtn}
          />
        ) : null}
      </View>
      <View style={s.actions}>
        {actions.includes(RESCHEDULE) ? (
          <SmallBtn icon="calendar-outline" label="Reschedule" onPress={() => setPicker('date')} />
        ) : null}
        {actions.includes(REDIRECT) ? (
          <SmallBtn icon="people-outline" label="Other host" onPress={() => setRedirecting(true)} />
        ) : null}
        {actions.includes(FORWARD) ? (
          <SmallBtn
            icon="arrow-forward-circle-outline"
            label="Send to host"
            onPress={() => run({ action: FORWARD }, 'Sent to the host')}
          />
        ) : null}
      </View>
      {picker ? (
        <DateTimePicker
          value={when}
          mode={Platform.OS === 'ios' ? 'datetime' : picker}
          minimumDate={new Date()}
          is24Hour
          onChange={onPick}
        />
      ) : null}
      <RejectSheet
        open={rejecting}
        name={v.customer_name}
        busy={review.isPending}
        onClose={() => setRejecting(false)}
        onReject={(note) =>
          run({ action: REJECT, note }, `${v.customer_name}'s visit rejected`).then(() => setRejecting(false))
        }
      />
      <HostSheet
        open={redirecting}
        current={v.custom_meet_with}
        onClose={() => setRedirecting(false)}
        onPick={(h) =>
          run({ action: REDIRECT, new_host: h.name }, `Sent to ${h.employee_name}`).then(() => setRedirecting(false))
        }
      />
    </View>
  );
}

function Line({ icon, text, link }: { icon: keyof typeof Ionicons.glyphMap; text: string; link?: boolean }) {
  return (
    <View style={s.meta}>
      <Ionicons name={icon} size={14} color={COLORS.textMuted} />
      <Text style={[s.metaText, link && s.link]}>{text}</Text>
    </View>
  );
}

function SmallBtn({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable style={s.small} onPress={onPress} hitSlop={4}>
      <Ionicons name={icon} size={16} color={COLORS.text} />
      <Text style={s.smallText}>{label}</Text>
    </Pressable>
  );
}

function RejectSheet({
  open,
  name,
  busy,
  onClose,
  onReject,
}: {
  open: boolean;
  name: string;
  busy: boolean;
  onClose: () => void;
  onReject: (note: string) => void;
}) {
  const [note, setNote] = useState('');
  useEffect(() => {
    if (open) setNote('');
  }, [open]);
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={s.sheet}>
        <Text style={s.sheetTitle}>Reject {name}'s visit?</Text>
        <TextInput
          style={s.note}
          placeholder="Reason (optional, kept on the visit)"
          placeholderTextColor={COLORS.textMuted}
          value={note}
          onChangeText={setNote}
          multiline
          maxLength={500}
        />
        <Button label="Reject Visit" color={COLORS.danger} loading={busy} onPress={() => onReject(note.trim())} />
        <Button label="Cancel" variant="ghost" onPress={onClose} />
      </View>
    </Modal>
  );
}

function HostSheet({
  open,
  current,
  onClose,
  onPick,
}: {
  open: boolean;
  current?: string | null;
  onClose: () => void;
  onPick: (h: EmployeeHit) => void;
}) {
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQuery(typed.trim()), 300);
    return () => clearTimeout(t);
  }, [typed]);
  const hits = useQuery({
    queryKey: ['employee-search', query],
    queryFn: () => api.searchEmployees(query),
    enabled: open && query.length >= 2,
    retry: false,
  });
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={[s.sheet, { maxHeight: '75%' }]}>
        <Text style={s.sheetTitle}>Send to another host</Text>
        <Input placeholder="Search employee name or ID" value={typed} onChangeText={setTyped} autoCorrect={false} />
        {hits.isFetching ? <ActivityIndicator style={{ marginTop: spacing.sm }} /> : null}
        {(hits.data ?? [])
          .filter((h) => h.name !== current && h.status !== 'Left')
          .slice(0, 12)
          .map((h) => (
            <Pressable
              key={h.name}
              style={s.hit}
              onPress={() =>
                RNAlert.alert('Send to this host?', `${h.employee_name} will be asked to approve.`, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Send', onPress: () => onPick(h) },
                ])
              }
            >
              <Text style={s.hitName}>{h.employee_name}</Text>
              <Text style={s.muted}>{[h.name, h.designation, h.department].filter(Boolean).join(' · ')}</Text>
            </Pressable>
          ))}
        <Button label="Cancel" variant="ghost" onPress={onClose} />
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  intro: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textSecondary, marginBottom: spacing.md },
  muted: { fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    gap: 4,
    marginBottom: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { flex: 1, fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  pill: { borderWidth: 1, borderRadius: borderRadius.full, paddingHorizontal: 8, paddingVertical: 2, maxWidth: 160 },
  pillText: { fontFamily: fontFamily.medium, fontSize: 11 },
  sub: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textSecondary },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metaText: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.text },
  link: { color: COLORS.primary, textDecorationLine: 'underline' },
  purpose: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textSecondary, fontStyle: 'italic' },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm, flexWrap: 'wrap' },
  actionBtn: { flex: 1 },
  small: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.full,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
  },
  smallText: { fontFamily: fontFamily.medium, fontSize: fontSize.xs, color: COLORS.text },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    backgroundColor: COLORS.surface,
    padding: spacing.lg,
    gap: spacing.sm,
    borderTopLeftRadius: borderRadius.lg,
    borderTopRightRadius: borderRadius.lg,
  },
  sheetTitle: { fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  note: {
    minHeight: 80,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
    padding: spacing.sm,
    textAlignVertical: 'top',
    color: COLORS.text,
    fontFamily: fontFamily.regular,
  },
  hit: { paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.border },
  hitName: { fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.text },
});
