import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type {
  VehicleGoodsLine,
  GateVerificationStatus,
  VehicleMovementType,
  VehicleTaskChoice,
  VehicleTaskLeg,
  VehicleTaskSearchHit,
} from '@/lib/services/api';
import { FormSelect } from '@/components/forms/FormSelect';
import { HostSearchField } from '@/components/forms/HostSearchField';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { fmtDateTime } from '@/lib/utils/date';
import { GoodsBackChecker, GoodsEditor, goodsBackPayload, type GoodsBack } from '@/components/gate/VehicleGoods';
import { COLORS, borderRadius, fontFamily, fontSize, spacing } from '@/src/core/theme';

/** The trip details sent with the decision (servers that predate them ignore them). */
export type VehicleTrip = {
  task_doctype?: string;
  task_name?: string;
  driver?: string;
  driver_name?: string;
  mileage?: number;
  /** Leaving: where it is going. */
  destination?: string;
  /** JSON goods out (Exit) / in (Entry), and on Entry what came back. */
  goods?: string;
  goods_back?: string;
};

type Props = {
  result: VehicleTaskSearchHit;
  onDecide: (
    movement: VehicleMovementType,
    status: GateVerificationStatus,
    remarks: string,
    trip: VehicleTrip,
  ) => void;
  busy?: boolean;
  onReset: () => void;
};

/** A leg still waiting on its entry scan — what an Entry here would close. */
function openLeg(legs: VehicleTaskLeg[]): VehicleTaskLeg | undefined {
  return legs.find((l) => l.gate_exit_time && !l.gate_entry_time);
}

const taskKey = (t: { reference_doctype: string; reference_name: string }) =>
  t.reference_doctype + '::' + t.reference_name;
const taskLabel = (t: VehicleTaskChoice) =>
  (t.task_description ? t.task_description + ' · ' : '') +
  t.reference_name +
  (t.other_vehicle ? ` · given to ${t.other_vehicle}` : '');
/** The goods line pre-filled for a task's implement. */
const implementLine = (t?: VehicleTaskChoice): VehicleGoodsLine | null =>
  t?.summary?.implement_name
    ? { item: `Implement ${t.summary.implement_name}`, qty: 1, uom: 'pcs', comes_back: true }
    : null;

function SmallLabel({ children }: { children: string }) {
  return (
    <Text
      style={{
        marginTop: spacing.md,
        marginBottom: 6,
        color: COLORS.textMuted,
        fontSize: fontSize.xs,
        fontFamily: fontFamily.semiBold,
        textTransform: 'uppercase',
        letterSpacing: 0.4,
      }}
    >
      {children}
    </Text>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flexDirection: 'row', marginTop: 6 }}>
      <Text
        style={{
          width: 96,
          color: COLORS.textMuted,
          fontSize: fontSize.xs,
          fontFamily: fontFamily.regular,
        }}
      >
        {label}
      </Text>
      <Text
        style={{ flex: 1, color: COLORS.text, fontSize: fontSize.sm, fontFamily: fontFamily.semiBold }}
      >
        {value}
      </Text>
    </View>
  );
}

/**
 * Shows the matched vehicle task and takes the guard's decision. The
 * movement direction is the guard's call — the server opens a new leg on
 * Exit and closes the open one on Entry — so it is picked explicitly here
 * rather than inferred, and defaults to whichever one the vehicle's own
 * history implies.
 */
export function VehicleTaskResultCard({ result, onDecide, busy, onReset }: Props) {
  const legs = result.recent_legs || [];
  const open = openLeg(legs);
  // Out on a leg already -> the next scan is almost always the return.
  const [movement, setMovement] = useState<VehicleMovementType>(open ? 'Entry' : 'Exit');
  const [remarks, setRemarks] = useState('');
  const feedback = useFeedback();

  // The trip: which task it leaves on, who drives, the odometer. Only newer
  // servers send `tasks` / `open_leg`; without them the card works as before.
  const tracksTrips = Array.isArray(result.tasks);
  const tasks = result.tasks ?? [];
  const [taskPick, setTaskPick] = useState(tasks[0] ? taskKey(tasks[0]) : '');
  const pickedTask = tasks.find((t) => taskKey(t) === taskPick);
  const openTrip = result.open_leg ?? null;
  const startDriver =
    movement === 'Entry' && openTrip
      ? { id: openTrip.driver, name: openTrip.driver_name }
      : { id: pickedTask?.driver ?? result.driver ?? null, name: pickedTask?.driver_name ?? result.driver_name ?? null };
  const [driverMode, setDriverMode] = useState<'staff' | 'other'>(startDriver.id || !startDriver.name ? 'staff' : 'other');
  const [driverId, setDriverId] = useState<string | null>(startDriver.id ?? null);
  const [driverName, setDriverName] = useState<string>(startDriver.name ?? '');
  const [mileage, setMileage] = useState('');
  // Goods: what leaves with it, what came back of that, what it brings in.
  const goodsOut = result.goods_out ?? [];
  const [outLines, setOutLines] = useState<VehicleGoodsLine[]>(() => {
    const l = implementLine(tasks[0]);
    return l ? [l] : [];
  });
  const [inLines, setInLines] = useState<VehicleGoodsLine[]>([]);
  // Where it is going: starts from the task's own blocks / farm until the
  // guard types something else.
  const [destination, setDestination] = useState(tasks[0]?.summary?.destination ?? '');
  const [destinationTyped, setDestinationTyped] = useState(false);
  const [back, setBack] = useState<Record<number, GoodsBack>>({});

  // A different task brings its own implement: swap the pre-filled line.
  useEffect(() => {
    if (!destinationTyped) setDestination(pickedTask?.summary?.destination ?? '');
    const next = implementLine(pickedTask);
    setOutLines((lines) => {
      const kept = lines.filter((l) => !l.item.startsWith('Implement '));
      return next ? [next, ...kept] : kept;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskPick]);

  function pickTask(key: string) {
    setTaskPick(key);
    const t = tasks.find((x) => taskKey(x) === key);
    // A task that names its driver fills the driver in, unless one is set.
    if (t && (t.driver || t.driver_name) && !driverId && !driverName.trim()) {
      setDriverMode(t.driver ? 'staff' : 'other');
      setDriverId(t.driver);
      setDriverName(t.driver_name ?? '');
    }
  }

  function decide(status: GateVerificationStatus) {
    const trip: VehicleTrip = {};
    if (tracksTrips) {
      const km = mileage.trim() ? Number(mileage.trim().replace(/,/g, '')) : undefined;
      if (km !== undefined && (!Number.isFinite(km) || km < 0)) {
        feedback.warning('Mileage must be a number of km');
        return;
      }
      if (status === 'Verified') {
        // Mileage is optional for now: a guard without the odometer reading
        // still lets the vehicle through. A reading given is still checked.
        if (!(driverMode === 'staff' ? driverId : driverName.trim())) {
          feedback.warning("Enter the driver's name");
          return;
        }
        if (movement === 'Exit' && !destination.trim()) {
          feedback.warning('Enter where the vehicle is going');
          return;
        }
        if (km !== undefined && movement === 'Entry' && openTrip?.exit_mileage && km < openTrip.exit_mileage) {
          feedback.warning(`Mileage in is below the ${openTrip.exit_mileage} km it left with`);
          return;
        }
      }
      trip.mileage = km;
      if (driverMode === 'staff' && driverId) trip.driver = driverId;
      else if (driverMode === 'other' && driverName.trim()) trip.driver_name = driverName.trim();
      if (movement === 'Exit' && pickedTask) {
        trip.task_doctype = pickedTask.reference_doctype;
        trip.task_name = pickedTask.reference_name;
      }
      if (movement === 'Exit') {
        if (destination.trim()) trip.destination = destination.trim();
        trip.goods = JSON.stringify(outLines);
      } else {
        trip.goods = JSON.stringify(inLines);
        if (openTrip && goodsOut.length) trip.goods_back = JSON.stringify(goodsBackPayload(goodsOut, back));
      }
    }
    onDecide(movement, status, remarks, trip);
  }

  return (
    <View
      style={{
        backgroundColor: COLORS.surface,
        borderRadius: borderRadius.md,
        borderWidth: 1,
        borderColor: COLORS.border,
        padding: 14,
        marginVertical: spacing.sm,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Ionicons name="car-outline" size={22} color={COLORS.text} />
        <Text
          style={{
            marginLeft: 10,
            flex: 1,
            fontFamily: fontFamily.bold,
            fontSize: fontSize.md,
            color: COLORS.text,
          }}
        >
          {result.vehicle_no || result.reference_name}
        </Text>
      </View>

      {!result.is_authorized ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: '#FFFBEB',
            borderRadius: borderRadius.sm,
            padding: 10,
            marginTop: spacing.sm,
          }}
        >
          <Ionicons name="alert-circle-outline" size={18} color={COLORS.warn} />
          <Text
            style={{
              marginLeft: 8,
              flex: 1,
              color: COLORS.warn,
              fontSize: fontSize.xs,
              fontFamily: fontFamily.semiBold,
            }}
          >
            Task status is {result.source_status || 'not set'} — not an authorised status
          </Text>
        </View>
      ) : null}

      <View style={{ marginTop: spacing.sm }}>
        {(() => {
          const shown = movement === 'Exit' && pickedTask ? pickedTask : result;
          return (
            <>
              <Row label="Task" value={shown.reference_name} />
              {shown.task_description ? <Row label="Doing" value={shown.task_description} /> : null}
              {shown.source_status ? <Row label="Status" value={shown.source_status} /> : null}
            </>
          );
        })()}
      </View>

      {open ? (
        <View
          style={{
            backgroundColor: COLORS.surfaceAlt,
            borderRadius: borderRadius.sm,
            padding: 10,
            marginTop: spacing.md,
          }}
        >
          <Text style={{ color: COLORS.textSecondary, fontSize: fontSize.xs, fontFamily: fontFamily.regular }}>
            Currently out — left {open.from_farm || 'a farm'}
            {open.gate_exit_time ? ` at ${fmtDateTime(open.gate_exit_time)}` : ''}. An entry closes
            that trip.
          </Text>
        </View>
      ) : null}

      <Text
        style={{
          marginTop: spacing.md,
          marginBottom: 6,
          color: COLORS.textMuted,
          fontSize: fontSize.xs,
          fontFamily: fontFamily.semiBold,
          textTransform: 'uppercase',
          letterSpacing: 0.4,
        }}
      >
        Direction
      </Text>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        {(['Exit', 'Entry'] as VehicleMovementType[]).map((m) => {
          const active = movement === m;
          return (
            <TouchableOpacity
              key={m}
              onPress={() => setMovement(m)}
              disabled={busy}
              activeOpacity={0.8}
              accessibilityRole="button"
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 1,
                borderColor: active ? COLORS.primary : COLORS.border,
                backgroundColor: active ? COLORS.primary : 'transparent',
                borderRadius: borderRadius.md,
                paddingVertical: spacing.md,
                minHeight: 46,
              }}
            >
              <Ionicons
                name={m === 'Exit' ? 'exit-outline' : 'enter-outline'}
                size={18}
                color={active ? COLORS.textOnPrimary : COLORS.text}
              />
              <Text
                style={{
                  marginLeft: 8,
                  color: active ? COLORS.textOnPrimary : COLORS.text,
                  fontFamily: fontFamily.semiBold,
                  fontSize: fontSize.sm,
                }}
              >
                {m === 'Exit' ? 'Leaving' : 'Returning'}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {tracksTrips ? (
        <View>
          {movement === 'Exit' ? (
            tasks.length ? (
              <View style={{ marginTop: spacing.md }}>
                <FormSelect
                  label="Task"
                  title="Task it is leaving on"
                  value={pickedTask ? taskLabel(pickedTask) : ''}
                  options={tasks.map(taskLabel)}
                  onChange={(label) => {
                    const t = tasks.find((x) => taskLabel(x) === label);
                    if (t) pickTask(taskKey(t));
                  }}
                  iconFor={() => 'clipboard-outline'}
                />
                {pickedTask?.summary?.lines?.length ? (
                  <View
                    style={{
                      backgroundColor: COLORS.surfaceAlt,
                      borderRadius: borderRadius.sm,
                      padding: 10,
                      marginTop: spacing.sm,
                    }}
                  >
                    <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text }}>
                      {pickedTask.other_vehicle
                        ? `Going to do ${pickedTask.other_vehicle}'s task:`
                        : 'According to the task list it is going to:'}
                    </Text>
                    {pickedTask.summary.lines.map(([label, value]) => (
                      <Row key={label} label={label} value={value} />
                    ))}
                  </View>
                ) : null}
                <Text style={hintStyle}>Not the job it is going to do? Pick the right task above.</Text>
              </View>
            ) : (
              <Row label="Task" value="No open task for this vehicle" />
            )
          ) : openTrip ? (
            <>
              <Row label="Left on" value={openTrip.task_description || openTrip.reference_name} />
              {openTrip.destination ? <Row label="Went to" value={openTrip.destination} /> : null}
            </>
          ) : null}

          {movement === 'Exit' ? (
            <>
              <SmallLabel>Destination *</SmallLabel>
              <TextInput
                value={destination}
                onChangeText={(v) => {
                  setDestinationTyped(true);
                  setDestination(v);
                }}
                placeholder="Where is it going? e.g. Saboti block SB6, Eldoret town"
                placeholderTextColor={COLORS.textMuted}
                editable={!busy}
                autoCapitalize="sentences"
                maxLength={140}
                style={inputStyle}
              />
              <SmallLabel>Goods going out</SmallLabel>
              <GoodsEditor lines={outLines} onChange={setOutLines} askComesBack disabled={busy} />
            </>
          ) : (
            <>
              {openTrip && goodsOut.length ? (
                <>
                  <SmallLabel>Goods that went out - what came back?</SmallLabel>
                  <GoodsBackChecker out={goodsOut} back={back} onChange={setBack} disabled={busy} />
                </>
              ) : null}
              <SmallLabel>Goods coming in</SmallLabel>
              <GoodsEditor lines={inLines} onChange={setInLines} disabled={busy} />
            </>
          )}

          <SmallLabel>Driver</SmallLabel>
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: spacing.sm }}>
            {(
              [
                ['staff', 'Staff member'],
                ['other', 'Not on staff'],
              ] as ['staff' | 'other', string][]
            ).map(([m, label]) => (
              <TouchableOpacity
                key={m}
                onPress={() => setDriverMode(m)}
                disabled={busy}
                style={{
                  flex: 1,
                  borderWidth: 1,
                  borderColor: driverMode === m ? COLORS.primary : COLORS.border,
                  backgroundColor: driverMode === m ? COLORS.primary : 'transparent',
                  borderRadius: borderRadius.md,
                  paddingVertical: 8,
                  alignItems: 'center',
                }}
              >
                <Text
                  style={{
                    fontSize: fontSize.xs,
                    fontFamily: fontFamily.semiBold,
                    color: driverMode === m ? COLORS.textOnPrimary : COLORS.text,
                  }}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {driverMode === 'staff' ? (
            <HostSearchField
              label="Driver *"
              selectedHostId={driverId}
              selectedHostName={driverId ? driverName : null}
              onSelect={(id, name) => {
                setDriverId(id);
                setDriverName(name);
              }}
              onClear={() => {
                setDriverId(null);
                setDriverName('');
              }}
            />
          ) : (
            <TextInput
              value={driverName}
              onChangeText={(v) => {
                setDriverId(null);
                setDriverName(v);
              }}
              placeholder="Driver's full name"
              placeholderTextColor={COLORS.textMuted}
              editable={!busy}
              autoCapitalize="words"
              style={inputStyle}
            />
          )}

          <SmallLabel>{movement === 'Exit' ? 'Mileage out (km) - optional' : 'Mileage in (km) - optional'}</SmallLabel>
          <TextInput
            value={mileage}
            onChangeText={setMileage}
            placeholder="Odometer reading"
            placeholderTextColor={COLORS.textMuted}
            editable={!busy}
            keyboardType="decimal-pad"
            style={inputStyle}
          />
          {movement === 'Entry' && openTrip?.exit_mileage ? (
            <Text style={hintStyle}>
              Left with {openTrip.exit_mileage} km
              {mileage.trim() && Number(mileage) >= openTrip.exit_mileage
                ? ` · ${(Number(mileage) - openTrip.exit_mileage).toFixed(1)} km driven`
                : ''}
            </Text>
          ) : result.last_mileage ? (
            <Text style={hintStyle}>Last reading at a gate: {result.last_mileage} km</Text>
          ) : null}
        </View>
      ) : null}

      <TextInput
        value={remarks}
        onChangeText={setRemarks}
        placeholder="Remarks (optional)"
        placeholderTextColor={COLORS.textMuted}
        editable={!busy}
        multiline
        style={{
          borderWidth: 1,
          borderColor: COLORS.border,
          borderRadius: borderRadius.md,
          paddingHorizontal: spacing.md,
          paddingVertical: 10,
          marginTop: spacing.md,
          minHeight: 44,
          fontSize: fontSize.sm,
          color: COLORS.text,
          backgroundColor: COLORS.surface,
        }}
      />

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
        <TouchableOpacity
          onPress={() => decide('Rejected')}
          disabled={busy}
          activeOpacity={0.8}
          accessibilityRole="button"
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 1,
            borderColor: COLORS.danger,
            borderRadius: borderRadius.md,
            paddingVertical: spacing.md,
            minHeight: 46,
          }}
        >
          <Text style={{ color: COLORS.danger, fontFamily: fontFamily.semiBold }}>Reject</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => decide('Verified')}
          disabled={busy}
          activeOpacity={0.8}
          accessibilityRole="button"
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: COLORS.success,
            opacity: busy ? 0.6 : 1,
            borderRadius: borderRadius.md,
            paddingVertical: spacing.md,
            minHeight: 46,
          }}
        >
          {busy ? (
            <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
          ) : (
            <Text style={{ color: COLORS.textOnPrimary, fontFamily: fontFamily.semiBold }}>
              Verify {movement.toLowerCase()}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        onPress={onReset}
        disabled={busy}
        activeOpacity={0.8}
        accessibilityRole="button"
        style={{
          marginTop: spacing.sm,
          alignItems: 'center',
          justifyContent: 'center',
          paddingVertical: spacing.sm,
          minHeight: 36,
        }}
      >
        <Text style={{ color: COLORS.textMuted, fontFamily: fontFamily.regular, fontSize: fontSize.sm }}>
          Cancel
        </Text>
      </TouchableOpacity>

      {legs.length ? (
        <View style={{ marginTop: spacing.md, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: spacing.sm }}>
          <Text
            style={{
              color: COLORS.textMuted,
              fontSize: fontSize.xs,
              fontFamily: fontFamily.semiBold,
              textTransform: 'uppercase',
              letterSpacing: 0.4,
              marginBottom: 4,
            }}
          >
            Recent trips
          </Text>
          {legs.slice(0, 5).map((l) => (
            <Text
              key={l.name}
              style={{
                color: COLORS.textSecondary,
                fontSize: fontSize.xs,
                fontFamily: fontFamily.regular,
                marginTop: 4,
              }}
            >
              {l.from_farm || '—'}
              {l.gate_exit_time ? ` ${fmtDateTime(l.gate_exit_time)}` : ''} →{' '}
              {l.gate_entry_time ? `${l.to_farm || '—'} ${fmtDateTime(l.gate_entry_time)}` : 'still out'}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const inputStyle = {
  borderWidth: 1,
  borderColor: COLORS.border,
  borderRadius: borderRadius.md,
  paddingHorizontal: spacing.md,
  paddingVertical: 10,
  minHeight: 44,
  fontSize: fontSize.sm,
  color: COLORS.text,
  backgroundColor: COLORS.surface,
} as const;

const hintStyle = {
  marginTop: 4,
  color: COLORS.textMuted,
  fontSize: fontSize.xs,
  fontFamily: fontFamily.regular,
} as const;
