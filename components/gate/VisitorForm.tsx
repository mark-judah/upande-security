import { View, Text, TouchableOpacity } from 'react-native';
import { Controller, Control, FieldErrors } from 'react-hook-form';
import { Ionicons } from '@expo/vector-icons';
import { FormInput } from '@/components/forms/FormInput';
import { FormSelect } from '@/components/forms/FormSelect';
import { HostSearchField } from '@/components/forms/HostSearchField';
import { PurposeField } from '@/components/forms/PurposeField';
import { formatKenyanPlate } from '@/lib/utils/plate';
import { TRANSPORT_MODES } from '@/constants/transportModes';
import { otherVisitIcon } from '@/constants/visitorTypes';
import { COLORS, spacing, borderRadius, fontFamily, fontSize } from '@/src/core/theme';
import type { VisitorFormValues } from './visitorFormValues';

type Props = {
  control: Control<VisitorFormValues>;
  errors: FieldErrors<VisitorFormValues>;
  setValue: (field: keyof VisitorFormValues, value: string | number | undefined) => void;
  watchTransport: string;
  watchHostId: string;
  watchHostName: string;
  onScanId?: () => void;
  // Per-field lock, captured ONCE by the caller at the moment of a match
  // (today's scheduled appointment via onProceed, or a past verified visit
  // via onRegisterAsWalkIn's history match) — never re-derived here from
  // the live form value. A field only locks if the matched source actually
  // had a value for it: a source record with a blank field (e.g. a
  // Customer-type history match, which never collects phone) leaves that
  // one field editable so the guard can type it in, same as if nothing had
  // matched. Everything else (transport, plate, passengers, purpose, host)
  // stays editable regardless.
  lockedFields?: { name?: boolean; id?: boolean; phone?: boolean };
  // True when passenger names are recorded (feature_passenger_names) - the
  // count then comes from the names, so the free-typed count is hidden.
  hidePassengerCount?: boolean;
  // Other Visits only: the kinds to pick from (Service Provider, Mechanic...,
  // the site's Other Visit Type list). Counted by kind in the security report.
  otherVisitTypes?: string[];
  /** Label for the organisation field - "Service provider" on Other Visits. */
  organizationLabel?: string;
};

export function VisitorForm({
  control,
  errors,
  setValue,
  watchTransport,
  watchHostId,
  watchHostName,
  onScanId,
  lockedFields,
  hidePassengerCount,
  otherVisitTypes,
  organizationLabel,
}: Props) {
  // Only Vehicle keeps the full plate + colour + passengers group - a
  // Motorcycle has no colour/passengers worth capturing, just the plate,
  // same as Taxi.
  const showFullVehicleFields = watchTransport === 'Vehicle';
  const showPlateOnly = watchTransport === 'Taxi' || watchTransport === 'Motorcycle';
  const showPlateField = showFullVehicleFields || showPlateOnly;

  return (
    <View>
      {onScanId ? (
        <TouchableOpacity
          onPress={onScanId}
          activeOpacity={0.8}
          accessibilityRole="button"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: COLORS.primary,
            borderRadius: borderRadius.md,
            paddingVertical: spacing.md,
            marginBottom: spacing.md,
          }}
        >
          <Ionicons name="card-outline" size={18} color={COLORS.textOnPrimary} />
          <Text style={{ color: COLORS.textOnPrimary, fontFamily: fontFamily.semiBold, marginLeft: spacing.sm, fontSize: fontSize.sm }}>
            SCAN ID CARD
          </Text>
        </TouchableOpacity>
      ) : null}

      <Controller
        control={control}
        name="customer_name"
        render={({ field: { onChange, value, onBlur } }) => {
          const locked = !!lockedFields?.name;
          return (
            <FormInput
              label={locked ? 'Full Name (verified — locked)' : 'Full Name'}
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              autoCapitalize="words"
              editable={!locked}
              style={locked ? s.lockedInput : undefined}
              error={errors.customer_name?.message}
            />
          );
        }}
      />

      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <Controller
            control={control}
            name="id_ref"
            render={({ field: { onChange, value, onBlur } }) => {
              const locked = !!lockedFields?.id;
              return (
                <FormInput
                  label={locked ? 'ID / Ref (verified — locked)' : 'ID / Ref'}
                  value={value ?? ''}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  editable={!locked}
                  style={locked ? s.lockedInput : undefined}
                  error={errors.id_ref?.message}
                />
              );
            }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Controller
            control={control}
            name="customer_phone_number"
            render={({ field: { onChange, value, onBlur } }) => {
              const locked = !!lockedFields?.phone;
              return (
                <FormInput
                  label={locked ? 'Phone (verified — locked)' : 'Phone'}
                  value={value ?? ''}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  keyboardType="phone-pad"
                  editable={!locked}
                  style={locked ? s.lockedInput : undefined}
                  error={errors.customer_phone_number?.message}
                />
              );
            }}
          />
        </View>
      </View>

      {otherVisitTypes ? (
        <Controller
          control={control}
          name="custom_other_visit_type"
          render={({ field: { onChange, value } }) => (
            <FormSelect
              label="Kind of Visit"
              title="Kind of visit"
              value={value ?? ''}
              options={otherVisitTypes}
              onChange={onChange}
              iconFor={otherVisitIcon}
              error={errors.custom_other_visit_type?.message}
            />
          )}
        />
      ) : null}

      <Controller
        control={control}
        name="customer_organization"
        render={({ field: { onChange, value, onBlur } }) => (
          <FormInput
            label={organizationLabel ?? 'Company / Organisation'}
            value={value ?? ''}
            onChangeText={onChange}
            onBlur={onBlur}
            autoCapitalize="words"
            error={errors.customer_organization?.message}
          />
        )}
      />

      <Controller
        control={control}
        name="custom_mode_of_transport"
        render={({ field: { onChange, value } }) => (
          <FormSelect
            label="Mode of Transport"
            value={value ?? 'On Foot'}
            options={TRANSPORT_MODES}
            onChange={onChange}
            error={errors.custom_mode_of_transport?.message}
          />
        )}
      />

      {showPlateField ? (
        <Controller
          control={control}
          name="custom_vehicles_number_plate"
          render={({ field: { onChange, value, onBlur } }) => (
            <FormInput
              label="Number Plate"
              placeholder="e.g. KAA 001A"
              value={value ?? ''}
              onChangeText={onChange}
              onBlur={() => {
                // Rewrite to NTSA's canonical "KAA 001A" spacing once the
                // guard finishes typing, whatever they typed it as (no
                // space, a dash, lowercase) — reformatting on every
                // keystroke instead would fight the cursor mid-entry.
                onChange(formatKenyanPlate(value ?? ''));
                onBlur();
              }}
              autoCapitalize="characters"
              error={errors.custom_vehicles_number_plate?.message}
            />
          )}
        />
      ) : null}

      {showFullVehicleFields ? (
        <>
          <Controller
            control={control}
            name="custom_vehicles_colour"
            render={({ field: { onChange, value, onBlur } }) => (
              <FormInput
                label="Vehicle Colour"
                value={value ?? ''}
                onChangeText={onChange}
                onBlur={onBlur}
                error={errors.custom_vehicles_colour?.message}
              />
            )}
          />
          {hidePassengerCount ? null : (
            <Controller
              control={control}
              name="custom_number_of_passengers"
              render={({ field: { onChange, value, onBlur } }) => (
                <FormInput
                  label="Number of Passengers (excl. driver)"
                  value={value != null ? String(value) : ''}
                  onChangeText={(t) => onChange(t ? parseInt(t, 10) || 0 : undefined)}
                  onBlur={onBlur}
                  keyboardType="number-pad"
                  error={errors.custom_number_of_passengers?.message}
                />
              )}
            />
          )}
        </>
      ) : null}

      <HostSearchField
        selectedHostId={watchHostId || null}
        selectedHostName={watchHostName || null}
        onSelect={(id, name) => {
          setValue('custom_meet_with', id);
          setValue('host_name', name);
        }}
        onClear={() => {
          setValue('custom_meet_with', '');
          setValue('host_name', '');
        }}
        error={errors.custom_meet_with?.message}
      />

      <Controller
        control={control}
        name="customer_details"
        render={({ field: { onChange, value, onBlur } }) => (
          <PurposeField value={value ?? ''} onChange={onChange} onBlur={onBlur} />
        )}
      />
    </View>
  );
}

const s = {
  // Visually mirrors the disabled state — editable={false} already makes
  // this functionally read-only, this just makes it look the part.
  lockedInput: {
    backgroundColor: COLORS.bgMuted,
    color: COLORS.textMuted,
  },
} as const;
