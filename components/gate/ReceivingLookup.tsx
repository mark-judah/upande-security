import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { api, type SupplierMatch } from '@/lib/services/api';
import { COLORS, borderRadius, fontFamily, fontSize, spacing } from '@/src/core/theme';

type Props = {
  value: string;
  onChangeText: (v: string) => void;
  onSubmit: () => void;
  /** The guard picked one of the supplier's open POs - look that PO up. */
  onPickPurchaseOrder: (po: string) => void;
  busy?: boolean;
};

/**
 * Scan or type a PO number / supplier name. Typing a name lists the matching
 * suppliers (names starting with it first); picking one lists all its open
 * POs with the goods still to come, and the guard picks the PO that matches
 * the truck - rather than the server guessing one supplier and one PO.
 */
export function ReceivingLookup({ value, onChangeText, onSubmit, onPickPurchaseOrder, busy }: Props) {
  const [focused, setFocused] = useState(false);
  const [term, setTerm] = useState('');
  const [picked, setPicked] = useState<SupplierMatch | null>(null);

  // Wait for the guard to pause typing before asking the server.
  useEffect(() => {
    const t = setTimeout(() => setTerm(value.trim()), 300);
    return () => clearTimeout(t);
  }, [value]);

  // A PO number is looked up directly - no supplier list for it.
  const looksLikePo = /^PUR-|^PO-/i.test(term);
  const matches = useQuery({
    queryKey: ['supplier-matches', term],
    queryFn: () => api.supplierMatches(term),
    enabled: !picked && term.length >= 2 && !looksLikePo,
    staleTime: 60_000,
  });
  const orders = useQuery({
    queryKey: ['supplier-pos', picked?.supplier],
    queryFn: () => api.supplierPurchaseOrders(picked!.supplier),
    enabled: !!picked,
  });

  function pickSupplier(m: SupplierMatch) {
    setPicked(m);
    onChangeText(m.supplier_name);
  }

  function clearSupplier() {
    setPicked(null);
    onChangeText('');
  }

  return (
    <View style={{ marginTop: spacing.sm }}>
      <TouchableOpacity
        onPress={() => router.push('/scan?intent=receiving')}
        disabled={busy}
        activeOpacity={0.8}
        accessibilityRole="button"
        style={{
          backgroundColor: COLORS.primary,
          opacity: busy ? 0.6 : 1,
          paddingVertical: 18,
          borderRadius: borderRadius.lg,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: 60,
        }}
      >
        <Ionicons name="qr-code-outline" size={24} color={COLORS.textOnPrimary} />
        <Text
          style={{
            color: COLORS.textOnPrimary,
            fontFamily: fontFamily.bold,
            marginLeft: spacing.sm,
            fontSize: fontSize.md,
            letterSpacing: 0.5,
          }}
        >
          SCAN RECEIVING DOCUMENT
        </Text>
      </TouchableOpacity>

      <Text
        style={{
          textAlign: 'center',
          color: COLORS.textMuted,
          marginVertical: 10,
          fontSize: fontSize.xs,
          fontFamily: fontFamily.regular,
        }}
      >
        Or enter the PO number / supplier name manually
      </Text>

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          borderWidth: 1,
          borderColor: focused ? COLORS.primary : COLORS.border,
          borderRadius: borderRadius.md,
          paddingHorizontal: spacing.md,
          backgroundColor: COLORS.surface,
        }}
      >
        <TextInput
          value={value}
          onChangeText={(v) => {
            if (picked) setPicked(null);
            onChangeText(v);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="e.g. PUR-ORD-2026-0042 or supplier name"
          placeholderTextColor={COLORS.textMuted}
          autoCapitalize="characters"
          autoCorrect={false}
          editable={!busy}
          returnKeyType="search"
          onSubmitEditing={onSubmit}
          style={{ flex: 1, paddingVertical: 10, fontSize: fontSize.md, color: COLORS.text }}
        />
        {busy ? (
          <ActivityIndicator size="small" color={COLORS.primary} />
        ) : (
          <TouchableOpacity onPress={onSubmit} hitSlop={8} activeOpacity={0.6}>
            <Ionicons name="search" size={22} color={COLORS.primary} />
          </TouchableOpacity>
        )}
      </View>

      {!picked && !looksLikePo && term.length >= 2 ? (
        <View style={{ marginTop: spacing.xs }}>
          {matches.isLoading ? (
            <ActivityIndicator size="small" color={COLORS.primary} style={{ marginTop: spacing.sm }} />
          ) : matches.data && matches.data.length ? (
            matches.data.map((m) => (
              <TouchableOpacity
                key={m.supplier}
                onPress={() => pickSupplier(m)}
                activeOpacity={0.7}
                style={rowStyle}
              >
                <Ionicons name="business-outline" size={18} color={COLORS.primary} />
                <View style={{ flex: 1, marginLeft: spacing.sm }}>
                  <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text }}>
                    {m.supplier_name}
                  </Text>
                  {/* Same name, different account (e.g. KES and USD) - show which. */}
                  {m.supplier !== m.supplier_name ? (
                    <Text style={{ fontSize: fontSize.xs, color: COLORS.textMuted, fontFamily: fontFamily.regular }}>
                      {m.supplier}
                    </Text>
                  ) : null}
                </View>
                <Text style={{ fontSize: fontSize.xs, fontFamily: fontFamily.semiBold, color: m.open_pos ? COLORS.success : COLORS.textMuted }}>
                  {m.open_pos ? `${m.open_pos} open PO${m.open_pos > 1 ? 's' : ''}` : 'No open PO'}
                </Text>
              </TouchableOpacity>
            ))
          ) : matches.isFetched ? (
            <Text style={hintStyle}>No supplier matches {term}.</Text>
          ) : null}
        </View>
      ) : null}

      {picked ? (
        <View style={{ marginTop: spacing.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ flex: 1, fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text }}>
              Open POs for {picked.supplier_name}
            </Text>
            <TouchableOpacity onPress={clearSupplier} hitSlop={8}>
              <Text style={{ color: COLORS.primary, fontFamily: fontFamily.semiBold, fontSize: fontSize.xs }}>Change supplier</Text>
            </TouchableOpacity>
          </View>
          {orders.isLoading ? (
            <ActivityIndicator size="small" color={COLORS.primary} style={{ marginTop: spacing.sm }} />
          ) : orders.data && orders.data.length ? (
            orders.data.map((po) => (
              <TouchableOpacity
                key={po.name}
                onPress={() => onPickPurchaseOrder(po.name)}
                disabled={busy}
                activeOpacity={0.7}
                style={[rowStyle, { alignItems: 'flex-start' }]}
              >
                <Ionicons name="document-text-outline" size={18} color={COLORS.primary} style={{ marginTop: 2 }} />
                <View style={{ flex: 1, marginLeft: spacing.sm }}>
                  <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text }}>
                    {po.name}
                  </Text>
                  <Text style={{ fontSize: fontSize.xs, color: COLORS.textMuted, fontFamily: fontFamily.regular }}>
                    {[po.transaction_date && `Ordered ${po.transaction_date}`, po.schedule_date && `due ${po.schedule_date}`, po.company]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                  <Text style={{ marginTop: 2, fontSize: fontSize.xs, color: COLORS.text, fontFamily: fontFamily.regular }}>
                    {po.items_summary || 'No items'}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
              </TouchableOpacity>
            ))
          ) : (
            <Text style={hintStyle}>{picked.supplier_name} has no open Purchase Order.</Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

const rowStyle = {
  flexDirection: 'row' as const,
  alignItems: 'center' as const,
  marginTop: spacing.xs,
  paddingVertical: 10,
  paddingHorizontal: spacing.md,
  borderWidth: 1,
  borderColor: COLORS.border,
  borderRadius: borderRadius.md,
  backgroundColor: COLORS.surface,
};

const hintStyle = {
  marginTop: spacing.sm,
  fontSize: fontSize.xs,
  color: COLORS.textMuted,
  fontFamily: fontFamily.regular,
};
