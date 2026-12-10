import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { useGateStore } from '@/lib/stores/gateStore';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/services/api';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { COLORS, borderRadius, fontFamily, fontSize, spacing } from '@/src/core/theme';

/**
 * On a contractor visit, before check-in: give each crew member a numbered
 * contractor badge from the pool - all at once (next free numbers) or one
 * by one by scanning the card handed to each person. Where the company keeps a pool the
 * server refuses check-in until everyone has one. With it they move between the company's
 * farms by scanning at the gate, without being booked again. The badges go
 * back to the pool when the visit is checked out.
 */
export function ContractorBadgeIssuer({ appointment }: { appointment: string }) {
  const feedback = useFeedback();
  const qc = useQueryClient();
  // Scanning a card for one person: the scan screen hands the QR back
  // through the store, tagged with this visit and that person.
  const scanned = useGateStore((s) => s.pendingScannedBadge);
  const target = `crew::${appointment}::`;
  const [issuing, setIssuing] = useState<string | null>(null);
  const [issuingAll, setIssuingAll] = useState(false);
  const query = useQuery({
    queryKey: ['contractor-badges', appointment],
    queryFn: () => api.contractorBadgesForVisit(appointment),
    retry: false,
  });

  // A card scanned for one crew member: issue that card to them. Its QR is
  // .../gate-badge/<name>, and the name ends in the card's number.
  useEffect(() => {
    const { pendingScannedBadge: raw, badgeScanTarget, setPendingScannedBadge, setBadgeScanTarget } =
      useGateStore.getState();
    if (!raw || !badgeScanTarget?.startsWith(target)) return;
    setPendingScannedBadge(null);
    setBadgeScanTarget(null);
    const who = badgeScanTarget.slice(target.length);
    const person = query.data?.crew.find((p) => p.full_name === who) ?? { full_name: who };
    const ref = decodeURIComponent((raw.split(/\/(?:gate-badge|contractor-badge)\//)[1] ?? raw).split(/[?#]/)[0]);
    const n = ref.match(/(\d+)\s*$/)?.[1];
    if (!n) {
      feedback.error('That is not a contractor badge QR');
      return;
    }
    void issue({ full_name: person.full_name, id_number: person.id_number ?? undefined }, n);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scanned]);

  if (query.isLoading) return <ActivityIndicator color={COLORS.primary} style={{ marginTop: spacing.md }} />;
  // Older server without contractor badges - say nothing.
  if (query.isError || !query.data) return null;

  const { crew, badges, valid_until, required, available } = query.data;
  const badgeOf = (name: string) => badges.find((b) => b.holder_name.toLowerCase() === name.toLowerCase());
  const missing = crew.filter((p) => !badgeOf(p.full_name));

  // Next free badge from the pool for everyone still without one - the guard
  // just hands out the cards with the numbers shown.
  async function issueAll() {
    setIssuingAll(true);
    try {
      const r = await api.issueBadgesToCrew(appointment);
      if (r.issued.length) {
        feedback.success(r.issued.map((x) => `${x.holder_name}: #${x.badge_number}`).join(', '));
      }
      if (r.still_needed) {
        feedback.warning(`Not enough free badges — ${r.still_needed} more needed. Create more or collect returned ones.`);
      }
      qc.invalidateQueries({ queryKey: ['contractor-badges', appointment] });
    } catch (e) {
      feedback.error(e instanceof Error ? e.message : 'Could not issue the badges');
    } finally {
      setIssuingAll(false);
    }
  }

  async function issue(person: { full_name: string; id_number?: string }, n: string) {
    setIssuing(person.full_name);
    try {
      const b = await api.issueContractorBadge({
        appointment,
        badge_number: n,
        holder_name: person.full_name,
        holder_id_number: person.id_number || undefined,
      });
      feedback.success(`Badge #${b.badge_number} given to ${b.holder_name}`);
      qc.invalidateQueries({ queryKey: ['contractor-badges', appointment] });
    } catch (e) {
      feedback.error(e instanceof Error ? e.message : 'Could not issue the badge');
    } finally {
      setIssuing(null);
    }
  }

  return (
    <View style={{ marginTop: spacing.md, padding: 14, borderRadius: borderRadius.md, backgroundColor: COLORS.surfaceAlt }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Ionicons name="id-card-outline" size={20} color="#B45309" />
        <Text style={{ marginLeft: 8, fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text }}>
          Contractor badges
        </Text>
      </View>
      <Text style={{ marginTop: 4, color: COLORS.textMuted, fontSize: fontSize.xs, fontFamily: fontFamily.regular }}>
        One badge per person. They scan it at any gate of the company until {valid_until} — no booking at the next farm.
      </Text>
      <Text style={{ marginTop: 4, color: '#B45309', fontSize: fontSize.xs, fontFamily: fontFamily.semiBold }}>
        Tell each person: a lost badge is charged KES 300.
      </Text>
      {required && missing.length ? (
        <Text style={{ marginTop: 6, color: COLORS.danger, fontSize: fontSize.xs, fontFamily: fontFamily.semiBold }}>
          Everyone needs a badge before check-in — {missing.length} still without one
          {available != null ? ` (${available} free in the pool)` : ''}.
        </Text>
      ) : null}
      {missing.length > 1 || (missing.length === 1 && crew.length === 1) ? (
        <TouchableOpacity
          onPress={issueAll}
          disabled={issuingAll || issuing != null}
          activeOpacity={0.8}
          style={{
            marginTop: spacing.sm,
            backgroundColor: '#B45309',
            opacity: issuingAll ? 0.6 : 1,
            borderRadius: borderRadius.md,
            paddingVertical: 10,
            alignItems: 'center',
            flexDirection: 'row',
            justifyContent: 'center',
          }}
        >
          {issuingAll ? (
            <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
          ) : (
            <Ionicons name="flash-outline" size={16} color={COLORS.textOnPrimary} />
          )}
          <Text style={{ marginLeft: 6, color: COLORS.textOnPrimary, fontFamily: fontFamily.semiBold, fontSize: fontSize.sm }}>
            {crew.length === 1 ? 'Issue next free badge' : `Issue badges to all (${missing.length})`}
          </Text>
        </TouchableOpacity>
      ) : null}
      {crew.map((p) => {
        const b = badgeOf(p.full_name);
        return (
          <View
            key={p.full_name}
            style={{ flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm, gap: spacing.sm }}
          >
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text }}>
                {p.full_name}
                {p.is_team_leader ? ' (leader)' : ''}
              </Text>
              {p.id_number ? (
                <Text style={{ color: COLORS.textMuted, fontSize: fontSize.xs, fontFamily: fontFamily.regular }}>
                  ID {p.id_number}
                </Text>
              ) : null}
            </View>
            {b ? (
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons name="checkmark-circle" size={18} color={COLORS.success} />
                <Text style={{ marginLeft: 4, color: COLORS.success, fontFamily: fontFamily.semiBold, fontSize: fontSize.sm }}>
                  Badge #{b.badge_number}
                </Text>
              </View>
            ) : (
              <>
                <TouchableOpacity
                  onPress={() => {
                    useGateStore.getState().setPendingScannedBadge(null);
                    useGateStore.getState().setBadgeScanTarget(target + p.full_name);
                    router.push('/scan?intent=badge');
                  }}
                  disabled={issuing != null}
                  style={{
                    backgroundColor: '#B45309',
                    opacity: issuing != null ? 0.6 : 1,
                    borderRadius: borderRadius.md,
                    paddingHorizontal: spacing.md,
                    paddingVertical: 9,
                  }}
                >
                  {issuing === p.full_name ? (
                    <ActivityIndicator size="small" color={COLORS.textOnPrimary} />
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <Ionicons name="qr-code-outline" size={14} color={COLORS.textOnPrimary} />
                      <Text style={{ marginLeft: 4, color: COLORS.textOnPrimary, fontFamily: fontFamily.semiBold, fontSize: fontSize.sm }}>
                        Scan badge
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              </>
            )}
          </View>
        );
      })}
    </View>
  );
}
