import { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Platform,
  Linking,
  ActivityIndicator,
  Alert as RNAlert,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Screen } from '@/src/core/ui/Screen';
import { Card, Alert } from '@/src/core/ui/Card';
import { Button } from '@/src/core/ui/Button';
import { useMyVisits, useReviewVisit } from '@/lib/hooks/useMyVisits';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { WORKFLOW_META } from '@/constants/workflowStates';
import { fmtDateTime, toFrappeDateTime } from '@/lib/utils/date';
import type { MyVisit } from '@/lib/services/api';
import { COLORS, spacing, borderRadius, fontFamily, fontSize } from '@/src/core/theme';

/**
 * My Visitors - the host's own view: visits waiting for their decision,
 * and their visitors for today and later. Approve / Reject / Reschedule go
 * through the same workflow actions as Desk and the Security Dashboard
 * (visit_review.review_visit), which also checks the visit is theirs.
 */

// Workflow action -> button. Only the host-facing ones; anything else the
// workflow offers (redirect, forward) stays on Desk.
const APPROVE = ['Approve Visit', 'Approve on Behalf of Host'];
const REJECT = 'Reject Visit';
const RESCHEDULE = 'Reschedule';

function StatePill({ state }: { state: string }) {
  const meta = WORKFLOW_META[state as keyof typeof WORKFLOW_META];
  const color = meta?.color ?? COLORS.textMuted;
  return (
    <View style={[s.pill, { borderColor: color }]}>
      {meta ? <Ionicons name={meta.icon} size={11} color={color} /> : null}
      <Text style={[s.pillText, { color }]} numberOfLines={1}>
        {state}
      </Text>
    </View>
  );
}

function VisitHeader({ v }: { v: MyVisit }) {
  return (
    <>
      <View style={s.row}>
        <Text style={s.name} numberOfLines={1}>
          {v.customer_name}
        </Text>
        <StatePill state={v.workflow_state} />
      </View>
      {v.customer_organization ? <Text style={s.sub}>{v.customer_organization}</Text> : null}
      {v.scheduled_time ? (
        <View style={s.meta}>
          <Ionicons name="time-outline" size={14} color={COLORS.textMuted} />
          <Text style={s.metaText}>{fmtDateTime(v.scheduled_time)}</Text>
        </View>
      ) : null}
      {v.customer_phone_number ? (
        <Pressable style={s.meta} onPress={() => Linking.openURL(`tel:${v.customer_phone_number}`)}>
          <Ionicons name="call-outline" size={14} color={COLORS.textMuted} />
          <Text style={[s.metaText, s.link]}>{v.customer_phone_number}</Text>
        </Pressable>
      ) : null}
      {v.custom_vehicles_number_plate ? (
        <View style={s.meta}>
          <Ionicons name="car-outline" size={14} color={COLORS.textMuted} />
          <Text style={s.metaText}>{v.custom_vehicles_number_plate}</Text>
        </View>
      ) : null}
      {v.customer_details ? <Text style={s.purpose}>{v.customer_details}</Text> : null}
    </>
  );
}

function WaitingCard({ v, canReview }: { v: MyVisit; canReview: boolean }) {
  const review = useReviewVisit();
  const feedback = useFeedback();
  const [picker, setPicker] = useState<null | 'date' | 'time'>(null);
  const [when, setWhen] = useState<Date>(() => {
    const d = v.scheduled_time ? new Date(v.scheduled_time.replace(' ', 'T')) : new Date();
    return isNaN(d.getTime()) ? new Date() : d;
  });
  const actions = v.actions ?? [];
  const approve = actions.find((a) => APPROVE.includes(a));
  const canReject = actions.includes(REJECT);
  const canReschedule = actions.includes(RESCHEDULE);

  async function run(action: string, scheduled?: Date) {
    try {
      await review.mutateAsync({
        name: v.name,
        action,
        scheduled_time: scheduled ? toFrappeDateTime(scheduled) : undefined,
      });
      feedback.success(
        action === REJECT
          ? `${v.customer_name}'s visit rejected`
          : action === RESCHEDULE
            ? `${v.customer_name}'s visit moved to ${scheduled?.toLocaleString()}`
            : `${v.customer_name} approved - the gate will let them in`,
      );
    } catch (e) {
      feedback.error(e instanceof Error ? e.message : 'Could not update the visit');
    }
  }

  function confirm(label: string, action: string) {
    RNAlert.alert(`${label} visit?`, `${label} ${v.customer_name}'s visit?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: label, style: action === REJECT ? 'destructive' : 'default', onPress: () => run(action) },
    ]);
  }

  // Android shows date then time as two dialogs; iOS one inline picker.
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
      { text: 'Reschedule', onPress: () => run(RESCHEDULE, d) },
    ]);
  }

  return (
    <View style={s.card}>
      <VisitHeader v={v} />
      {canReview && actions.length ? (
        <View style={s.actions}>
          {approve ? (
            <Button
              label="Approve"
              iconLeft="checkmark-circle-outline"
              color={COLORS.success}
              loading={review.isPending}
              onPress={() => confirm('Approve', approve)}
              style={s.actionBtn}
            />
          ) : null}
          {canReschedule ? (
            <Button
              label="Reschedule"
              variant="outline"
              iconLeft="calendar-outline"
              disabled={review.isPending}
              onPress={() => setPicker('date')}
              style={s.actionBtn}
            />
          ) : null}
          {canReject ? (
            <Button
              label="Reject"
              variant="outline"
              color={COLORS.danger}
              iconLeft="close-circle-outline"
              disabled={review.isPending}
              onPress={() => confirm('Reject', REJECT)}
              style={s.actionBtn}
            />
          ) : null}
        </View>
      ) : null}
      {picker ? (
        <DateTimePicker
          value={when}
          mode={Platform.OS === 'ios' ? 'datetime' : picker}
          minimumDate={new Date()}
          is24Hour
          onChange={onPick}
        />
      ) : null}
    </View>
  );
}

export default function MyVisitorsScreen() {
  const q = useMyVisits();
  const data = q.data;
  const waiting = data?.waiting ?? [];
  const upcoming = data?.upcoming ?? [];

  return (
    <Screen
      title="My Visitors"
      loading={q.isLoading}
      error={q.error ? (q.error as Error).message : null}
      onRetry={() => q.refetch()}
      onRefresh={async () => {
        await q.refetch();
      }}
    >
      {data && !data.is_host ? (
        <Alert tone="warn">
          Your login is not linked to an employee record, so no visits can be booked to you. Ask HR to set
          your user on your Employee record.
        </Alert>
      ) : (
        <>
          <Button
            label="Schedule a visit"
            iconLeft="add-circle-outline"
            onPress={() => router.push('/visit-new')}
            style={{ marginBottom: spacing.lg }}
          />

          <View style={s.sectionHead}>
            <Text style={s.sectionTitle}>Waiting for you</Text>
            {q.isFetching ? <ActivityIndicator size="small" color={COLORS.textMuted} /> : null}
          </View>
          {waiting.length && data?.can_review === false ? (
            <Alert tone="info">
              You can see visitors waiting for you, but approving them needs the Visit Approver role. Ask
              your system administrator to add it to your user.
            </Alert>
          ) : null}
          {waiting.length ? (
            waiting.map((v) => <WaitingCard key={v.name} v={v} canReview={data?.can_review !== false} />)
          ) : (
            <Card>
              <Text style={s.empty}>No visitors waiting for your approval.</Text>
            </Card>
          )}

          <Text style={[s.sectionTitle, { marginTop: spacing.lg, marginBottom: spacing.sm }]}>
            Today and upcoming
          </Text>
          {upcoming.length ? (
            upcoming.map((v) => (
              <View key={v.name} style={s.card}>
                <VisitHeader v={v} />
              </View>
            ))
          ) : (
            <Card>
              <Text style={s.empty}>No visits booked to you from today on.</Text>
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  sectionHead: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.sm },
  sectionTitle: { flex: 1, fontFamily: fontFamily.bold, fontSize: fontSize.md, color: COLORS.text },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  name: { flex: 1, fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text },
  sub: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textSecondary, marginTop: 2 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.xs },
  metaText: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textSecondary },
  link: { textDecorationLine: 'underline' },
  purpose: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.text, marginTop: spacing.sm },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: borderRadius.full,
    paddingHorizontal: 8,
    paddingVertical: 2,
    maxWidth: 170,
  },
  pillText: { fontFamily: fontFamily.medium, fontSize: fontSize.xs },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  actionBtn: { flexGrow: 1, minWidth: 100 },
  empty: { fontFamily: fontFamily.regular, fontSize: fontSize.sm, color: COLORS.textMuted },
});
