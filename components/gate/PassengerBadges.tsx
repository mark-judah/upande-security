import { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/services/api';
import { useGateStore } from '@/lib/stores/gateStore';
import { useIssueVisitorBadge } from '@/lib/hooks/useIssueVisitorBadge';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { extractBadgeNumber } from '@/lib/utils/qr';
import { COLORS, spacing, borderRadius, fontFamily, fontSize } from '@/src/core/theme';

/** Scan target for a passenger's badge, kept apart from the visitor's own
 * (IssueVisitorBadge takes scans aimed at the bare appointment name). */
export const passengerTarget = (appointmentName: string) => `${appointmentName}#passenger`;

// The same visit can be on two tabs at once; only the card whose button was
// pressed (it holds the typed name) may take the scan.
let scanningCard: object | null = null;

/**
 * Badges for the people riding with a visitor: one more visitor badge per
 * passenger on the same visit, with the passenger's name. Shown once the
 * visitor has their own badge. All come back at checkout.
 */
export function PassengerBadges({ appointmentName }: { appointmentName: string }) {
  const [name, setName] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const me = useRef({});
  const feedback = useFeedback();
  const issueBadge = useIssueVisitorBadge();
  const pendingScannedBadge = useGateStore((s) => s.pendingScannedBadge);
  const setPendingScannedBadge = useGateStore((s) => s.setPendingScannedBadge);
  const setBadgeScanTarget = useGateStore((s) => s.setBadgeScanTarget);
  const query = useQuery({
    queryKey: ['passenger-badges', appointmentName],
    queryFn: () => api.visitPassengerBadges(appointmentName),
  });
  const badges = query.data?.badges ?? [];
  const badged = new Set(badges.map((b) => (b.holder_name || '').toLowerCase()));
  const suggestions = (query.data?.passenger_names ?? []).filter(
    (p) => !badged.has(p.full_name.toLowerCase()),
  );

  useEffect(() => {
    const { pendingScannedBadge: scanned, badgeScanTarget } = useGateStore.getState();
    if (!scanned || badgeScanTarget !== passengerTarget(appointmentName) || scanningCard !== me.current) return;
    scanningCard = null;
    setPendingScannedBadge(null);
    setBadgeScanTarget(null);
    const badgeNumber = extractBadgeNumber(scanned);
    if (!badgeNumber) return;
    issueBadge.mutate(
      {
        name: appointmentName,
        badgeNumber,
        reference: scanned,
        holder: { holder_name: name.trim(), holder_id_number: idNumber.trim() || undefined },
      },
      {
        onSuccess: () => {
          setName('');
          setIdNumber('');
        },
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingScannedBadge]);

  // A server without passenger badges (before upande_security 1.58) has no
  // visit_passenger_badges: show nothing rather than a box that fails.
  if (query.isError) return null;

  const input = {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.sm,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.sm - 2,
    fontSize: fontSize.md,
    color: COLORS.text,
    backgroundColor: COLORS.surface,
  } as const;

  return (
    <View
      style={{
        marginTop: spacing.sm,
        backgroundColor: COLORS.surfaceAlt,
        borderRadius: borderRadius.md,
        padding: spacing.md,
      }}
    >
      <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text }}>
        Passenger badges{badges.length ? ` (${badges.length})` : ''}
      </Text>
      {badges.map((b) => (
        <View key={b.name} style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
          <Ionicons name="id-card-outline" size={15} color={COLORS.success} />
          <Text
            style={{
              marginLeft: 6,
              fontSize: fontSize.sm,
              color: COLORS.text,
              fontFamily: fontFamily.medium,
            }}
          >
            #{b.badge_number} — {b.holder_name || 'Passenger'}
          </Text>
        </View>
      ))}
      {suggestions.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: spacing.sm }}>
          {suggestions.map((p) => (
            <TouchableOpacity
              key={p.full_name}
              onPress={() => {
                setName(p.full_name);
                setIdNumber(p.id_number || '');
              }}
              accessibilityRole="button"
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: borderRadius.full,
                borderWidth: 1,
                borderColor: name === p.full_name ? COLORS.text : COLORS.border,
                backgroundColor: COLORS.surface,
              }}
            >
              <Text
                style={{
                  fontSize: fontSize.xs,
                  color: COLORS.text,
                  fontFamily: fontFamily.semiBold,
                }}
              >
                {p.full_name}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="Passenger name"
          placeholderTextColor={COLORS.textMuted}
          style={[input, { flex: 3 }]}
        />
        <TextInput
          value={idNumber}
          onChangeText={setIdNumber}
          placeholder="ID (optional)"
          placeholderTextColor={COLORS.textMuted}
          keyboardType="number-pad"
          style={[input, { flex: 2 }]}
        />
      </View>
      <TouchableOpacity
        onPress={() => {
          if (!name.trim()) {
            feedback.warning("Enter the passenger's name first");
            return;
          }
          setPendingScannedBadge(null);
          setBadgeScanTarget(passengerTarget(appointmentName));
          scanningCard = me.current;
          router.push('/scan?intent=badge');
        }}
        activeOpacity={0.8}
        accessibilityRole="button"
        disabled={issueBadge.isPending}
        style={{
          marginTop: spacing.sm,
          borderWidth: 1,
          borderColor: COLORS.primary,
          opacity: issueBadge.isPending ? 0.6 : 1,
          borderRadius: borderRadius.md,
          paddingVertical: 12,
          minHeight: 44,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
        }}
      >
        <Ionicons name="add-circle-outline" size={18} color={COLORS.primary} />
        <Text style={{ color: COLORS.primary, fontFamily: fontFamily.semiBold, marginLeft: 6 }}>
          SCAN PASSENGER BADGE
        </Text>
      </TouchableOpacity>
    </View>
  );
}
