import { useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { VehicleGoodsLine, VehicleGoodsOut } from '@/lib/services/api';
import { COLORS, borderRadius, fontFamily, fontSize, spacing } from '@/src/core/theme';

// Goods on a company vehicle's trip: listed as it leaves (the implement it
// takes is pre-filled as "comes back"), checked off as it returns, and
// anything it brings in. The server marks the trip short and tells the
// Security Heads when something that should come back does not.

export const GOODS_UNITS = ['pcs', 'bags', 'kg', 'litres', 'crates', 'trips'] as const;

const input = {
  borderWidth: 1,
  borderColor: COLORS.border,
  borderRadius: borderRadius.md,
  paddingHorizontal: spacing.sm,
  paddingVertical: 8,
  fontSize: fontSize.sm,
  color: COLORS.text,
  backgroundColor: COLORS.surface,
} as const;

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={{
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: on ? COLORS.primary : COLORS.border,
        backgroundColor: on ? COLORS.primary : 'transparent',
      }}
    >
      <Text style={{ fontSize: fontSize.xs, fontFamily: fontFamily.medium, color: on ? COLORS.textOnPrimary : COLORS.text }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const num = (v: string) => {
  const n = Number(v.replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

/** A list of goods with an "add" row: what leaves (Exit) or what comes in (Entry). */
export function GoodsEditor({
  lines,
  onChange,
  askComesBack,
  disabled,
}: {
  lines: VehicleGoodsLine[];
  onChange: (lines: VehicleGoodsLine[]) => void;
  /** Exit only: whether each line should come back. */
  askComesBack?: boolean;
  disabled?: boolean;
}) {
  const [item, setItem] = useState('');
  const [qty, setQty] = useState('1');
  const [uom, setUom] = useState<string>('pcs');
  const [back, setBack] = useState(false);

  const add = () => {
    if (!item.trim()) return;
    onChange([...lines, { item: item.trim(), qty: num(qty) || 1, uom, comes_back: askComesBack ? back : false }]);
    setItem('');
    setQty('1');
    setBack(false);
  };

  return (
    <View style={{ gap: spacing.sm }}>
      {lines.map((l, i) => (
        <View
          key={`${l.item}-${i}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 4 }}
        >
          <Ionicons name={l.comes_back ? 'repeat-outline' : 'cube-outline'} size={18} color={COLORS.textSecondary} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text }}>
              {l.item} × {l.qty} {l.uom}
            </Text>
            {askComesBack ? (
              <TouchableOpacity
                disabled={disabled}
                onPress={() => onChange(lines.map((x, j) => (j === i ? { ...x, comes_back: !x.comes_back } : x)))}
              >
                <Text style={{ fontSize: fontSize.xs, color: l.comes_back ? COLORS.success : COLORS.textMuted }}>
                  {l.comes_back ? 'Comes back - checked on return (tap to change)' : 'Not expected back (tap if it should come back)'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <TouchableOpacity disabled={disabled} hitSlop={8} onPress={() => onChange(lines.filter((_, j) => j !== i))}>
            <Ionicons name="close-circle-outline" size={22} color={COLORS.textMuted} />
          </TouchableOpacity>
        </View>
      ))}

      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <TextInput
          value={item}
          onChangeText={setItem}
          placeholder="Item, e.g. fertilizer CAN, trailer"
          placeholderTextColor={COLORS.textMuted}
          editable={!disabled}
          style={[input, { flex: 1 }]}
        />
        <TextInput
          value={qty}
          onChangeText={setQty}
          keyboardType="decimal-pad"
          editable={!disabled}
          style={[input, { width: 64, textAlign: 'center' }]}
        />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        {GOODS_UNITS.map((u) => (
          <Chip key={u} label={u} on={uom === u} onPress={() => setUom(u)} />
        ))}
        {askComesBack ? <Chip label="comes back" on={back} onPress={() => setBack((b) => !b)} /> : null}
        <TouchableOpacity
          onPress={add}
          disabled={disabled || !item.trim()}
          style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4 }}
        >
          <Ionicons name="add-circle" size={24} color={item.trim() ? COLORS.text : COLORS.border} />
          <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: item.trim() ? COLORS.text : COLORS.textMuted }}>
            Add
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export type GoodsBack = { idx: number; returned_qty: number; remark: string };

/** On the return: how much of each thing that went out came back. */
export function GoodsBackChecker({
  out,
  back,
  onChange,
  disabled,
}: {
  out: VehicleGoodsOut[];
  back: Record<number, GoodsBack>;
  onChange: (back: Record<number, GoodsBack>) => void;
  disabled?: boolean;
}) {
  return (
    <View style={{ gap: spacing.sm }}>
      {out.map((g) => {
        const b = back[g.idx] ?? { idx: g.idx, returned_qty: g.comes_back ? g.qty : 0, remark: '' };
        const short = Boolean(g.comes_back) && b.returned_qty < g.qty;
        const set = (patch: Partial<GoodsBack>) => onChange({ ...back, [g.idx]: { ...b, ...patch } });
        return (
          <View key={g.idx} style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Ionicons
                name={g.comes_back ? (short ? 'alert-circle' : 'checkmark-circle') : 'cube-outline'}
                size={20}
                color={g.comes_back ? (short ? COLORS.danger : COLORS.success) : COLORS.textSecondary}
              />
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.text }}>
                  {g.item} - went out {g.qty} {g.uom}
                </Text>
                <Text style={{ fontSize: fontSize.xs, color: COLORS.textMuted }}>
                  {g.comes_back ? 'Should come back' : 'Delivered or used - enter anything that came back'}
                </Text>
              </View>
              <TouchableOpacity disabled={disabled} hitSlop={8} onPress={() => set({ returned_qty: Math.max(0, b.returned_qty - 1) })}>
                <Ionicons name="remove-circle-outline" size={24} color={COLORS.text} />
              </TouchableOpacity>
              <Text style={{ minWidth: 36, textAlign: 'center', fontFamily: fontFamily.semiBold, fontSize: fontSize.md, color: COLORS.text }}>
                {b.returned_qty}
              </Text>
              <TouchableOpacity disabled={disabled} hitSlop={8} onPress={() => set({ returned_qty: b.returned_qty + 1 })}>
                <Ionicons name="add-circle-outline" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>
            {short ? (
              <TextInput
                value={b.remark}
                onChangeText={(t) => set({ remark: t })}
                placeholder="Where is it? (e.g. left at the workshop)"
                placeholderTextColor={COLORS.textMuted}
                editable={!disabled}
                style={input}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

/** The goods_back payload for every line that went out (defaults included). */
export function goodsBackPayload(out: VehicleGoodsOut[], back: Record<number, GoodsBack>): GoodsBack[] {
  return out.map((g) => back[g.idx] ?? { idx: g.idx, returned_qty: g.comes_back ? g.qty : 0, remark: '' });
}
