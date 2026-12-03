import { fetchEmployee } from '@/lib/api/employees';
import { useGateFarm } from '@/lib/hooks/useGateFarm';
import { searchStaffEmployees } from '@/lib/api/staff';
import { fetchTodayAttendance } from '@/lib/api/attendance';
import type { StaffSearchMatch } from '@/lib/services/api';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { useStaffAttendance } from '@/lib/hooks/useStaffAttendance';
import { useStaffCheckOut } from '@/lib/hooks/useStaffCheckOut';
import { useStaffTempExit } from '@/lib/hooks/useStaffTempExit';
import { useStaffStickerScan } from '@/lib/hooks/useStaffStickerScan';
import { useFeatureFlag } from '@/lib/hooks/useSessionInfo';
import { GatePicker } from '@/components/gate/GatePicker';
import { FormSelect } from '@/components/forms/FormSelect';
import { PassengersItemsSection, toItemPayload, type ItemDraft } from '@/components/gate/PassengersItemsSection';
import { useItemsExitCheck } from '@/components/gate/CheckOutItemsSheet';
import { EntryItemsSheet } from '@/components/gate/EntryItemsSheet';
import type { VisitCarriedItem } from '@/lib/services/api';
import { api } from '@/lib/services/api';
import { useGateStore } from '@/lib/stores/gateStore';
import { extractBadgeNumber, extractEmployeeId } from '@/lib/utils/qr';
import { fmtTime, getDuration } from '@/lib/utils/date';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { COLORS, spacing, borderRadius, fontFamily, fontSize } from '@/src/core/theme';

type StickerVehicleInfo = {
  vehicleType: string;
  plateNumber: string;
  color: string;
  sticker?: string;
  ownerId: string;
  ownerName: string;
};
// Who is driving the scanned vehicle: its owner, another staff member
// (scanned/searched next), or someone not on staff.
type DriverMode = 'owner' | 'staff' | 'other';

// A badge QR names its Employee (.../app/employee/<id>, .../app/print/Employee/<id>).
const EMPLOYEE_URL = /\/employee\//i;
// search_staff_vehicle_sticker's answer for a code that is not a sticker at
// all - as opposed to a real sticker that is suspended/lost/unassigned.
const NOT_A_STICKER = /^No Staff Vehicle Sticker found/i;

export function StaffCheckInPanel() {
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [matches, setMatches] = useState<StaffSearchMatch[]>([]);
  const [stickerVehicleInfo, setStickerVehicleInfo] = useState<StickerVehicleInfo | null>(null);
  const [resolvingScan, setResolvingScan] = useState(false);
  const [entryGate, setEntryGate] = useState<string | null>(null);
  const [exitGate, setExitGate] = useState<string | null>(null);
  // What the staff member brings in, entered before CHECK IN.
  const [itemDrafts, setItemDrafts] = useState<ItemDraft[]>([]);
  const [driverMode, setDriverMode] = useState<DriverMode>('owner');
  const [otherDriver, setOtherDriver] = useState({ name: '', id: '', phone: '' });
  const [recordingDriver, setRecordingDriver] = useState(false);
  // The department this sign-in goes under, when the guard picks it: casuals
  // (where they work today) and permanent staff HR has no department for.
  const [gateDepartment, setGateDepartment] = useState('');
  // A colleague is driving the scanned vehicle: the next badge scan or
  // search picks the driver, and the vehicle stays attached.
  const awaitingDriver = stickerVehicleInfo != null && driverMode === 'staff';

  const feedback = useFeedback();
  const pendingEmployee = useGateStore((s) => s.pendingScannedEmployee);
  const setPendingEmployee = useGateStore((s) => s.setPendingScannedEmployee);
  const stickerScan = useStaffStickerScan();
  const stickersEnabled = useFeatureFlag('feature_vehicle_stickers');
  const tempExitEnabled = useFeatureFlag('feature_gate_temp_exit');
  const itemsEnabled = useFeatureFlag('feature_carried_items');
  const ownFarm = useGateFarm().farm;

  // One scanner for both: a staff badge (Employee QR) or a staff vehicle
  // sticker. An Employee URL is unambiguous; anything else is tried as a
  // sticker first, and only treated as a bare employee ID when the server
  // says it is not a sticker at all.
  useEffect(() => {
    if (!pendingEmployee) return;
    const raw = pendingEmployee;
    setPendingEmployee(null);
    setMatches([]);

    // A gate badge is not a staff ID - say what was scanned rather than
    // looking it up as an employee. A supplier-badge link still goes to the
    // sticker lookup first: some stickers were printed with the QR of the
    // supplier badge of the same name, and the server accepts that link for
    // those stickers only (search_staff_vehicle_sticker).
    const badge = /\/(supplier-badge|visitor-received)\b/i.test(raw) ? extractBadgeNumber(raw) : '';
    const supplierBadgeLink = /\/supplier-badge\b/i.test(raw);
    const notStaffId = () => {
      const kind = supplierBadgeLink ? 'a supplier badge' : 'a visitor badge';
      feedback.error(`${badge} is ${kind}, not a staff ID. Scan the employee's staff ID or sticker.`);
    };
    if (badge && (!supplierBadgeLink || awaitingDriver || !stickersEnabled)) {
      notStaffId();
      return;
    }

    function applyEmployeeId() {
      const id = extractEmployeeId(raw);
      if (id) setEmployeeId(id);
      else feedback.error('Could not read an employee ID or sticker from that code');
    }

    // Picking the colleague who drives the scanned vehicle: this scan is
    // their badge, not another sticker.
    if (awaitingDriver) {
      applyEmployeeId();
      return;
    }
    setStickerVehicleInfo(null);

    if (EMPLOYEE_URL.test(raw) || !stickersEnabled) {
      applyEmployeeId();
      return;
    }
    setResolvingScan(true);
    stickerScan.mutate(raw.trim(), {
      onSuccess: (result) => {
        if (result.found) {
          setStickerVehicleInfo({
            vehicleType: result.vehicle_type,
            plateNumber: result.plate_number,
            color: result.color,
            sticker: result.sticker,
            ownerId: result.employee_id,
            ownerName: result.full_name,
          });
          setDriverMode('owner');
          setEmployeeId(result.employee_id);
        } else if (badge) {
          // Not one of the misprinted stickers (or a server without the fix).
          notStaffId();
        } else if (NOT_A_STICKER.test(result.error)) {
          applyEmployeeId();
        } else {
          feedback.error(result.error);
        }
      },
      onError: () => (badge ? notStaffId() : applyEmployeeId()),
      onSettled: () => setResolvingScan(false),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingEmployee]);

  const employeeQuery = useQuery({
    queryKey: ['employee', employeeId],
    queryFn: () => fetchEmployee(employeeId!),
    enabled: Boolean(employeeId),
    retry: false,
  });
  const picksDepartment = Boolean(employeeQuery.data?.pick_department);
  const departmentsQuery = useQuery({
    queryKey: ['gate-departments'],
    queryFn: () => api.listDepartments(),
    enabled: picksDepartment,
    staleTime: 10 * 60 * 1000,
  });
  const departments = departmentsQuery.data ?? [];
  // Each newly picked employee starts from the server's suggestion (a
  // casual's last department at the gate, else HR's).
  useEffect(() => {
    setGateDepartment(employeeQuery.data?.suggested_department ?? '');
  }, [employeeQuery.data?.name, employeeQuery.data?.suggested_department]);

  const attendance = useStaffAttendance();
  const checkOut = useStaffCheckOut(employeeId ?? undefined);
  const tempExit = useStaffTempExit(employeeId ?? undefined);

  const todayAttendanceQuery = useQuery({
    queryKey: ['staff-attendance-today', employeeId],
    queryFn: () => fetchTodayAttendance(employeeId!),
    enabled: Boolean(employeeId),
    retry: false,
  });

  const openAttendance = todayAttendanceQuery.data;
  const isCheckedIn = Boolean(openAttendance?.in_time && !openAttendance?.out_time);
  const steppedOut = Boolean(openAttendance?.custom_temp_exit_time);
  // Gate Movement mode has no step-out: every exit is a check-out and every
  // entry a new movement.
  // (get_today_attendance reports a movement with status 'Movement'.)
  const canStepOut = String(openAttendance?.status ?? '') !== 'Movement';

  const itemsQuery = useQuery({
    queryKey: ['staff-items', openAttendance?.name],
    queryFn: () => api.getStaffItems(openAttendance!.name),
    enabled: itemsEnabled && isCheckedIn && Boolean(openAttendance?.name),
    retry: false,
  });
  const itemsInside = (itemsQuery.data?.items ?? []).filter((i) => !i.exit_status || i.exit_status === 'Inside');

  // At check-out, items still inside get the same tick-off as a visitor's.
  const exitCheck = useItemsExitCheck({
    load: async (name) => (await api.getStaffItems(name)).items,
    markOut: (name, ticked, extras) => api.checkOutStaffItems(name, ticked, extras),
    finish: async (name) => {
      await checkOut.mutateAsync({ name, exitGate: exitGate ?? undefined, sticker: stickerVehicleInfo?.sticker });
      reset();
    },
  });

  // Stepping out for a while: tick what goes out with them (the rest stays
  // inside); anything unregistered needs its delivery note or a photo.
  const stepOutCheck = useItemsExitCheck({
    load: async (name) => (await api.getStaffItems(name)).items,
    markOut: async (name, ticked, extras) => {
      await api.stepOutStaffItems(name, ticked, extras);
      return { not_seen_leaving: [] }; // nothing is missing - the rest stays inside
    },
    finish: (name) => tempExit.mutateAsync({ name, direction: 'out' }),
    stepOut: true,
  });
  // Coming back: tick what returned with them, add anything new.
  const [returning, setReturning] = useState<{ key: string; holder: string; items: VisitCarriedItem[] } | null>(null);

  function reset() {
    setEmployeeId(null);
    setManualInput('');
    setMatches([]);
    setStickerVehicleInfo(null);
    setEntryGate(null);
    setExitGate(null);
    setItemDrafts([]);
    setDriverMode('owner');
    setOtherDriver({ name: '', id: '', phone: '' });
    setGateDepartment('');
  }

  function selectMatch(match: StaffSearchMatch) {
    setMatches([]);
    if (!awaitingDriver) setStickerVehicleInfo(null);
    setEmployeeId(match.employee_id);
  }

  function chooseDriver(mode: DriverMode) {
    if (!stickerVehicleInfo) return;
    setDriverMode(mode);
    // The owner's card stays for 'owner'; otherwise the driver is picked next.
    setEmployeeId(mode === 'owner' ? stickerVehicleInfo.ownerId : null);
  }

  async function recordOtherDriver() {
    if (!stickerVehicleInfo?.sticker) return;
    if (!otherDriver.name.trim()) {
      feedback.warning("Enter the driver's name");
      return;
    }
    setRecordingDriver(true);
    try {
      const r = await api.recordStickerDriver({
        sticker: stickerVehicleInfo.sticker,
        driver_name: otherDriver.name.trim(),
        id_number: otherDriver.id.trim() || undefined,
        phone: otherDriver.phone.trim() || undefined,
        gate: entryGate ?? undefined,
      });
      feedback.success(`${r.direction} recorded — ${r.driver_name} on ${r.owner_name}'s ${stickerVehicleInfo.vehicleType.toLowerCase()}`);
      reset();
    } catch (e) {
      feedback.error(e instanceof Error ? e.message : 'Could not record the driver');
    } finally {
      setRecordingDriver(false);
    }
  }

  async function onManualSubmit() {
    const v = manualInput.trim();
    if (!v) {
      feedback.warning('Enter an employee ID or name');
      return;
    }
    setSearching(true);
    setMatches([]);
    if (!awaitingDriver) setStickerVehicleInfo(null);
    try {
      const results = await searchStaffEmployees(v);
      if (results.length === 0) {
        feedback.error(`No active employee found matching "${v}"`);
      } else if (results.length === 1) {
        setEmployeeId(results[0].employee_id);
      } else {
        setMatches(results);
      }
    } catch (e) {
      feedback.error(e instanceof Error ? e.message : 'Staff search failed');
    } finally {
      setSearching(false);
    }
  }

  async function onCheckIn() {
    if (!employeeQuery.data) return;
    if (picksDepartment && !gateDepartment && departments.length) {
      feedback.warning(
        employeeQuery.data.staff_category === 'Casual'
          ? 'Pick the department they are working in today'
          : 'Pick their department - HR has none on record',
      );
      return;
    }
    try {
      // Stay on this employee after check-in (don't reset) — the
      // today-attendance query below gets invalidated by the mutation and
      // refetches, flipping straight to the STEP OUT / CHECK OUT view
      // instead of bouncing back to search with no way to see it.
      const created = await attendance.mutateAsync({
        employee: employeeQuery.data,
        vehiclePlate: stickerVehicleInfo?.plateNumber,
        entryGate: entryGate ?? undefined,
        sticker: stickerVehicleInfo?.sticker,
        department: picksDepartment ? gateDepartment || undefined : undefined,
      });
      const items = toItemPayload(itemDrafts);
      if (itemsEnabled && items.length) {
        try {
          await api.saveStaffItems(created.name, items);
          setItemDrafts([]);
        } catch (e) {
          feedback.warning('Checked in, but the items were not saved — ' + (e instanceof Error ? e.message : String(e)));
        }
      }
    } catch {
      // feedback handled in the hook
    }
  }

  function onCheckOut() {
    if (!openAttendance || !employeeQuery.data) return;
    exitCheck.begin(openAttendance.name, employeeQuery.data.employee_name, plainCheckOut);
  }

  async function plainCheckOut() {
    if (!openAttendance) return;
    try {
      await checkOut.mutateAsync({ name: openAttendance.name, exitGate: exitGate ?? undefined, sticker: stickerVehicleInfo?.sticker });
      reset();
    } catch {
      // feedback handled in the hook
    }
  }

  async function plainTempExit() {
    if (!openAttendance) return;
    try {
      await tempExit.mutateAsync({ name: openAttendance.name, direction: steppedOut ? 'in' : 'out' });
    } catch {
      // feedback handled in the hook
    }
  }

  async function onTempExit() {
    if (!openAttendance || !employeeQuery.data) return;
    const who = employeeQuery.data.employee_name;
    if (!steppedOut) {
      stepOutCheck.begin(openAttendance.name, who, plainTempExit);
      return;
    }
    if (!itemsEnabled) {
      plainTempExit();
      return;
    }
    try {
      const items = (await api.getStaffItems(openAttendance.name)).items.filter((i) => i.exit_status === 'Left with owner');
      setReturning({ key: openAttendance.name, holder: who, items });
    } catch {
      plainTempExit();
    }
  }

  const vehicleOf = stickerVehicleInfo
    ? `${stickerVehicleInfo.ownerName}'s ${stickerVehicleInfo.vehicleType.toLowerCase()} ${stickerVehicleInfo.plateNumber}`
    : '';

  // Someone not on staff is driving the scanned vehicle: record them.
  if (stickerVehicleInfo && driverMode === 'other') {
    const field = (key: 'name' | 'id' | 'phone', placeholder: string, keyboard?: 'phone-pad' | 'number-pad') => (
      <TextInput
        value={otherDriver[key]}
        onChangeText={(v) => setOtherDriver((d) => ({ ...d, [key]: v }))}
        placeholder={placeholder}
        placeholderTextColor={COLORS.textMuted}
        keyboardType={keyboard}
        editable={!recordingDriver}
        style={{
          borderWidth: 1,
          borderColor: COLORS.border,
          borderRadius: borderRadius.md,
          paddingHorizontal: spacing.md,
          paddingVertical: 10,
          fontSize: fontSize.md,
          color: COLORS.text,
          backgroundColor: COLORS.surface,
          marginTop: spacing.sm,
        }}
      />
    );
    return (
      <View style={{ marginTop: spacing.md }}>
        <View style={{ backgroundColor: '#FFFBEB', borderRadius: borderRadius.md, padding: 14 }}>
          <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text }}>Driver not on staff</Text>
          <Text style={{ color: COLORS.textSecondary, fontSize: fontSize.sm, fontFamily: fontFamily.regular, marginTop: 2 }}>
            Driving {vehicleOf}. Their own entry or exit is recorded — not the owner&apos;s.
          </Text>
        </View>
        {field('name', "Driver's full name")}
        {field('id', 'ID number', 'number-pad')}
        {field('phone', 'Phone', 'phone-pad')}
        <GatePicker farm={ownFarm} value={entryGate} onChange={setEntryGate} label="Gate" />
        <TouchableOpacity
          onPress={recordOtherDriver}
          disabled={recordingDriver}
          activeOpacity={0.8}
          style={{
            backgroundColor: COLORS.primary,
            opacity: recordingDriver ? 0.6 : 1,
            borderRadius: borderRadius.md,
            paddingVertical: spacing.lg,
            minHeight: 52,
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: 14,
          }}
        >
          {recordingDriver ? (
            <ActivityIndicator color={COLORS.textOnPrimary} />
          ) : (
            <Text style={{ color: COLORS.textOnPrimary, fontFamily: fontFamily.semiBold, letterSpacing: 0.5 }}>RECORD DRIVER IN / OUT</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity onPress={() => chooseDriver('owner')} style={{ alignItems: 'center', paddingVertical: 10 }}>
          <Text style={{ color: COLORS.textMuted, fontSize: fontSize.sm, fontFamily: fontFamily.regular }}>Back — the owner is driving</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Picking the colleague who drives the scanned vehicle.
  const driverBanner = awaitingDriver ? (
    <View style={{ backgroundColor: '#FFFBEB', borderRadius: borderRadius.md, padding: 12, marginBottom: spacing.sm }}>
      <Text style={{ color: COLORS.text, fontFamily: fontFamily.semiBold, fontSize: fontSize.sm }}>
        Driving {vehicleOf}
      </Text>
      <Text style={{ color: COLORS.textSecondary, fontFamily: fontFamily.regular, fontSize: fontSize.xs, marginTop: 2 }}>
        Scan or search the staff member who is driving.
      </Text>
      <TouchableOpacity onPress={() => chooseDriver('owner')} style={{ marginTop: 6 }}>
        <Text style={{ color: COLORS.primary, fontFamily: fontFamily.semiBold, fontSize: fontSize.xs }}>Back — the owner is driving</Text>
      </TouchableOpacity>
    </View>
  ) : null;

  if (!employeeId) {
    if (matches.length > 0) {
      return (
        <View style={{ marginTop: spacing.sm }}>
          {driverBanner}
          <Text
            style={{
              fontFamily: fontFamily.semiBold,
              fontSize: fontSize.sm,
              color: COLORS.textSecondary,
              marginBottom: spacing.xs,
            }}
          >
            {matches.length} matches for &quot;{manualInput.trim()}&quot; — select one
          </Text>
          {matches.map((m) => (
            <TouchableOpacity
              key={m.employee_id}
              onPress={() => selectMatch(m)}
              activeOpacity={0.7}
              accessibilityRole="button"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: COLORS.surfaceAlt,
                borderRadius: borderRadius.md,
                paddingHorizontal: spacing.md,
                paddingVertical: 10,
                marginBottom: 6,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text }}>
                  {m.full_name}
                </Text>
                <Text style={{ fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted }}>
                  {m.employee_id}
                  {m.designation ? ' · ' + m.designation : ''}
                  {m.custom_farm ? ' · ' + m.custom_farm : ''}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            onPress={() => setMatches([])}
            activeOpacity={0.7}
            style={{ alignItems: 'center', paddingVertical: 10, marginTop: 4 }}
          >
            <Text style={{ color: COLORS.textMuted, fontSize: fontSize.sm, fontFamily: fontFamily.regular }}>
              Back to search
            </Text>
          </TouchableOpacity>
        </View>
      );
    }
    // No list of checked-in staff here on purpose: the gate screen should
    // not show who is on site. A guard checks someone out by scanning their
    // badge or sticker (or searching), which loads today's attendance.
    return (
      <View style={{ marginTop: spacing.sm }}>
        {driverBanner}
        <TouchableOpacity
          onPress={() => router.push('/scan?intent=employee')}
          disabled={resolvingScan}
          activeOpacity={0.8}
          accessibilityRole="button"
          style={{
            backgroundColor: COLORS.primary,
            paddingVertical: 18,
            borderRadius: borderRadius.lg,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 60,
          }}
        >
          {resolvingScan ? (
            <ActivityIndicator color={COLORS.textOnPrimary} />
          ) : (
            <Ionicons name="qr-code-outline" size={24} color={COLORS.textOnPrimary} />
          )}
          <Text
            style={{
              color: COLORS.textOnPrimary,
              fontFamily: fontFamily.bold,
              marginLeft: spacing.sm,
              fontSize: fontSize.md,
              letterSpacing: 0.5,
            }}
          >
            {stickersEnabled ? 'SCAN BADGE OR STICKER' : 'SCAN EMPLOYEE BADGE'}
          </Text>
        </TouchableOpacity>


        <Text style={{ textAlign: 'center', color: COLORS.textMuted, marginVertical: 10, fontSize: fontSize.xs, fontFamily: fontFamily.regular }}>
          Or enter employee ID manually
        </Text>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            borderWidth: 1,
            borderColor: COLORS.border,
            borderRadius: borderRadius.md,
            paddingHorizontal: spacing.md,
            backgroundColor: COLORS.surface,
          }}
        >
          <TextInput
            value={manualInput}
            onChangeText={setManualInput}
            placeholder="Employee ID or name"
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            editable={!searching}
            onSubmitEditing={onManualSubmit}
            style={{ flex: 1, paddingVertical: 10, fontSize: fontSize.md, color: COLORS.text }}
          />
          <TouchableOpacity onPress={onManualSubmit} disabled={searching} hitSlop={8} activeOpacity={0.6}>
            {searching ? (
              <ActivityIndicator size="small" color={COLORS.primary} />
            ) : (
              <Ionicons name="search" size={22} color={COLORS.primary} />
            )}
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  if (employeeQuery.isLoading) {
    return (
      <View style={{ padding: spacing.xl, alignItems: 'center' }}>
        <ActivityIndicator color={COLORS.primary} />
        <Text style={{ color: COLORS.textMuted, marginTop: spacing.sm, fontSize: fontSize.xs, fontFamily: fontFamily.regular }}>
          Loading employee {employeeId}…
        </Text>
      </View>
    );
  }

  if (employeeQuery.isError || !employeeQuery.data) {
    return (
      <View style={{ marginTop: spacing.md }}>
        <View
          style={{
            backgroundColor: COLORS.surfaceAlt,
            borderRadius: borderRadius.md,
            padding: 14,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name="alert-circle-outline" size={22} color={COLORS.text} />
            <Text style={{ color: COLORS.text, fontFamily: fontFamily.semiBold, marginLeft: spacing.sm, flex: 1 }}>
              Employee {employeeId} not found
            </Text>
          </View>
          {employeeQuery.error instanceof Error ? (
            <Text style={{ color: COLORS.textMuted, fontSize: fontSize.xs, fontFamily: fontFamily.regular, marginTop: 6 }}>
              {employeeQuery.error.message}
            </Text>
          ) : null}
        </View>
        <TouchableOpacity
          onPress={reset}
          activeOpacity={0.8}
          style={{
            borderWidth: 1,
            borderColor: COLORS.primary,
            borderRadius: borderRadius.md,
            paddingVertical: spacing.md,
            minHeight: 48,
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: 10,
          }}
        >
          <Text style={{ color: COLORS.primary, fontFamily: fontFamily.semiBold }}>Try another</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const emp = employeeQuery.data;

  return (
    <View style={{ marginTop: spacing.md }}>
      <View
        style={{
          backgroundColor: COLORS.surfaceAlt,
          borderRadius: borderRadius.md,
          padding: 14,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <Ionicons name="card-outline" size={22} color={COLORS.text} />
          <View style={{ flex: 1, marginLeft: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <Text style={{ fontSize: fontSize.md, fontFamily: fontFamily.semiBold, color: COLORS.text }}>
                {emp.employee_name}
              </Text>
              {emp.staff_category ? (
                <View
                  style={{
                    borderRadius: borderRadius.full,
                    paddingHorizontal: 8,
                    paddingVertical: 2,
                    backgroundColor: emp.staff_category === 'Casual' ? COLORS.warn : COLORS.primary,
                  }}
                >
                  <Text style={{ fontSize: fontSize.xs, fontFamily: fontFamily.semiBold, color: COLORS.textOnPrimary }}>
                    {emp.staff_category}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text style={{ color: COLORS.textSecondary, fontSize: fontSize.sm, fontFamily: fontFamily.regular }}>
              ID: {emp.name}
            </Text>
            {emp.designation ? (
              <Text style={{ color: COLORS.textSecondary, fontSize: fontSize.xs, fontFamily: fontFamily.regular, marginTop: 2 }}>
                {emp.designation}
              </Text>
            ) : null}
            {emp.department ? (
              <Text style={{ color: COLORS.textSecondary, fontSize: fontSize.xs, fontFamily: fontFamily.regular }}>
                {emp.hr_department_label || emp.department}
                {emp.staff_category === 'Casual' ? ' (HR)' : ''}
              </Text>
            ) : null}
            {emp.custom_location || emp.custom_farm ? (
              <Text style={{ color: COLORS.textSecondary, fontSize: fontSize.xs, fontFamily: fontFamily.regular }}>
                {[emp.custom_location, emp.custom_farm].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
          </View>
        </View>

        {stickerVehicleInfo ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              marginTop: 10,
              paddingTop: 10,
              borderTopWidth: 1,
              borderTopColor: COLORS.border,
            }}
          >
            <Ionicons name="car-sport-outline" size={18} color={COLORS.textSecondary} />
            <Text style={{ color: COLORS.textSecondary, fontSize: fontSize.sm, fontFamily: fontFamily.medium, marginLeft: 8, flex: 1 }}>
              {stickerVehicleInfo.vehicleType} · {stickerVehicleInfo.plateNumber}
              {stickerVehicleInfo.color ? ' · ' + stickerVehicleInfo.color : ''}
              {emp.name !== stickerVehicleInfo.ownerId ? `\n${stickerVehicleInfo.ownerName}'s vehicle` : ''}
            </Text>
          </View>
        ) : null}
        {stickerVehicleInfo && emp.name === stickerVehicleInfo.ownerId ? (
          <View style={{ marginTop: 10 }}>
            <Text style={{ color: COLORS.text, fontFamily: fontFamily.semiBold, fontSize: fontSize.sm }}>Who is driving?</Text>
            <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
              {(
                [
                  ['owner', 'The owner'],
                  ['staff', 'Another staff'],
                  ['other', 'Not on staff'],
                ] as [DriverMode, string][]
              ).map(([m, label]) => (
                <TouchableOpacity
                  key={m}
                  onPress={() => chooseDriver(m)}
                  style={{
                    flex: 1,
                    borderWidth: 1,
                    borderColor: driverMode === m ? COLORS.primary : COLORS.border,
                    backgroundColor: driverMode === m ? COLORS.primary : COLORS.surface,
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
          </View>
        ) : null}
      </View>

      {todayAttendanceQuery.isLoading ? (
        <View style={{ alignItems: 'center', marginTop: 16 }}>
          <ActivityIndicator color={COLORS.primary} />
          <Text style={{ color: COLORS.textMuted, marginTop: 8, fontSize: fontSize.xs, fontFamily: fontFamily.regular }}>
            Checking attendance status…
          </Text>
        </View>
      ) : todayAttendanceQuery.isError ? (
        <View
          style={{
            backgroundColor: '#FEF2F2',
            borderRadius: borderRadius.md,
            padding: 14,
            marginTop: 14,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name="alert-circle-outline" size={20} color={COLORS.danger} />
            <Text style={{ color: COLORS.danger, fontFamily: fontFamily.semiBold, marginLeft: spacing.sm, flex: 1 }}>
              Could not check today's attendance status
            </Text>
          </View>
          <Text style={{ color: COLORS.textMuted, fontSize: fontSize.xs, fontFamily: fontFamily.regular, marginTop: 6 }}>
            {todayAttendanceQuery.error instanceof Error
              ? todayAttendanceQuery.error.message
              : 'Unknown error'}
          </Text>
          <Text style={{ color: COLORS.textMuted, fontSize: fontSize.xs, fontFamily: fontFamily.regular, marginTop: 4 }}>
            Check-out / step-out won't show up while this is failing — CHECK IN below may re-create a duplicate record if this employee is already checked in.
          </Text>
        </View>
      ) : isCheckedIn ? (
        <>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: '#F0FDF4',
              borderRadius: borderRadius.md,
              paddingHorizontal: spacing.md,
              paddingVertical: 10,
              marginTop: 14,
            }}
          >
            <Ionicons name="log-in-outline" size={16} color={COLORS.success} />
            <Text style={{ color: COLORS.success, fontSize: fontSize.sm, fontFamily: fontFamily.semiBold, marginLeft: 6 }}>
              Checked in at {fmtTime(openAttendance!.in_time)}
            </Text>
          </View>

          {itemsInside.length ? (
            <View
              style={{
                backgroundColor: COLORS.surfaceAlt,
                borderRadius: borderRadius.md,
                paddingHorizontal: spacing.md,
                paddingVertical: 10,
                marginTop: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                <Ionicons name="bag-handle-outline" size={16} color={COLORS.textSecondary} />
                <Text style={{ color: COLORS.textSecondary, fontSize: fontSize.sm, fontFamily: fontFamily.semiBold, marginLeft: 6 }}>
                  Brought in
                </Text>
              </View>
              {itemsInside.map((it) => (
                <Text key={it.name} style={{ color: COLORS.text, fontSize: fontSize.sm, fontFamily: fontFamily.regular }}>
                  • {it.item}
                  {it.qty && it.qty > 1 ? ' ×' + String(it.qty) : ''}
                  {it.serial_notes ? ' · ' + it.serial_notes : ''}
                </Text>
              ))}
            </View>
          ) : null}

          {steppedOut ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                backgroundColor: '#FFFBEB',
                borderRadius: borderRadius.md,
                paddingHorizontal: spacing.md,
                paddingVertical: 10,
                marginTop: 8,
              }}
            >
              <Ionicons name="walk-outline" size={16} color={COLORS.warn} />
              <Text style={{ color: COLORS.warn, fontSize: fontSize.sm, fontFamily: fontFamily.semiBold, marginLeft: 6 }}>
                Stepped out at {fmtTime(openAttendance!.custom_temp_exit_time)} ·{' '}
                {getDuration(openAttendance!.custom_temp_exit_time)}
              </Text>
            </View>
          ) : null}

          <GatePicker farm={ownFarm} value={exitGate} onChange={setExitGate} label="Exit Gate" />

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
            {tempExitEnabled && canStepOut ? (
              <TouchableOpacity
                onPress={onTempExit}
                disabled={tempExit.isPending}
                activeOpacity={0.8}
                accessibilityRole="button"
                style={{
                  flex: 1,
                  backgroundColor: steppedOut ? COLORS.success : COLORS.warn,
                  opacity: tempExit.isPending ? 0.6 : 1,
                  borderRadius: borderRadius.md,
                  paddingVertical: spacing.lg,
                  minHeight: 52,
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexDirection: 'row',
                }}
              >
                <Ionicons name={steppedOut ? 'log-in-outline' : 'walk-outline'} size={18} color={COLORS.textOnPrimary} />
                <Text style={{ color: COLORS.textOnPrimary, fontFamily: fontFamily.semiBold, marginLeft: 6, letterSpacing: 0.5, fontSize: fontSize.sm }}>
                  {steppedOut ? 'RETURN' : 'STEP OUT'}
                </Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              onPress={onCheckOut}
              disabled={checkOut.isPending || exitCheck.busy || exitCheck.loadingName != null}
              activeOpacity={0.8}
              accessibilityRole="button"
              style={{
                flex: 1,
                backgroundColor: COLORS.danger,
                opacity: checkOut.isPending || exitCheck.busy || exitCheck.loadingName != null ? 0.6 : 1,
                borderRadius: borderRadius.md,
                paddingVertical: spacing.lg,
                minHeight: 52,
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'row',
              }}
            >
              <Ionicons name="log-out-outline" size={18} color={COLORS.textOnPrimary} />
              <Text style={{ color: COLORS.textOnPrimary, fontFamily: fontFamily.semiBold, marginLeft: 6, letterSpacing: 0.5, fontSize: fontSize.sm }}>
                CHECK OUT
              </Text>
            </TouchableOpacity>
          </View>
        </>
      ) : (
        <>
        {picksDepartment ? (
          <View style={{ marginTop: 12 }}>
            {departmentsQuery.isLoading ? (
              <ActivityIndicator color={COLORS.primary} />
            ) : departments.length ? (
              <FormSelect
                label={emp.staff_category === 'Casual' ? 'Department today' : 'Department (none in HR)'}
                title="Department"
                value={
                  departments.find((d) => d.name === gateDepartment)?.label ??
                  (gateDepartment ? emp.suggested_department_label ?? gateDepartment : '')
                }
                options={departments.map((d) => d.label)}
                onChange={(label) => setGateDepartment(departments.find((d) => d.label === label)?.name ?? '')}
                iconFor={() => 'business-outline'}
              />
            ) : null}
          </View>
        ) : null}
        <GatePicker farm={ownFarm} value={entryGate} onChange={setEntryGate} label="Entry Gate" />
        <PassengersItemsSection
          visitorName={emp.employee_name}
          showPassengers={false}
          showItems={itemsEnabled}
          passengers={[]}
          onPassengersChange={() => {}}
          items={itemDrafts}
          onItemsChange={setItemDrafts}
          busy={attendance.isPending}
        />
        <TouchableOpacity
          onPress={onCheckIn}
          disabled={attendance.isPending}
          activeOpacity={0.8}
          accessibilityRole="button"
          style={{
            backgroundColor: COLORS.primary,
            opacity: attendance.isPending ? 0.6 : 1,
            borderRadius: borderRadius.md,
            paddingVertical: spacing.lg,
            minHeight: 52,
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'row',
            marginTop: 14,
          }}
        >
          <Ionicons name="log-in-outline" size={18} color={COLORS.textOnPrimary} />
          <Text style={{ color: COLORS.textOnPrimary, fontFamily: fontFamily.semiBold, marginLeft: 6, letterSpacing: 0.5 }}>
            CHECK IN
          </Text>
        </TouchableOpacity>
        </>
      )}

      <TouchableOpacity
        onPress={reset}
        activeOpacity={0.7}
        disabled={attendance.isPending || checkOut.isPending || tempExit.isPending}
        style={{ alignItems: 'center', paddingVertical: 10, marginTop: spacing.xs }}
      >
        <Text style={{ color: COLORS.textMuted, fontSize: fontSize.sm, fontFamily: fontFamily.regular }}>
          Cancel · Scan another
        </Text>
      </TouchableOpacity>

      {exitCheck.sheet}
      {stepOutCheck.sheet}
      <EntryItemsSheet
        entry={returning}
        onClose={() => setReturning(null)}
        onSave={async (ticked, add) => {
          if (!returning) return;
          await api.stepInStaffItems(returning.key, ticked, add);
          setReturning(null);
          await plainTempExit();
        }}
      />
    </View>
  );
}
