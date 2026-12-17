import { useEffect, useState } from 'react';
import { Alert, Text, TextInput, View, StyleSheet } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '@/lib/hooks/useFeedback';
import {
  api,
  type OpsBadge,
  type OpsBucket,
  type OpsGateLogKind,
  type OpsGateLogRow,
  type OpsIncident,
  type OpsItem,
  type OpsScope,
  type OpsSticker,
  type OpsVisit,
  type OpsWatchEntry,
} from '@/lib/services/api';
import { borderRadius, COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';
import {
  ActionSheet,
  ChipRow,
  Kpis,
  ListState,
  Pill,
  RowCard,
  kitStyles,
  when,
  type PillTone,
  type SheetAction,
} from './OpsKit';

/**
 * The sections of the Command Center Operations dashboard. Each reads the
 * same dashboard_v2 endpoint the web Security Dashboard uses and acts through
 * the same server actions, so permissions, workflow and feature switches
 * behave exactly as they do on the web.
 */

export type SectionProps = { scope: OpsScope };

const PAGE = 50;

/** Run a server action, toast the outcome and refresh every dashboard list. */
function useAction() {
  const qc = useQueryClient();
  const feedback = useFeedback();
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    if (busy) return false;
    setBusy(true);
    try {
      await fn();
      feedback.success(ok);
      await qc.invalidateQueries({ queryKey: ['ops'] });
      return true;
    } catch (e) {
      feedback.error(e instanceof Error ? e.message : 'That did not go through.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}

function confirm(title: string, message: string, onYes: () => void) {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Yes', onPress: onYes },
  ]);
}

/** A page size that grows with "Show more" and resets when the filters change. */
function useLimit(deps: unknown[]) {
  const [limit, setLimit] = useState(PAGE);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setLimit(PAGE), deps);
  return { limit, more: () => setLimit((l) => Math.min(l + PAGE, 200)) };
}

const sevTone = (s?: string): PillTone =>
  s === 'Critical' || s === 'High' ? 'danger' : s === 'Medium' ? 'warn' : 'muted';

// ── Gate ────────────────────────────────────────────────────────────────────

const VISIT_VIEWS = [
  { value: 'on_site', label: 'On site now' },
  { value: 'expected', label: 'Expected' },
  { value: 'left', label: 'Left' },
  { value: 'review', label: 'Awaiting host' },
] as const;
type GateView = OpsBucket;

/** Visitors, contractors, Other Visits and customers: who is on site, due, gone. */
export function GateSection({ scope }: SectionProps) {
  const [view, setView] = useState<GateView>('on_site');
  const { limit, more } = useLimit([view, JSON.stringify(scope)]);
  const visits = useQuery({
    queryKey: ['ops', 'visits', view, scope, limit],
    queryFn: () => api.opsVisitorBoard(view, { ...scope, page_length: limit }),
    refetchInterval: 60_000,
  });
  const c = visits.data?.counts;
  const options = VISIT_VIEWS.map((v) => ({ value: v.value, label: v.label, count: c?.[v.value] }));
  return (
    <View>
      <ChipRow options={options} value={view} onChange={(v) => setView(v as GateView)} />
      <VisitList view={view} loading={visits.isLoading} error={visits.error} rows={visits.data?.rows ?? []} total={visits.data?.total ?? 0} onMore={more} />
    </View>
  );
}

const ACCESS_VIEWS = [
  { value: 'staff', label: 'Staff movement' },
  { value: 'vehicles', label: 'Company vehicles' },
  { value: 'receiving', label: 'Deliveries in' },
  { value: 'dispatch', label: 'Dispatch out' },
] as const;
type AccessView = (typeof ACCESS_VIEWS)[number]['value'];

/** Access control: staff (and staff vehicles) in and out, company vehicle
 *  legs, goods received and dispatched at the gate. */
export function AccessSection({ scope }: SectionProps) {
  const [view, setView] = useState<AccessView>('staff');
  return (
    <View>
      <ChipRow options={[...ACCESS_VIEWS]} value={view} onChange={(v) => setView(v as AccessView)} wrap />
      {view === 'staff' ? <StaffList scope={scope} /> : <GateLogList kind={view} scope={scope} />}
    </View>
  );
}

function VisitList({
  view,
  loading,
  error,
  rows,
  total,
  onMore,
}: {
  view: GateView;
  loading: boolean;
  error: unknown;
  rows: OpsVisit[];
  total: number;
  onMore: () => void;
}) {
  const { run } = useAction();
  const [open, setOpen] = useState<OpsVisit | null>(null);
  const actions: SheetAction[] = [];
  if (open?.can_check_out) {
    actions.push({
      label: 'Check out',
      tone: 'danger',
      onPress: () => {
        const v = open;
        setOpen(null);
        confirm('Check out', `Check out ${v.customer_name}?`, () => run(() => api.opsCheckOutVisitor(v.name), 'Checked out'));
      },
    });
  }
  if (open?.can_check_in) {
    actions.push({
      label: 'Check in',
      tone: 'success',
      onPress: () => {
        const v = open;
        setOpen(null);
        confirm('Check in', `Check in ${v.customer_name}?`, () => run(() => api.opsCheckInVisitor(v.name), 'Checked in'));
      },
    });
  }
  const empty =
    view === 'on_site' ? 'Nobody is on site.' : view === 'expected' ? 'Nobody expected in this period.' : 'Nothing here.';
  return (
    <>
      <ListState loading={loading} error={error} empty={rows.length === 0} emptyText={empty} shown={rows.length} total={total} onMore={onMore}>
        {rows.map((v) => (
          <RowCard
            key={v.name}
            icon={v.custom_visitor_type === 'Contractor' ? 'construct-outline' : 'person-outline'}
            title={v.customer_name || v.name}
            pill={<Pill label={v.custom_visitor_type || 'Visitor'} tone="info" />}
            lines={[
              [v.customer_organization, v.custom_meet_with_name && `to see ${v.custom_meet_with_name}`].filter(Boolean).join(' · '),
              v.custom_visit_purpose,
              v.custom_check_in_time
                ? `In ${when(v.custom_check_in_time)}${v.custom_entry_gate ? ` (${v.custom_entry_gate})` : ''}` +
                  (v.custom_check_out_time ? ` → Out ${when(v.custom_check_out_time)}` : '')
                : v.scheduled_time && `Due ${when(v.scheduled_time)}`,
              [v.custom_farmunit, v.custom_vehicles_number_plate, v.workflow_state].filter(Boolean).join(' · '),
            ]}
            onPress={() => setOpen(v)}
          />
        ))}
      </ListState>
      <ActionSheet
        title={open ? open.customer_name || open.name : null}
        subtitle={open ? `${open.name}${open.customer_phone_number ? ' · ' + open.customer_phone_number : ''}${open.custom_id_number ? ' · ID ' + open.custom_id_number : ''}` : ''}
        actions={actions}
        onClose={() => setOpen(null)}
      >
        {open && actions.length === 0 ? (
          <Text style={kitStyles.body}>No gate action is open on this visit from here.</Text>
        ) : null}
      </ActionSheet>
    </>
  );
}

const STAFF_VIEWS = [
  { value: '', label: 'Everyone' },
  { value: 'inside', label: 'Still inside' },
  { value: 'Staff', label: 'Staff' },
  { value: 'Contractor', label: 'Contractors' },
  { value: 'Driver', label: 'Drivers' },
] as const;

/** Gate Movement: staff, contractors and drivers in and out. Paged and
 *  filtered on the server (dashboard_v2.staff_movements), scoped to the
 *  farms the user may see. */
function StaffList({ scope }: SectionProps) {
  const [view, setView] = useState<string>('');
  const { limit, more } = useLimit([view, JSON.stringify(scope)]);
  const q = useQuery({
    queryKey: ['ops', 'staff', view, scope, limit],
    queryFn: () =>
      api.opsGateMovements({
        ...scope,
        party_type: view && view !== 'inside' ? view : undefined,
        inside: view === 'inside' ? 1 : undefined,
        page_length: limit,
      }),
    refetchInterval: 60_000,
  });
  const d = q.data;
  const rows = d?.rows ?? [];
  const t = (date?: string | null, time?: string | null) => (time ? when(`${date ?? ''} ${time}`.trim()) : '');
  const options = STAFF_VIEWS.map((v) => ({
    value: v.value,
    label: v.label,
    count: !d ? undefined : v.value === 'inside' ? d.inside : v.value ? d.counts[v.value] : undefined,
  }));
  return (
    <>
      <ChipRow options={options} value={view} onChange={setView} wrap />
      {d ? (
        <Kpis
          items={[
            { label: 'Movements', value: Object.values(d.counts).reduce((a, b) => a + b, 0) },
            { label: 'Still inside', value: d.inside, tone: 'info' },
          ]}
        />
      ) : null}
      <ListState
        loading={q.isLoading}
        error={q.error}
        empty={rows.length === 0}
        emptyText="No gate movements in this period."
        shown={rows.length}
        total={d?.total ?? 0}
        onMore={more}
      >
        {rows.map((r) => (
          <RowCard
            key={r.name}
            icon={r.party_type === 'Contractor' ? 'construct-outline' : r.party_type === 'Driver' ? 'car-outline' : 'id-card-outline'}
            title={r.employee_name || r.employee || r.id_number || r.name}
            pill={<Pill label={r.time_out ? 'Out' : 'Inside'} tone={r.time_out ? 'muted' : 'info'} />}
            lines={[
              [r.party_type !== 'Staff' && r.party_type, r.employee, r.department, r.staff_category].filter(Boolean).join(' · '),
              `In ${t(r.movement_date, r.time_in) || '-'}${r.entry_gate ? ` (${r.entry_gate})` : ''}${r.time_out ? ` → Out ${t(r.movement_date, r.time_out)}${r.exit_gate ? ` (${r.exit_gate})` : ''}` : ''}`,
              [r.farm, r.vehicle_plate, r.sticker_owner_name && `sticker: ${r.sticker_owner_name}`].filter(Boolean).join(' · '),
              [r.recorded_by_name && `Recorded by ${r.recorded_by_name}`, r.remarks].filter(Boolean).join(' · '),
            ]}
          />
        ))}
      </ListState>
    </>
  );
}

const statusTone = (s?: unknown): PillTone => {
  const v = String(s || '');
  if (/fail|reject|mismatch|discrep|short/i.test(v)) return 'danger';
  if (/pending|partial/i.test(v)) return 'warn';
  if (/verif|pass|ok|match|clear/i.test(v)) return 'success';
  return 'muted';
};

function logRow(kind: OpsGateLogKind, r: OpsGateLogRow) {
  const s = (k: string) => (r[k] === null || r[k] === undefined ? '' : String(r[k]));
  if (kind === 'receiving') {
    return {
      icon: 'cube-outline' as const,
      title: s('supplier') || s('name'),
      status: s('gate_verification_status'),
      lines: [
        [s('purchase_order'), s('vehicle_no'), s('driver_name')].filter(Boolean).join(' · '),
        s('items_summary'),
        `Arrived ${when(s('gate_arrival_time'))}${s('gate') ? ` (${s('gate')})` : ''}${s('gate_departure_time') ? ` → Left ${when(s('gate_departure_time'))}` : ''}`,
        [s('farm'), s('gate_verified_by_name') && `by ${s('gate_verified_by_name')}`].filter(Boolean).join(' · '),
      ],
    };
  }
  if (kind === 'dispatch') {
    return {
      icon: 'exit-outline' as const,
      title: s('reference_name') || s('name'),
      status: s('gate_verification_status'),
      lines: [
        [s('reference_doctype'), s('vehicle_no'), s('driver_name')].filter(Boolean).join(' · '),
        s('items_summary'),
        `Out ${when(s('gate_exit_time'))}${s('gate') ? ` (${s('gate')})` : ''}`,
        [s('farm'), s('gate_verified_by_name') && `by ${s('gate_verified_by_name')}`].filter(Boolean).join(' · '),
      ],
    };
  }
  return {
    icon: 'car-outline' as const,
    title: s('vehicle_no') || s('asset') || s('name'),
    status: s('gate_entry_status') || s('gate_exit_status'),
    lines: [
      s('task_description'),
      [s('from_farm'), s('to_farm')].filter(Boolean).join(' → '),
      s('gate_exit_time') && `Out ${when(s('gate_exit_time'))} (${s('exit_gate') || '-'}) ${s('gate_exit_status')}`,
      s('gate_entry_time') && `In ${when(s('gate_entry_time'))} (${s('entry_gate') || '-'}) ${s('gate_entry_status')}`,
    ],
  };
}

function GateLogList({ kind, scope }: { kind: OpsGateLogKind; scope: OpsScope }) {
  const { limit, more } = useLimit([kind, JSON.stringify(scope)]);
  const q = useQuery({
    queryKey: ['ops', 'gate-log', kind, scope, limit],
    queryFn: () => api.opsGateLog(kind, { ...scope, page_length: limit }),
    refetchInterval: 60_000,
  });
  const rows = q.data?.rows ?? [];
  return (
    <ListState loading={q.isLoading} error={q.error} empty={rows.length === 0} emptyText="Nothing recorded in this period." shown={rows.length} total={q.data?.total ?? 0} onMore={more}>
      {rows.map((r) => {
        const v = logRow(kind, r);
        return <RowCard key={r.name} icon={v.icon} title={v.title} pill={v.status ? <Pill label={v.status} tone={statusTone(v.status)} /> : null} lines={v.lines} />;
      })}
    </ListState>
  );
}

// ── Incidents ───────────────────────────────────────────────────────────────

const INCIDENT_STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];

export function IncidentsSection({ scope }: SectionProps) {
  const [status, setStatus] = useState('active');
  const [open, setOpen] = useState<OpsIncident | null>(null);
  const { limit, more } = useLimit([status, JSON.stringify(scope)]);
  const q = useQuery({
    queryKey: ['ops', 'incidents', scope, status, limit],
    queryFn: () => api.opsIncidentBoard({ ...scope, status: status === 'all' ? undefined : status, page_length: limit }),
    refetchInterval: 60_000,
  });
  const d = q.data;
  const by = d?.by_status ?? {};
  return (
    <View>
      {d ? (
        <Kpis
          items={[
            { label: 'Active', value: d.kpis.active, tone: d.kpis.active ? 'warn' : undefined },
            { label: 'Critical open', value: d.kpis.critical_open, tone: d.kpis.critical_open ? 'danger' : undefined },
            { label: 'High open', value: d.kpis.high_open, tone: d.kpis.high_open ? 'danger' : undefined },
            { label: 'Resolved', value: d.kpis.resolved, tone: 'success' },
          ]}
        />
      ) : null}
      <ChipRow
        value={status}
        onChange={setStatus}
        options={[
          { value: 'active', label: 'Active', count: d?.kpis.active },
          ...INCIDENT_STATUSES.map((s) => ({ value: s, label: s, count: by[s] })),
          { value: 'all', label: 'All', count: d?.kpis.total },
        ]}
      />
      <ListState loading={q.isLoading} error={q.error} empty={(d?.rows ?? []).length === 0} emptyText="No incidents in this period." shown={d?.rows.length ?? 0} total={d?.total ?? 0} onMore={more}>
        {(d?.rows ?? []).map((r) => (
          <RowCard
            key={r.name}
            icon="warning-outline"
            title={r.nature_of_incident || r.name}
            pill={<Pill label={r.severity || '-'} tone={sevTone(r.severity)} />}
            lines={[
              `${r.status || 'Open'} · ${when(r.incident_datetime)}`,
              [r.farm, r.location].filter(Boolean).join(' · '),
              r.description,
              [r.reporter_name && `Reported by ${r.reporter_name}`, r.assigned_to && `assigned ${r.assigned_to}`].filter(Boolean).join(' · '),
            ]}
            onPress={() => setOpen(r)}
          />
        ))}
      </ListState>
      <IncidentSheet incident={open} onClose={() => setOpen(null)} />
    </View>
  );
}

function IncidentSheet({ incident, onClose }: { incident: OpsIncident | null; onClose: () => void }) {
  const { run, busy } = useAction();
  const q = useQuery({
    queryKey: ['ops', 'incident', incident?.name],
    queryFn: () => api.opsIncidentDetail(incident!.name),
    enabled: !!incident,
  });
  const d = q.data;
  const [status, setStatus] = useState('');
  const [resolution, setResolution] = useState('');
  const [actions, setActions] = useState('');
  useEffect(() => {
    setStatus(d?.status || '');
    setResolution(d?.resolution || '');
    setActions(d?.corrective_actions || '');
  }, [d?.name, d?.status, d?.resolution, d?.corrective_actions]);

  const save: SheetAction[] = d?.can_manage
    ? [
        {
          label: busy ? 'Saving…' : 'Save changes',
          tone: 'success',
          onPress: async () => {
            const ok = await run(
              () => api.opsUpdateIncident({ name: d.name, status, resolution, corrective_actions: actions }),
              'Incident updated',
            );
            if (ok) onClose();
          },
        },
      ]
    : [];

  return (
    <ActionSheet
      title={incident ? incident.nature_of_incident || incident.name : null}
      subtitle={incident ? `${incident.name} · ${when(incident.incident_datetime)}` : ''}
      actions={save}
      onClose={onClose}
    >
      {q.isLoading ? <Text style={kitStyles.body}>Loading…</Text> : null}
      {q.error ? <Text style={[kitStyles.body, { color: COLORS.danger }]}>{(q.error as Error).message}</Text> : null}
      {d ? (
        <View>
          <Text style={kitStyles.label}>Where</Text>
          <Text style={kitStyles.body}>{[d.farm, d.location].filter(Boolean).join(' · ') || '-'}</Text>
          <Text style={kitStyles.label}>What happened</Text>
          <Text style={kitStyles.body}>{String(d.description || '-')}</Text>
          <Text style={kitStyles.label}>Reported by</Text>
          <Text style={kitStyles.body}>{d.reporter_name || '-'}</Text>
          {d.attachments?.length ? (
            <Text style={kitStyles.label}>{d.attachments.length} photo(s) attached (open in Desk)</Text>
          ) : null}
          {d.can_manage ? (
            <>
              <Text style={kitStyles.label}>Status</Text>
              <ChipRow value={status} onChange={setStatus} options={INCIDENT_STATUSES.map((s) => ({ value: s, label: s }))} />
              <Text style={kitStyles.label}>Resolution</Text>
              <TextInput style={x.input} multiline value={resolution} onChangeText={setResolution} placeholder="What was done" placeholderTextColor={COLORS.textMuted} />
              <Text style={kitStyles.label}>Corrective actions</Text>
              <TextInput style={x.input} multiline value={actions} onChangeText={setActions} placeholder="To stop it happening again" placeholderTextColor={COLORS.textMuted} />
            </>
          ) : (
            <>
              <Text style={kitStyles.label}>Status</Text>
              <Text style={kitStyles.body}>{d.status}</Text>
              {d.resolution ? (
                <>
                  <Text style={kitStyles.label}>Resolution</Text>
                  <Text style={kitStyles.body}>{d.resolution}</Text>
                </>
              ) : null}
            </>
          )}
        </View>
      ) : null}
    </ActionSheet>
  );
}

// ── Alerts + watchlist ──────────────────────────────────────────────────────

export function AlertsSection({ scope, canWatchlist }: SectionProps & { canWatchlist: boolean }) {
  const [view, setView] = useState<'alerts' | 'watchlist'>('alerts');
  return (
    <View>
      {canWatchlist ? (
        <ChipRow
          value={view}
          onChange={(v) => setView(v as 'alerts' | 'watchlist')}
          options={[
            { value: 'alerts', label: 'Access alerts' },
            { value: 'watchlist', label: 'Watchlist' },
          ]}
        />
      ) : null}
      {view === 'alerts' || !canWatchlist ? <AlertList scope={scope} /> : <Watchlist scope={scope} />}
    </View>
  );
}

function AlertList({ scope }: SectionProps) {
  const [type, setType] = useState('');
  const { limit, more } = useLimit([type, JSON.stringify(scope)]);
  const q = useQuery({
    queryKey: ['ops', 'alerts', scope, type, limit],
    queryFn: () => api.opsAccessAlerts({ ...scope, attempt_type: type || undefined, page_length: limit }),
    refetchInterval: 60_000,
  });
  const d = q.data;
  const types = Object.keys(d?.by_type ?? {}).filter(Boolean);
  return (
    <View>
      <ChipRow
        value={type}
        onChange={setType}
        options={[{ value: '', label: 'All', count: d?.total_all }, ...types.map((t) => ({ value: t, label: t, count: d?.by_type[t] }))]}
      />
      <ListState loading={q.isLoading} error={q.error} empty={(d?.rows ?? []).length === 0} emptyText="No alerts in this period." shown={d?.rows.length ?? 0} total={d?.total ?? 0} onMore={more}>
        {(d?.rows ?? []).map((r) => (
          <RowCard
            key={r.name}
            icon="shield-outline"
            title={r.attempt_type || r.name}
            pill={r.severity ? <Pill label={r.severity} tone={sevTone(r.severity)} /> : null}
            lines={[
              when(r.attempt_time),
              [r.person_name, r.attempted_by_name && `guard ${r.attempted_by_name}`].filter(Boolean).join(' · '),
              r.detail,
              [r.farm, r.zone, r.reference].filter(Boolean).join(' · '),
            ]}
          />
        ))}
      </ListState>
    </View>
  );
}

function Watchlist({ scope }: SectionProps) {
  const [status, setStatus] = useState<'Active' | 'Inactive'>('Active');
  const [open, setOpen] = useState<OpsWatchEntry | null>(null);
  const q = useQuery({
    queryKey: ['ops', 'watchlist', status, scope.search],
    queryFn: () => api.opsWatchlist(status, scope.search),
  });
  const d = q.data;
  return (
    <View>
      <ChipRow
        value={status}
        onChange={(v) => setStatus(v as 'Active' | 'Inactive')}
        options={[
          { value: 'Active', label: 'Active', count: d?.counts.Active },
          { value: 'Inactive', label: 'Closed', count: d?.counts.Inactive },
        ]}
      />
      {status === 'Active' && d?.recent.length ? (
        <>
          <Text style={kitStyles.section}>Latest sightings</Text>
          {d.recent.slice(0, 5).map((a) => (
            <RowCard
              key={a.name}
              icon="eye-outline"
              title={a.person || a.watchlist || a.name}
              pill={<Pill label={a.activity_type || 'Seen'} tone="warn" />}
              lines={[`${when(a.occurred_at)} · ${[a.farm, a.gate].filter(Boolean).join(' / ')}`, a.matched_on && `Matched on ${a.matched_on}`, a.reference_name]}
            />
          ))}
          <Text style={kitStyles.section}>Watched people</Text>
        </>
      ) : null}
      <ListState loading={q.isLoading} error={q.error} empty={(d?.rows ?? []).length === 0} emptyText="Nobody on this list." shown={d?.rows.length ?? 0} total={d?.total ?? 0}>
        {(d?.rows ?? []).map((r) => (
          <RowCard
            key={r.name}
            icon="person-circle-outline"
            title={r.full_name || r.name}
            pill={r.activity_count ? <Pill label={`seen ${r.activity_count}×`} tone="warn" /> : null}
            lines={[
              [r.person_type, r.id_number && `ID ${r.id_number}`, r.vehicle_plate].filter(Boolean).join(' · '),
              r.reason,
              r.last_activity_on ? `Last seen ${when(r.last_activity_on)}` : `Added ${when(r.added_on)}`,
            ]}
            onPress={() => setOpen(r)}
          />
        ))}
      </ListState>
      <WatchSheet entry={open} onClose={() => setOpen(null)} />
    </View>
  );
}

function WatchSheet({ entry, onClose }: { entry: OpsWatchEntry | null; onClose: () => void }) {
  const { run } = useAction();
  const [notes, setNotes] = useState('');
  useEffect(() => setNotes(''), [entry?.name]);
  const q = useQuery({
    queryKey: ['ops', 'watch-activity', entry?.name],
    queryFn: () => api.opsWatchActivity(entry!.name),
    enabled: !!entry,
  });
  const active = entry?.status === 'Active';
  const actions: SheetAction[] = entry
    ? [
        active
          ? {
              label: 'Close this entry',
              tone: 'danger',
              onPress: async () => {
                if (!notes.trim()) {
                  Alert.alert('Closure notes', 'Say why the entry is being closed.');
                  return;
                }
                if (await run(() => api.opsSaveWatchEntry({ name: entry.name, status: 'Inactive', closure_notes: notes.trim() }), 'Watchlist entry closed')) onClose();
              },
            }
          : {
              label: 'Reactivate',
              tone: 'warn',
              onPress: async () => {
                if (await run(() => api.opsSaveWatchEntry({ name: entry.name, status: 'Active' }), 'Watchlist entry reactivated')) onClose();
              },
            },
      ]
    : [];
  return (
    <ActionSheet title={entry ? entry.full_name || entry.name : null} subtitle={entry?.reason} actions={actions} onClose={onClose}>
      <Text style={kitStyles.label}>Sightings ({q.data?.total ?? 0})</Text>
      {(q.data?.rows ?? []).slice(0, 20).map((a) => (
        <Text key={a.name} style={kitStyles.body}>
          {when(a.occurred_at)} · {a.activity_type} · {[a.farm, a.gate].filter(Boolean).join(' / ')}
          {a.reference_name ? ` · ${a.reference_name}` : ''}
        </Text>
      ))}
      {active ? (
        <>
          <Text style={kitStyles.label}>Closure notes</Text>
          <TextInput style={x.input} multiline value={notes} onChangeText={setNotes} placeholder="Needed to close the entry" placeholderTextColor={COLORS.textMuted} />
        </>
      ) : entry?.closure_notes ? (
        <>
          <Text style={kitStyles.label}>Closed because</Text>
          <Text style={kitStyles.body}>{entry.closure_notes}</Text>
        </>
      ) : null}
    </ActionSheet>
  );
}

// ── Badges, stickers ────────────────────────────────────────────────────────

const BADGE_STATUSES = ['Issued', 'Available', 'Held at Other Farm', 'Lost'];
const STICKER_STATUSES = ['Active', 'Suspended', 'Lost', 'Unassigned'];

export function BadgesSection({ scope, showStickers }: SectionProps & { showStickers: boolean }) {
  const [view, setView] = useState<'badges' | 'stickers'>('badges');
  return (
    <View>
      {showStickers ? (
        <ChipRow
          value={view}
          onChange={(v) => setView(v as 'badges' | 'stickers')}
          options={[
            { value: 'badges', label: 'Gate badges' },
            { value: 'stickers', label: 'Vehicle stickers' },
          ]}
        />
      ) : null}
      {view === 'badges' || !showStickers ? <BadgeList scope={scope} /> : <StickerList scope={scope} />}
    </View>
  );
}

function BadgeList({ scope }: SectionProps) {
  const [type, setType] = useState('');
  const [status, setStatus] = useState('Issued');
  const [open, setOpen] = useState<OpsBadge | null>(null);
  const { run } = useAction();
  const { limit, more } = useLimit([type, status, JSON.stringify(scope)]);
  const q = useQuery({
    queryKey: ['ops', 'badges', scope.farm, scope.search, type, status, limit],
    queryFn: () =>
      api.opsBadgeBoard({ farm: scope.farm, search: scope.search, badge_type: type || undefined, status: status || undefined, page_length: limit }),
  });
  const d = q.data;
  const actions: SheetAction[] =
    open && d?.can_manage
      ? [
          open.status !== 'Lost' && {
            label: 'Report lost',
            tone: 'danger' as PillTone,
            onPress: () => {
              const b = open;
              setOpen(null);
              confirm('Report lost', `Mark badge ${b.badge_number} lost?`, () => run(() => api.opsSetBadgeStatus(b.name, 'Lost'), 'Badge marked lost'));
            },
          },
          open.status !== 'Available' && {
            label: 'Back in stock (Available)',
            tone: 'success' as PillTone,
            onPress: () => {
              const b = open;
              setOpen(null);
              confirm('Back in stock', `Badge ${b.badge_number} is back and free to issue? Its holder is cleared.`, () =>
                run(() => api.opsSetBadgeStatus(b.name, 'Available'), 'Badge available'),
              );
            },
          },
        ].filter(Boolean) as SheetAction[]
      : [];
  return (
    <View>
      <ChipRow
        value={type}
        onChange={setType}
        options={[
          { value: '', label: 'All types' },
          { value: 'Visitor', label: 'Visitor' },
          { value: 'Supplier', label: 'Supplier' },
          { value: 'Contractor', label: 'Contractor' },
        ]}
      />
      <ChipRow value={status} onChange={setStatus} options={[...BADGE_STATUSES.map((s) => ({ value: s, label: s, count: d?.counts[s] })), { value: '', label: 'All' }]} />
      <ListState loading={q.isLoading} error={q.error} empty={(d?.rows ?? []).length === 0} emptyText="No badges here." shown={d?.rows.length ?? 0} total={d?.total ?? 0} onMore={more}>
        {(d?.rows ?? []).map((b) => (
          <RowCard
            key={b.name}
            icon="pricetag-outline"
            title={`${b.badge_type || 'Badge'} #${b.badge_number ?? '-'}`}
            pill={<Pill label={b.status || '-'} tone={b.status === 'Lost' ? 'danger' : b.status === 'Issued' ? 'info' : 'muted'} />}
            lines={[
              [b.holder_name, b.supplier].filter(Boolean).join(' · '),
              [b.farm, b.held_at_farm && `held at ${b.held_at_farm}`, b.current_appointment].filter(Boolean).join(' · '),
              b.issued_at && `Issued ${when(b.issued_at)}`,
            ]}
            onPress={d?.can_manage ? () => setOpen(b) : undefined}
          />
        ))}
      </ListState>
      <ActionSheet title={open ? `${open.badge_type} #${open.badge_number}` : null} subtitle={open?.holder_name} actions={actions} onClose={() => setOpen(null)} />
    </View>
  );
}

function StickerList({ scope }: SectionProps) {
  const [status, setStatus] = useState('Active');
  const [open, setOpen] = useState<OpsSticker | null>(null);
  const { run } = useAction();
  const { limit, more } = useLimit([status, scope.search]);
  const q = useQuery({
    queryKey: ['ops', 'stickers', scope.search, status, limit],
    queryFn: () => api.opsStickerBoard({ search: scope.search, status: status || undefined, page_length: limit }),
  });
  const d = q.data;
  const actions: SheetAction[] =
    open && d?.can_manage
      ? STICKER_STATUSES.filter((s) => s !== open.status && s !== 'Unassigned').map((s) => ({
          label: s === 'Active' ? 'Reactivate' : s === 'Suspended' ? 'Suspend' : 'Report lost',
          tone: (s === 'Active' ? 'success' : 'danger') as PillTone,
          onPress: () => {
            const st = open;
            setOpen(null);
            confirm('Sticker', `Set sticker ${st.sticker_number || st.name} to ${s}?`, () =>
              run(() => api.opsSetStickerStatus(st.name, s), `Sticker ${s.toLowerCase()}`),
            );
          },
        }))
      : [];
  return (
    <View>
      <ChipRow value={status} onChange={setStatus} options={[...STICKER_STATUSES.map((s) => ({ value: s, label: s, count: d?.counts[s] })), { value: '', label: 'All' }]} />
      <ListState loading={q.isLoading} error={q.error} empty={(d?.rows ?? []).length === 0} emptyText="No stickers here." shown={d?.rows.length ?? 0} total={d?.total ?? 0} onMore={more}>
        {(d?.rows ?? []).map((r) => (
          <RowCard
            key={r.name}
            icon="car-sport-outline"
            title={r.plate_number || r.sticker_number || r.name}
            pill={<Pill label={r.status || '-'} tone={r.status === 'Active' ? 'success' : r.status === 'Unassigned' ? 'muted' : 'danger'} />}
            lines={[r.employee_name, [r.sticker_number && `Sticker ${r.sticker_number}`, r.vehicle_type, r.color].filter(Boolean).join(' · ')]}
            onPress={d?.can_manage ? () => setOpen(r) : undefined}
          />
        ))}
      </ListState>
      <ActionSheet title={open ? open.plate_number || open.name : null} subtitle={open?.employee_name} actions={actions} onClose={() => setOpen(null)} />
    </View>
  );
}

// ── Personal items ──────────────────────────────────────────────────────────

const ITEM_STATES = ['Inside', 'Not seen leaving', 'Left with owner', 'Left with document', 'Used on site'];

export function ItemsSection({ scope }: SectionProps) {
  const [status, setStatus] = useState('Inside');
  const [open, setOpen] = useState<OpsItem | null>(null);
  const { run } = useAction();
  const { limit, more } = useLimit([status, JSON.stringify(scope)]);
  const q = useQuery({
    queryKey: ['ops', 'items', scope, status, limit],
    queryFn: () => api.opsPersonalItems({ ...scope, exit_status: status || undefined, page_length: limit }),
  });
  const d = q.data;
  const actions: SheetAction[] =
    open && d?.can_edit
      ? ITEM_STATES.filter((s) => s !== open.exit_status).map((s) => ({
          label: s === 'Inside' ? 'Still inside' : s,
          tone: (s === 'Not seen leaving' ? 'danger' : s === 'Inside' ? 'warn' : 'success') as PillTone,
          onPress: () => {
            const it = open;
            setOpen(null);
            run(() => api.opsSetItemExit(it.name, s), `Marked "${s}"`);
          },
        }))
      : [];
  return (
    <View>
      <ChipRow value={status} onChange={setStatus} options={[...ITEM_STATES.map((s) => ({ value: s, label: s, count: d?.counts[s] })), { value: '', label: 'All' }]} />
      <ListState loading={q.isLoading} error={q.error} empty={(d?.rows ?? []).length === 0} emptyText="No items here for this period." shown={d?.rows.length ?? 0} total={d?.total ?? 0} onMore={more}>
        {(d?.rows ?? []).map((r) => (
          <RowCard
            key={r.name}
            icon="briefcase-outline"
            title={`${r.qty && r.qty > 1 ? r.qty + ' × ' : ''}${r.item || r.name}`}
            pill={<Pill label={r.exit_status || 'Inside'} tone={r.exit_status === 'Not seen leaving' ? 'danger' : r.exit_status === 'Inside' ? 'warn' : 'success'} />}
            lines={[
              [r.carried_by, r.party_type, r.item_kind].filter(Boolean).join(' · '),
              r.serial_notes,
              `In ${when(r.entry_time)}${r.exit_time ? ` → ${when(r.exit_time)}` : ''}`,
              [r.farm, r.reference_name].filter(Boolean).join(' · '),
            ]}
            onPress={d?.can_edit ? () => setOpen(r) : undefined}
          />
        ))}
      </ListState>
      <ActionSheet title={open ? open.item || open.name : null} subtitle={open ? `${open.carried_by || ''} · now ${open.exit_status || 'Inside'}` : ''} actions={actions} onClose={() => setOpen(null)} />
    </View>
  );
}

const x = StyleSheet.create({
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
    padding: spacing.sm,
    minHeight: 60,
    textAlignVertical: 'top',
    fontFamily: fontFamily.regular,
    fontSize: fontSize.sm,
    color: COLORS.text,
    marginTop: 4,
  },
});
