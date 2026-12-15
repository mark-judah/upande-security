import { useEffect, useState } from 'react';
import { useGateFarm } from '@/lib/hooks/useGateFarm';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import type {
  DispatchSearchHit,
  GateVerificationStatus,
  VerifyDispatchResult,
  VerifyDispatchBulkResult,
  GoodsMatch,
} from '@/lib/services/api';
import { api, TRANSPORT_MODES } from '@/lib/services/api';
import { useDispatchSearch } from '@/lib/hooks/useDispatchSearch';
import { useVerifyDispatch } from '@/lib/hooks/useVerifyDispatch';
import { useVerifyDispatchBulk } from '@/lib/hooks/useVerifyDispatchBulk';
import { useGateStore } from '@/lib/stores/gateStore';
import { extractDispatchReference } from '@/lib/utils/qr';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { GatePicker } from '@/components/gate/GatePicker';
import { DispatchLookup } from './DispatchLookup';
import { DispatchResultCard } from './DispatchResultCard';
import { DispatchRelatedVerify } from './DispatchRelatedVerify';
import { COLORS, borderRadius, fontFamily, fontSize, spacing } from '@/src/core/theme';
import { fmtTime } from '@/lib/utils/date';

/**
 * Authoritative (server-computed) styling for each item's final
 * `match_status`, shown in the "verified" success card after submit — as
 * opposed to the provisional client-side indicator in DispatchItemChecklist.
 */
const ITEM_MATCH_STATUS_META: Record<
  VerifyDispatchResult['item_checks'][number]['match_status'],
  { icon: keyof typeof Ionicons.glyphMap; color: string; bg: string }
> = {
  Matches: { icon: 'checkmark-circle', color: COLORS.success, bg: '#F0FDF4' },
  Short: { icon: 'arrow-down-circle', color: COLORS.warn, bg: '#FFFBEB' },
  Over: { icon: 'arrow-up-circle', color: COLORS.danger, bg: '#FEF2F2' },
  'Not Checked': { icon: 'help-circle-outline', color: COLORS.textMuted, bg: COLORS.surfaceAlt },
};

/**
 * Gate Dispatch Verification — config-driven gate check of trucks against
 * a Dispatch Form (or any future dispatch doctype). Self-contained, like
 * StaffCheckInPanel: owns its own search/decision state.
 */
export function DispatchGatePanel() {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<DispatchSearchHit | null>(null);
  const [notFoundQuery, setNotFoundQuery] = useState<string | null>(null);
  const [verified, setVerified] = useState<VerifyDispatchResult | null>(null);
  // Guard's entered actual counts for the item checklist, keyed by row_id
  // (never item_code — see DispatchItemChecklist for why). Raw strings so
  // the input can hold in-progress decimal typing like "12.".
  const [itemChecks, setItemChecks] = useState<Record<string, string>>({});
  // ISO timestamp captured client-side the instant the search finds a
  // match — sent through to verify_dispatch_at_gate as gate_arrival_time.
  // Cleared on every reset/new-search path alongside itemChecks so a
  // stale arrival time from a previous dispatch can't leak into this one.
  const [gateArrivalTime, setGateArrivalTime] = useState<string | null>(null);
  // Guard-entered vehicle/driver, editable/confirmable even when the source
  // document already carries a value — these are AUTHORITATIVE over the
  // source document at verify time, not just a fallback for blank values.
  // Initialized from the search hit, cleared on every reset/new-search path
  // alongside itemChecks/gateArrivalTime.
  const [vehicleNo, setVehicleNo] = useState('');
  const [driverName, setDriverName] = useState('');
  // Set when the scan is a farm transfer or purchase return, not a dispatch.
  const [goods, setGoods] = useState<GoodsMatch | null>(null);
  const [carrierId, setCarrierId] = useState('');
  const [carrierPhone, setCarrierPhone] = useState('');
  const [mode, setMode] = useState<string | null>(null);
  const [missMessage, setMissMessage] = useState<string | null>(null);

  const feedback = useFeedback();
  const ownFarm = useGateFarm().farm;
  // Kept between checks - a guard normally works one gate for the shift.
  const [gate, setGate] = useState<string | null>(null);
  const search = useDispatchSearch();
  const verify = useVerifyDispatch();
  const verifyBulk = useVerifyDispatchBulk();
  const recordGoods = useMutation({ mutationFn: api.recordGoodsMovement });

  function clearGoods() {
    setGoods(null);
    setCarrierId('');
    setCarrierPhone('');
    setMode(null);
    setMissMessage(null);
  }

  const pendingScannedDispatch = useGateStore((s) => s.pendingScannedDispatch);
  const setPendingScannedDispatch = useGateStore((s) => s.setPendingScannedDispatch);

  function reset() {
    setQuery('');
    setFound(null);
    setNotFoundQuery(null);
    setVerified(null);
    setItemChecks({});
    setGateArrivalTime(null);
    setVehicleNo('');
    setDriverName('');
    clearGoods();
  }

  async function runSearch(reference: string) {
    setFound(null);
    setNotFoundQuery(null);
    setVerified(null);
    setItemChecks({});
    setGateArrivalTime(null);
    setVehicleNo('');
    setDriverName('');
    clearGoods();
    // The API helper throws when a reply carries an "error" - a miss is one
    // ("No dispatch document found for that reference."), so a throw here
    // is a miss and must still fall through to transfers and returns.
    let result: Awaited<ReturnType<typeof search.mutateAsync>> | null = null;
    try {
      result = await search.mutateAsync(reference);
    } catch {
      result = null;
    }
    if (result?.found) {
      setFound(result);
      setGateArrivalTime(new Date().toISOString());
      setVehicleNo(result.vehicle_no || '');
      setDriverName(result.driver_name || '');
      return;
    }
    // Not a dispatch: it may be a farm transfer or a purchase return. Always
    // asked - the session's feature flags can be stale; the server says when
    // they are off, and that reads as a plain miss.
    let g: Awaited<ReturnType<typeof api.searchGoodsMovement>> | null = null;
    let goodsError = '';
    try {
      g = await api.searchGoodsMovement(reference);
    } catch (e) {
      goodsError = e instanceof Error ? e.message : '';
    }
    if (g && !('error' in g)) {
      setGoods(g);
      setFound({
        found: true,
        reference_doctype: g.reference_doctype,
        reference_name: g.reference_name,
        vehicle_no: g.vehicle_no || '',
        driver_name: g.driver_name || '',
        dispatch_datetime: g.dispatch_datetime || '',
        farm: g.from_farm && g.to_farm ? `${g.from_farm} → ${g.to_farm}` : g.from_farm || '',
        items_summary: g.items_summary || '',
        source_status: g.source_status || '',
        is_authorized: true,
        expected_items: g.expected_items,
      });
      setGateArrivalTime(new Date().toISOString());
      setVehicleNo(g.vehicle_no || '');
      setDriverName(g.driver_name || '');
      setCarrierId(g.carrier_id_number || '');
      setCarrierPhone(g.carrier_phone || '');
      setMode(g.mode_of_transport || null);
      return;
    }
    if (g && 'error' in g) goodsError = g.error;
    // A transfer/return that was found but cannot pass here says why.
    if (goodsError && !goodsError.startsWith('No farm transfer') && !goodsError.includes('not switched on')) {
      setMissMessage(goodsError);
    }
    setNotFoundQuery(reference);
  }

  function onManualSearch() {
    const q = query.trim();
    if (!q) {
      feedback.warning('Enter a dispatch reference');
      return;
    }
    runSearch(q);
  }

  useEffect(() => {
    if (pendingScannedDispatch) {
      const reference = extractDispatchReference(pendingScannedDispatch);
      setPendingScannedDispatch(null);
      if (reference) {
        setQuery(reference);
        runSearch(reference);
      } else {
        feedback.error('Could not read a dispatch reference from that scan');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingScannedDispatch]);

  function onItemCheckChange(rowId: string, text: string) {
    setItemChecks((prev) => ({ ...prev, [rowId]: text }));
  }

  async function onDecide(status: GateVerificationStatus, remarks: string) {
    if (!found) return;
    // Only send entries the guard actually typed a value for — omit
    // anything blank/unparseable rather than sending it as a false 0 count.
    const item_checks = Object.entries(itemChecks).reduce<{ row_id: string; actual_qty: number }[]>(
      (acc, [row_id, raw]) => {
        const trimmed = raw.trim();
        if (trimmed.length === 0) return acc;
        const actual_qty = Number(trimmed);
        if (Number.isNaN(actual_qty)) return acc;
        acc.push({ row_id, actual_qty });
        return acc;
      },
      []
    );
    if (goods) {
      if (status === 'Verified' && !driverName.trim()) {
        feedback.warning('Enter who is carrying the goods');
        return;
      }
      try {
        const result = await recordGoods.mutateAsync({
          reference: goods.reference_name,
          gate_verification_status: status,
          remarks: remarks || undefined,
          item_checks: item_checks.length > 0 ? item_checks : undefined,
          gate_arrival_time: gateArrivalTime || undefined,
          vehicle_no: vehicleNo.trim() || undefined,
          carried_by: driverName.trim() || undefined,
          carrier_id_number: carrierId.trim() || undefined,
          carrier_phone: carrierPhone.trim() || undefined,
          mode_of_transport: mode || undefined,
          gate: gate ?? undefined,
        });
        const what = goods.movement_type === 'Purchase Return' ? 'Return' : 'Transfer';
        if (status === 'Verified') {
          feedback.success(`${what} ${result.reference_name} ${result.direction === 'Arrival' ? 'received' : 'released'} ✓`);
        } else {
          feedback.warning(`${what} ${result.reference_name} stopped at the gate`);
        }
        if (result.shortfall_incident) feedback.warning(`Shortfall — Incident ${result.shortfall_incident} filed`);
        setFound(null);
        setItemChecks({});
        setVerified(result);
      } catch (e) {
        feedback.error(e instanceof Error ? e.message : 'Could not record the movement');
      }
      return;
    }
    try {
      const result = await verify.mutateAsync({
        input: {
          reference: found.reference_name,
          gate_verification_status: status,
          remarks: remarks || undefined,
          item_checks: item_checks.length > 0 ? item_checks : undefined,
          gate_arrival_time: gateArrivalTime || undefined,
          vehicle_no: vehicleNo.trim() || undefined,
          driver_name: driverName.trim() || undefined,
          gate: gate ?? undefined,
        },
      });
      setFound(null);
      setItemChecks({});
      setVehicleNo('');
      setDriverName('');
      setVerified(result);
    } catch {
      // feedback handled in the hook
    }
  }

  // Releases whichever related_by_vehicle documents the guard additionally
  // selects alongside the primary scanned one — same shared vehicle/driver
  // captured above, document-level Verified/Rejected only (no item_checks).
  // The primary document itself is never part of this call; it always goes
  // through onDecide/verifyDispatchAtGate above via DispatchResultCard.
  async function onReleaseRelated(input: {
    references: string[];
    gate_verification_status: GateVerificationStatus;
    remarks?: string;
  }): Promise<VerifyDispatchBulkResult> {
    return verifyBulk.mutateAsync({
      input: {
        references: input.references,
        gate_verification_status: input.gate_verification_status,
        remarks: input.remarks,
        gate_arrival_time: gateArrivalTime || undefined,
        vehicle_no: vehicleNo.trim() || undefined,
        driver_name: driverName.trim() || undefined,
        gate: gate ?? undefined,
      },
    });
  }

  return (
    <View style={{ marginTop: spacing.sm }}>
      {verified ? (
        <View
          style={{
            backgroundColor: verified.gate_verification_status === 'Verified' ? '#F0FDF4' : '#FEF2F2',
            borderRadius: borderRadius.md,
            padding: 14,
            marginVertical: spacing.sm,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons
              name={verified.gate_verification_status === 'Verified' ? 'checkmark-circle' : 'close-circle'}
              size={22}
              color={verified.gate_verification_status === 'Verified' ? COLORS.success : COLORS.danger}
            />
            <Text
              style={{
                marginLeft: 10,
                fontFamily: fontFamily.semiBold,
                fontSize: fontSize.md,
                color: verified.gate_verification_status === 'Verified' ? COLORS.success : COLORS.danger,
                flex: 1,
              }}
            >
              {verified.reference_name} — {verified.gate_verification_status}
            </Text>
          </View>
          {gateArrivalTime ? (
            <Text
              style={{
                marginTop: spacing.sm,
                color: COLORS.textSecondary,
                fontSize: fontSize.sm,
                fontFamily: fontFamily.regular,
              }}
            >
              Arrived at gate {fmtTime(gateArrivalTime)}
            </Text>
          ) : null}
          {verified.item_checks.length > 0 ? (
            <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
              <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text }}>
                Item check results
              </Text>
              {verified.item_checks.map((item, idx) => {
                const meta = ITEM_MATCH_STATUS_META[item.match_status];
                return (
                  <View
                    key={item.item_code + '-' + idx}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      backgroundColor: COLORS.surface,
                      borderRadius: borderRadius.sm,
                      paddingHorizontal: spacing.sm + 2,
                      paddingVertical: spacing.sm - 2,
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.text }}>
                        {item.item_name}
                      </Text>
                      <Text
                        style={{
                          fontFamily: fontFamily.regular,
                          fontSize: fontSize.xs,
                          color: COLORS.textMuted,
                          marginTop: 2,
                        }}
                      >
                        Expected {item.expected_qty} · Actual {item.actual_qty ?? '—'}
                      </Text>
                    </View>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: meta.bg,
                        borderRadius: borderRadius.full,
                        paddingHorizontal: spacing.sm,
                        paddingVertical: 4,
                      }}
                    >
                      <Ionicons name={meta.icon} size={14} color={meta.color} />
                      <Text
                        style={{
                          marginLeft: 4,
                          fontFamily: fontFamily.semiBold,
                          fontSize: fontSize.xs,
                          color: meta.color,
                        }}
                      >
                        {item.match_status}
                      </Text>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}
          <TouchableOpacity
            onPress={reset}
            activeOpacity={0.8}
            accessibilityRole="button"
            style={{
              marginTop: spacing.md,
              borderWidth: 1,
              borderColor: COLORS.border,
              borderRadius: borderRadius.md,
              paddingVertical: spacing.md,
              minHeight: 44,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ color: COLORS.text, fontFamily: fontFamily.semiBold }}>Verify another dispatch</Text>
          </TouchableOpacity>
        </View>
      ) : found ? (
        <>
          <GatePicker farm={ownFarm} value={gate} onChange={setGate} label="Gate" />
          {goods ? (
            <View
              style={{
                backgroundColor: '#EFF6FF',
                borderRadius: borderRadius.md,
                padding: 12,
                marginTop: spacing.sm,
                flexDirection: 'row',
                alignItems: 'center',
              }}
            >
              <Ionicons
                name={goods.direction === 'Arrival' ? 'arrow-down-circle' : 'arrow-up-circle'}
                size={22}
                color={COLORS.text}
              />
              <Text style={{ marginLeft: 10, flex: 1, fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text }}>
                {goods.movement_type === 'Purchase Return'
                  ? `Purchase return — LEAVING ${goods.from_farm || ''}`
                  : goods.direction === 'Arrival'
                    ? `Farm transfer — ARRIVING from ${goods.from_farm}`
                    : `Farm transfer — LEAVING for ${goods.to_farm}`}
              </Text>
            </View>
          ) : null}
          <DispatchResultCard
            result={found}
            onDecide={onDecide}
            busy={verify.isPending || recordGoods.isPending}
            driverLabel={goods ? 'Carried By' : undefined}
            onReset={reset}
            itemCheckValues={itemChecks}
            onItemCheckChange={onItemCheckChange}
            vehicleNo={vehicleNo}
            onVehicleNoChange={setVehicleNo}
            driverName={driverName}
            onDriverNameChange={setDriverName}
          />
          {goods ? (
            <View style={{ backgroundColor: COLORS.surfaceAlt, borderRadius: borderRadius.md, padding: 14, gap: spacing.sm }}>
              <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                {[
                  { label: 'ID Number', value: carrierId, set: setCarrierId, kb: 'number-pad' as const },
                  { label: 'Phone', value: carrierPhone, set: setCarrierPhone, kb: 'phone-pad' as const },
                ].map((f) => (
                  <View key={f.label} style={{ flex: 1 }}>
                    <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.xs, color: COLORS.textMuted, marginBottom: 4 }}>
                      {f.label}
                    </Text>
                    <TextInput
                      value={f.value}
                      onChangeText={f.set}
                      keyboardType={f.kb}
                      editable={!recordGoods.isPending}
                      style={{
                        borderWidth: 1,
                        borderColor: COLORS.border,
                        borderRadius: borderRadius.sm,
                        paddingHorizontal: spacing.sm + 2,
                        paddingVertical: spacing.sm - 2,
                        fontSize: fontSize.md,
                        color: COLORS.text,
                      }}
                    />
                  </View>
                ))}
              </View>
              <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.xs, color: COLORS.textMuted }}>
                Mode of transport
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {TRANSPORT_MODES.map((m) => {
                  const on = mode === m;
                  return (
                    <TouchableOpacity
                      key={m}
                      onPress={() => setMode(on ? null : m)}
                      accessibilityRole="button"
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: borderRadius.full,
                        borderWidth: 1,
                        borderColor: on ? COLORS.text : COLORS.border,
                        backgroundColor: on ? COLORS.text : COLORS.surface,
                      }}
                    >
                      <Text style={{ fontSize: fontSize.xs, fontFamily: fontFamily.semiBold, color: on ? COLORS.surface : COLORS.text }}>
                        {m}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : null}
          {!goods && (found.related_by_vehicle?.length ?? 0) > 0 ? (
            <DispatchRelatedVerify
              key={found.reference_name}
              items={found.related_by_vehicle ?? []}
              vehicleNo={vehicleNo}
              onSubmit={onReleaseRelated}
              busy={verifyBulk.isPending}
            />
          ) : null}
        </>
      ) : notFoundQuery != null ? (
        <View
          style={{
            backgroundColor: '#FFFBEB',
            borderRadius: borderRadius.md,
            padding: 14,
            marginVertical: spacing.sm,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name="alert-circle-outline" size={22} color={COLORS.warn} />
            <Text
              style={{
                marginLeft: 10,
                color: COLORS.warn,
                fontFamily: fontFamily.semiBold,
                fontSize: fontSize.sm,
                flex: 1,
              }}
            >
              {missMessage ?? `No dispatch document found for "${notFoundQuery}"`}
            </Text>
          </View>
          <TouchableOpacity
            onPress={reset}
            activeOpacity={0.8}
            accessibilityRole="button"
            style={{
              marginTop: spacing.md,
              borderWidth: 1,
              borderColor: COLORS.warn,
              borderRadius: borderRadius.md,
              paddingVertical: spacing.md,
              minHeight: 44,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ color: COLORS.warn, fontFamily: fontFamily.semiBold }}>Try another reference</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <DispatchLookup value={query} onChangeText={setQuery} onSubmit={onManualSearch} busy={search.isPending} />
      )}
    </View>
  );
}
