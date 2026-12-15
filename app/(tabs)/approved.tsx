import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, Alert, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { otherVisitIcon } from '@/constants/visitorTypes';
import { Screen } from '@/src/core/ui/Screen';
import { useApprovedAppointments } from '@/lib/hooks/useApprovedAppointments';
import { useCheckIn } from '@/lib/hooks/useCheckIn';
import { useCheckOut } from '@/lib/hooks/useCheckOut';
import { useItemsAwareCheckOut } from '@/components/gate/CheckOutItemsSheet';
import { EntryItemsSheet } from '@/components/gate/EntryItemsSheet';
import { VisitDetailsSheet, type VisitDetails } from '@/components/gate/VisitDetailsSheet';
import { api } from '@/lib/services/api';
import { fmtDateTime, fmtTime, getDuration } from '@/lib/utils/date';
import { useAppointmentTempExit } from '@/lib/hooks/useAppointmentTempExit';
import type { ApprovedAppointmentRow } from '@/lib/services/api';
import { COLORS, fontFamily, fontSize, spacing, borderRadius } from '@/src/core/theme';
import { Button } from '@/src/core/ui/Button';
import { IssueVisitorBadge } from '@/components/gate/IssueVisitorBadge';
import { PassengerBadges } from '@/components/gate/PassengerBadges';
import { VISITOR_BADGE_ENABLED } from '@/constants/featureFlags';
import { useFeatureFlag } from '@/lib/hooks/useSessionInfo';
import { Segmented } from '@/src/core/ui/Segmented';
import { VisitActivityList } from '@/components/gate/VisitActivityList';

// Approved holds every visit the gate needs: the ones ready to enter or
// inside, and (Other visits) the ones awaiting approval, moved, or rejected.
type View_ = 'ready' | 'other';
const VIEW_OPTS: { value: View_; label: string }[] = [
  { value: 'ready', label: 'Ready & inside' },
  { value: 'other', label: 'Other visits' },
];

type Status = 'Approved by Host' | 'Visitor Checked In' | string;

function statusStyle(state: Status) {
  if (state === 'Visitor Checked In') {
    return {
      accent: '#1E88E5',
      tint: 'rgba(30,136,229,0.10)',
      label: 'Inside',
      icon: 'log-in-outline' as keyof typeof Ionicons.glyphMap,
    };
  }
  return {
    accent: '#43A047',
    tint: 'rgba(67,160,71,0.10)',
    label: 'Approved',
    icon: 'checkmark-circle-outline' as keyof typeof Ionicons.glyphMap,
  };
}

function ApprovedCard({
  item,
  onAction,
  busy,
}: {
  item: ApprovedAppointmentRow;
  onAction: (item: ApprovedAppointmentRow) => void;
  busy: boolean;
}) {
  const ss = statusStyle(item.workflow_state);
  const isCheckedIn = item.workflow_state === 'Visitor Checked In';
  const actionLabel = isCheckedIn ? 'CHECK OUT' : 'CHECK IN';
  const actionIcon: keyof typeof Ionicons.glyphMap = isCheckedIn ? 'log-out-outline' : 'log-in-outline';
  const actionColor = isCheckedIn ? COLORS.danger : COLORS.success;
  // Physical numbered badges are a Visitor concept — contractors get
  // scope-of-work + personnel-list compliance tracking instead (see
  // Contractor Personnel), not a badge. This screen's query has no
  // visitor-type filter, so without this check a Contractor appointment
  // that reached Approved by Host would land on the same badge gate as a
  // Visitor. Gated behind VISITOR_BADGE_ENABLED — see constants/featureFlags.ts.
  const visitorBadgesEnabled = useFeatureFlag('feature_visitor_badges');
  const hostReceiptEnabled = useFeatureFlag('feature_host_receipt_confirmation');
  const requiresBadge =
    VISITOR_BADGE_ENABLED && visitorBadgesEnabled && item.custom_visitor_type !== 'Contractor';
  // Same client-side gate as the Gate tab: a visitor badge must be issued
  // before check-in — this screen has its own independent CHECK IN button,
  // so it needs the same enforcement or it's a bypass of the Gate tab's gate.
  const hasBadge = Boolean(item.custom_visitor_badge_number);
  const checkInBlocked = !isCheckedIn && requiresBadge && !hasBadge;
  // An inside visitor can step out briefly and come back without being
  // checked out (feature_gate_temp_exit).
  const tempExitEnabled = useFeatureFlag('feature_gate_temp_exit');
  const tempExit = useAppointmentTempExit();
  const steppedOut = Boolean(item.custom_temp_exit_time);

  return (
    <View style={s.card}>
      <View style={s.cardPadding}>
        <View style={s.cardHeaderRow}>
          <Ionicons name={ss.icon} size={16} color={ss.accent} />
          <Text style={s.cardName} numberOfLines={1}>
            {item.customer_name}
          </Text>
          <View style={[s.stateBadge, { backgroundColor: ss.tint, borderColor: ss.accent }]}>
            <Text style={[s.stateBadgeText, { color: ss.accent }]}>{ss.label}</Text>
          </View>
        </View>

        <View style={s.detailRows}>
          <View style={s.detailRow}>
            <Ionicons name="person-outline" size={13} color={COLORS.textMuted} />
            <Text style={s.detailText}>
              Visiting:{' '}
              <Text style={s.detailBold}>{item.host_name || item.host_id}</Text>
            </Text>
          </View>
          {item.phone ? (
            <View style={s.detailRow}>
              <Ionicons name="call-outline" size={13} color={COLORS.textMuted} />
              <Text style={s.detailText}>{item.phone}</Text>
            </View>
          ) : null}
          {item.other_visit_type ? (
            <View style={s.detailRow}>
              <Ionicons name={otherVisitIcon(item.other_visit_type)} size={13} color={COLORS.textMuted} />
              <Text style={s.detailText}>{item.other_visit_type}</Text>
            </View>
          ) : null}
          {item.purpose ? (
            <View style={[s.detailRow, { alignItems: 'flex-start' }]}>
              <Ionicons name="document-text-outline" size={13} color={COLORS.textMuted} style={{ marginTop: 1 }} />
              <Text style={[s.detailText, { flex: 1 }]} numberOfLines={2}>
                {item.purpose}
              </Text>
            </View>
          ) : null}
          {isCheckedIn && item.check_in_time ? (
            <View style={s.detailRow}>
              <Ionicons name={item.overnight ? 'moon-outline' : 'time-outline'} size={13} color={item.overnight ? '#6D28D9' : COLORS.textMuted} />
              <Text style={[s.detailText, item.overnight ? s.overnightText : { color: COLORS.textMuted }]}>
                {item.overnight ? 'Staying overnight · in since ' : 'In: '}
                {fmtDateTime(item.check_in_time)}
              </Text>
            </View>
          ) : item.scheduled_time ? (
            <View style={s.detailRow}>
              <Ionicons name="time-outline" size={13} color={COLORS.textMuted} />
              <Text style={[s.detailText, { color: COLORS.textMuted }]}>
                Scheduled: {fmtDateTime(item.scheduled_time)}
              </Text>
            </View>
          ) : null}
          {item.transport || item.plate ? (
            <View style={s.detailRow}>
              <Ionicons
                name={item.transport === 'On Foot' ? 'walk-outline' : 'car-outline'}
                size={13}
                color={COLORS.textMuted}
              />
              <Text style={[s.detailText, { color: COLORS.textMuted }]}>
                {[item.transport, item.plate, item.colour].filter(Boolean).join(' · ')}
                {item.passengers > 0 ? ` · +${item.passengers}` : ''}
              </Text>
            </View>
          ) : null}
        </View>

        {!isCheckedIn && requiresBadge ? (
          <IssueVisitorBadge
            appointmentName={item.name}
            currentBadge={item.custom_visitor_badge_number ?? undefined}
            hostReceivedAt={hostReceiptEnabled ? item.custom_host_received_time : undefined}
          />
        ) : null}

        {isCheckedIn && requiresBadge && item.custom_visitor_badge_number ? (
          <PassengerBadges appointmentName={item.name} checkedIn />
        ) : null}

        {isCheckedIn && steppedOut ? (
          <View style={s.steppedOut}>
            <Ionicons name="walk-outline" size={14} color={COLORS.warn} />
            <Text style={s.steppedOutText}>
              Stepped out at {fmtTime(item.custom_temp_exit_time ?? undefined)} · {getDuration(item.custom_temp_exit_time ?? undefined)}
            </Text>
          </View>
        ) : null}
        {isCheckedIn && tempExitEnabled ? (
          <Button
            label={steppedOut ? 'CONFIRM RETURN' : 'STEP OUT'}
            onPress={() => tempExit.mutate({ name: item.name, direction: steppedOut ? 'in' : 'out' })}
            disabled={tempExit.isPending}
            loading={tempExit.isPending}
            color={steppedOut ? COLORS.success : COLORS.warn}
            iconLeft={steppedOut ? 'log-in-outline' : 'walk-outline'}
            style={s.actionBtn}
          />
        ) : null}
        <Button
          label={checkInBlocked ? 'ISSUE BADGE TO CHECK IN' : actionLabel}
          onPress={() => onAction(item)}
          disabled={busy || checkInBlocked}
          loading={busy}
          variant={isCheckedIn ? 'outline' : 'primary'}
          color={checkInBlocked ? COLORS.textMuted : actionColor}
          iconLeft={checkInBlocked ? 'qr-code-outline' : actionIcon}
          style={s.actionBtn}
        />
      </View>
    </View>
  );
}

export default function ApprovedTab() {
  const [view, setView] = useState<View_>('ready');
  const qc = useQueryClient();
  // The list is today's; older approvals are found by searching.
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchText.trim()), 400);
    return () => clearTimeout(t);
  }, [searchText]);
  const searching = search.length >= 2;
  const { data, isFetching, isLoading, error, refetch } = useApprovedAppointments(searching ? search : '');
  const checkIn = useCheckIn();
  const checkOut = useCheckOut();
  const itemsCheckOut = useItemsAwareCheckOut();
  const [activeName, setActiveName] = useState<string | null>(null);
  const itemsEnabled = useFeatureFlag('feature_carried_items');
  // Check-in of a booked visit: first what arrives (vehicle, passengers -
  // the booking may name only the representative), then what they bring
  // in, so their exit can be checked.
  const [detailsFor, setDetailsFor] = useState<ApprovedAppointmentRow | null>(null);
  const [details, setDetails] = useState<VisitDetails | null>(null);
  const [checkingIn, setCheckingIn] = useState<ApprovedAppointmentRow | null>(null);

  async function doCheckIn(item: ApprovedAppointmentRow, d: VisitDetails | null) {
    setActiveName(item.name);
    try {
      await checkIn.mutateAsync({
        name: item.name,
        ...(d
          ? {
              custom_mode_of_transport: d.transport,
              custom_vehicles_number_plate: d.plate,
              custom_vehicles_colour: d.colour,
              passengers: d.passengers,
              organization: d.organization || undefined,
            }
          : {}),
      });
    } finally {
      setActiveName(null);
    }
  }

  // New items are added to whatever the visit already has registered.
  async function addItems(name: string, add: { item: string; qty: number }[]) {
    if (!add.length) return;
    const existing = (await api.getVisitPeopleAndItems(name)).items.map((i) => ({
      carried_by: i.carried_by,
      item: i.item,
      qty: i.qty ?? 1,
      serial_notes: i.serial_notes ?? undefined,
    }));
    await api.saveVisitPeopleAndItems({ appointment: name, items: [...existing, ...add.map((a) => ({ ...a, carried_by: '' }))] });
  }

  const items = data ?? [];
  const inside = items.filter((i) => i.workflow_state === 'Visitor Checked In').length;
  const approved = items.length - inside;

  const onAction = (item: ApprovedAppointmentRow) => {
    if (checkIn.isPending || checkOut.isPending) return;
    if (item.workflow_state === 'Visitor Checked In') {
      itemsCheckOut.begin(item.name, item.customer_name, () => confirmPlainCheckOut(item));
    } else {
      setDetailsFor(item);
    }
  };

  // After the details: the items step when it is on, else check in now.
  const onDetails = (d: VisitDetails) => {
    const item = detailsFor;
    setDetailsFor(null);
    if (!item) return;
    setDetails(d);
    if (itemsEnabled) setCheckingIn(item);
    else doCheckIn(item, d);
  };

  const confirmPlainCheckOut = (item: ApprovedAppointmentRow) => {
    Alert.alert('Check out?', `Check out ${item.customer_name}?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Check out',
        style: 'destructive',
        onPress: async () => {
          setActiveName(item.name);
          try {
            await checkOut.mutateAsync(item.name);
          } finally {
            setActiveName(null);
          }
        },
      },
    ]);
  };

  return (
    <Screen
      title="Approved"
      onRefresh={async () => {
        if (view === 'other') await qc.invalidateQueries({ queryKey: ['gate-activity'] });
        else await refetch();
      }}
    >
      <View style={s.viewSwitch}>
        <Segmented value={view} options={VIEW_OPTS} onChange={setView} />
      </View>
      {view === 'other' ? <VisitActivityList /> : null}
      {itemsCheckOut.sheet}
      <VisitDetailsSheet
        visit={
          detailsFor
            ? {
                key: detailsFor.name,
                holder: detailsFor.customer_name,
                transport: detailsFor.transport,
                plate: detailsFor.plate,
                colour: detailsFor.colour,
                passengers: detailsFor.passengers,
                organization: detailsFor.organization,
              }
            : null
        }
        onClose={() => setDetailsFor(null)}
        onContinue={onDetails}
      />
      <EntryItemsSheet
        entry={checkingIn ? { key: checkingIn.name, holder: checkingIn.customer_name, items: [] } : null}
        onClose={() => setCheckingIn(null)}
        hint="Add what they are bringing in - it is checked again when they leave."
        emptyText={null}
        skipLabel="Nothing - check in"
        saveLabel="Record & check in"
        onSkip={() => {
          const item = checkingIn;
          setCheckingIn(null);
          if (item) doCheckIn(item, details);
        }}
        onSave={async (_ticked, add) => {
          const item = checkingIn;
          if (!item) return;
          await addItems(item.name, add);
          setCheckingIn(null);
          await doCheckIn(item, details);
        }}
      />
      {view === 'ready' ? (
      <>
      <View style={s.pageHeaderRow}>
        <Text style={s.pageTitle}>{searching ? 'Search results' : 'Approved Visitors · Today'}</Text>
        {isLoading || isFetching ? (
          <ActivityIndicator size="small" color={COLORS.textMuted} />
        ) : null}
      </View>

      <View style={s.searchBox}>
        <Ionicons name="search-outline" size={18} color={COLORS.textMuted} />
        <TextInput
          value={searchText}
          onChangeText={setSearchText}
          placeholder="Search other days: name, phone, ID, host"
          placeholderTextColor={COLORS.textMuted}
          style={s.searchInput}
          returnKeyType="search"
          autoCorrect={false}
        />
        {searchText ? (
          <TouchableOpacity onPress={() => setSearchText('')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
          </TouchableOpacity>
        ) : null}
      </View>

      {!searching && !isLoading && items.length > 0 ? (
        <View style={s.summaryRow}>
          <View style={s.summaryBox}>
            <Text style={s.summaryLabel}>READY TO ENTER</Text>
            <Text style={[s.summaryValue, { color: '#43A047' }]}>{approved}</Text>
          </View>
          <View style={s.summaryBox}>
            <Text style={s.summaryLabel}>INSIDE NOW</Text>
            <Text style={[s.summaryValue, { color: '#1E88E5' }]}>{inside}</Text>
          </View>
        </View>
      ) : null}

      {error ? (
        <View style={s.errorBox}>
          <Ionicons name="alert-circle-outline" size={18} color="#E65100" />
          <Text style={s.errorText}>
            {error instanceof Error ? error.message : 'Failed to load'}
          </Text>
        </View>
      ) : null}

      {!isLoading && !error && items.length === 0 ? (
        <View style={s.emptyState}>
          <Ionicons name="calendar-outline" size={56} color={COLORS.border} />
          <Text style={s.emptyTitle}>{searching ? 'No matching visit' : 'No approved visitors today'}</Text>
          <Text style={s.emptySubtitle}>
            {searching ? 'Check the spelling, or try the phone or ID number' : 'Search above for a visit approved for another day'}
          </Text>
        </View>
      ) : null}

      {items.map((item) => (
        <ApprovedCard
          key={item.name}
          item={item}
          onAction={onAction}
          busy={
            (activeName === item.name && (checkIn.isPending || checkOut.isPending)) ||
            itemsCheckOut.loadingName === item.name
          }
        />
      ))}
      </>
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: COLORS.bgMuted },
  content: { padding: spacing.md, paddingBottom: 40 },
  viewSwitch: { marginBottom: spacing.md },
  pageHeaderRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.md },
  pageTitle: { flex: 1, fontSize: fontSize.md, fontFamily: fontFamily.bold, color: COLORS.text },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: fontSize.sm, color: COLORS.text, fontFamily: fontFamily.regular },
  summaryRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  summaryBox: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.sm,
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  summaryLabel: {
    fontSize: fontSize.xs,
    color: COLORS.textMuted,
    fontFamily: fontFamily.semiBold,
  },
  summaryValue: { fontSize: 20, fontFamily: fontFamily.bold, marginTop: 2 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
    marginBottom: 10,
  },
  cardPadding: { padding: 14 },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  cardName: {
    flex: 1,
    fontSize: fontSize.md,
    fontFamily: fontFamily.bold,
    color: COLORS.text,
    marginLeft: spacing.sm - 2,
  },
  stateBadge: {
    borderRadius: 12,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderWidth: 1,
  },
  stateBadgeText: { fontSize: fontSize.xs, fontFamily: fontFamily.semiBold },
  detailRows: { gap: 4 },
  detailRow: { flexDirection: 'row', alignItems: 'center' },
  detailText: {
    fontSize: fontSize.sm,
    color: COLORS.textSecondary,
    fontFamily: fontFamily.regular,
    marginLeft: 5,
  },
  detailBold: { fontFamily: fontFamily.semiBold },
  overnightText: { color: '#6D28D9', fontFamily: fontFamily.semiBold },
  actionBtn: { marginTop: spacing.md },
  steppedOut: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: borderRadius.sm,
    backgroundColor: 'rgba(245,158,11,0.10)',
  },
  steppedOutText: { color: COLORS.warn, fontSize: fontSize.xs, fontFamily: fontFamily.semiBold },
  errorBox: {
    backgroundColor: '#FFF3E0',
    borderRadius: borderRadius.sm,
    padding: spacing.md,
    marginBottom: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
  },
  errorText: {
    color: '#E65100',
    fontSize: fontSize.sm,
    fontFamily: fontFamily.regular,
    marginLeft: spacing.sm,
    flex: 1,
  },
  emptyState: { alignItems: 'center', paddingTop: 60 },
  emptyTitle: {
    color: COLORS.textMuted,
    fontSize: fontSize.md,
    fontFamily: fontFamily.semiBold,
    marginTop: spacing.md,
  },
  emptySubtitle: {
    color: COLORS.border,
    fontSize: fontSize.sm,
    fontFamily: fontFamily.regular,
    marginTop: spacing.xs,
  },
});
