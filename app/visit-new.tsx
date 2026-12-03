import { useState } from 'react';
import { View, Text, StyleSheet, Pressable, Platform } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Screen } from '@/src/core/ui/Screen';
import { Alert } from '@/src/core/ui/Card';
import { Button } from '@/src/core/ui/Button';
import { LabeledInput } from '@/src/core/ui/LabeledInput';
import { Segmented } from '@/src/core/ui/Segmented';
import { useHostBookVisit } from '@/lib/hooks/useMyVisits';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { toFrappeDateTime } from '@/lib/utils/date';
import { COLORS, spacing, borderRadius, fontFamily, fontSize } from '@/src/core/theme';

/**
 * Schedule a visit - a host books a visitor to see themselves. The visit is
 * approved already (they are the host), the gate finds it by the code the
 * visitor gets by SMS, and the guard checks them in without waiting.
 */

type Transport = 'On Foot' | 'Vehicle' | 'Motor Bike';
const TRANSPORT: { value: Transport; label: string }[] = [
  { value: 'On Foot', label: 'On foot' },
  { value: 'Vehicle', label: 'Vehicle' },
  { value: 'Motor Bike', label: 'Motorbike' },
];

function nextHalfHour(): Date {
  const d = new Date();
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  return d;
}

export default function VisitNewScreen() {
  const book = useHostBookVisit();
  const feedback = useFeedback();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [when, setWhen] = useState<Date>(nextHalfHour);
  const [picker, setPicker] = useState<null | 'date' | 'time'>(null);
  const [purpose, setPurpose] = useState('');
  const [organization, setOrganization] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [transport, setTransport] = useState<Transport>('On Foot');
  const [plate, setPlate] = useState('');
  const [colour, setColour] = useState('');

  function onPick(event: DateTimePickerEvent, d?: Date) {
    if (Platform.OS === 'android') setPicker(null);
    if (event.type === 'dismissed' || !d) return;
    setWhen(d);
    if (Platform.OS === 'android' && picker === 'date') setPicker('time');
  }

  async function onSubmit() {
    if (!name.trim()) return feedback.warning("Enter the visitor's name");
    if (!phone.trim()) return feedback.warning("Enter the visitor's phone - their visit code goes to it");
    if (when.getTime() < Date.now() - 5 * 60 * 1000) return feedback.warning('Choose a time from now on');
    try {
      const r = await book.mutateAsync({
        visitor_name: name.trim(),
        phone: phone.trim(),
        scheduled_time: toFrappeDateTime(when),
        purpose: purpose.trim() || undefined,
        organization: organization.trim() || undefined,
        id_number: idNumber.trim() || undefined,
        transport,
        plate: transport === 'On Foot' ? undefined : plate.trim() || undefined,
        colour: transport === 'On Foot' ? undefined : colour.trim() || undefined,
      });
      feedback.success(`${r.customer_name} is booked - they'll get their visit code by SMS`);
      router.back();
    } catch (e) {
      feedback.error(e instanceof Error ? e.message : 'Could not book the visit');
    }
  }

  return (
    <Screen title="Schedule a visit">
      <Alert tone="info">
        The visit is approved straight away. Your visitor gets a code by SMS to show at the gate.
      </Alert>
      <View style={{ height: spacing.md }} />
      <LabeledInput label="Visitor's name *" value={name} onChangeText={setName} placeholder="Full name" />
      <LabeledInput
        label="Visitor's phone *"
        value={phone}
        onChangeText={setPhone}
        placeholder="07XX XXX XXX"
        keyboardType="phone-pad"
      />

      <Text style={s.label}>Date and time *</Text>
      <Pressable style={s.when} onPress={() => setPicker('date')}>
        <Ionicons name="calendar-outline" size={18} color={COLORS.textMuted} />
        <Text style={s.whenText}>{when.toLocaleString()}</Text>
        <Ionicons name="chevron-down" size={16} color={COLORS.textMuted} />
      </Pressable>
      {picker ? (
        <DateTimePicker
          value={when}
          mode={Platform.OS === 'ios' ? 'datetime' : picker}
          minimumDate={new Date()}
          is24Hour
          onChange={onPick}
        />
      ) : null}

      <LabeledInput
        label="Purpose"
        value={purpose}
        onChangeText={setPurpose}
        placeholder="e.g. Supplier meeting"
        multiline
      />
      <LabeledInput label="Company / organisation" value={organization} onChangeText={setOrganization} />
      <LabeledInput label="ID number (optional)" value={idNumber} onChangeText={setIdNumber} />

      <Text style={s.label}>Coming by</Text>
      <Segmented value={transport} options={TRANSPORT} onChange={setTransport} />
      {transport !== 'On Foot' ? (
        <View style={{ marginTop: spacing.md }}>
          <LabeledInput label="Number plate" value={plate} onChangeText={setPlate} autoCapitalize="characters" />
          <LabeledInput label="Vehicle colour" value={colour} onChangeText={setColour} />
        </View>
      ) : null}

      <Button
        label="Book visit"
        iconLeft="checkmark-circle-outline"
        loading={book.isPending}
        onPress={onSubmit}
        style={{ marginTop: spacing.lg }}
      />
    </Screen>
  );
}

const s = StyleSheet.create({
  label: {
    fontFamily: fontFamily.medium,
    fontSize: fontSize.xs,
    color: COLORS.textSecondary,
    marginTop: spacing.md,
    marginBottom: 6,
  },
  when: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
    backgroundColor: COLORS.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    marginBottom: spacing.md,
  },
  whenText: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSize.md, color: COLORS.text },
});
