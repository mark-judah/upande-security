import { useEffect, useRef, useState } from 'react';
import { FarmPicker } from '@/components/gate/FarmPicker';
import { StaffInsideBatch } from '@/components/gate/StaffInsideBatch';
import { useGateFarm } from '@/lib/hooks/useGateFarm';
import { View, Text, Platform, Keyboard, Pressable, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { router } from 'expo-router';
import { useForm } from 'react-hook-form';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore } from '@/lib/stores/authStore';
import { HeaderSelectors } from '@/components/gate/HeaderSelectors';
import { SearchBar } from '@/components/gate/SearchBar';
import { FoundResultCard } from '@/components/gate/FoundResultCard';
import { NoAppointmentCard } from '@/components/gate/NoAppointmentCard';
import { VisitorForm } from '@/components/gate/VisitorForm';
import { WalkInSection } from '@/components/gate/WalkInSection';
import { ActionButtons } from '@/components/gate/ActionButtons';
import { IssueVisitorBadge } from '@/components/gate/IssueVisitorBadge';
import { canCheckInFrom, type WorkflowState } from '@/constants/workflowStates';
import { StaffCheckInPanel } from '@/components/gate/StaffCheckInPanel';
import { DispatchGatePanel } from '@/components/gate/DispatchGatePanel';
import { VehicleGatePanel } from '@/components/gate/VehicleGatePanel';
import { ReceivingGatePanel } from '@/components/gate/ReceivingGatePanel';
import { CustomerBookingForm } from '@/components/gate/CustomerBookingForm';
import { ContractorForm } from '@/components/gate/ContractorForm';
import { Loader } from '@/components/ui/Loader';
import { Screen } from '@/src/core/ui/Screen';
import { Alert as InfoAlert } from '@/src/core/ui/Card';
import {
  emptyVisitorForm,
  type VisitorFormValues,
} from '@/components/gate/visitorFormValues';
import { fetchVisitorHistory } from '@/lib/api/visitors';
import { OTHER_VISIT, VISITOR } from '@/constants/visitorTypes';
import { useQuery } from '@tanstack/react-query';
import { useVisitorSearch } from '@/lib/hooks/useVisitorSearch';
import { useContractorSearch } from '@/lib/hooks/useContractorSearch';
import { useAppointmentWorkflowState } from '@/lib/hooks/useAppointmentWorkflowState';
import { useCheckIn } from '@/lib/hooks/useCheckIn';
import { api } from '@/lib/services/api';
import type { ContractorPersonnelInput, SaveVisitPeopleAndItemsInput, ServiceProvider, VisitCarriedItem } from '@/lib/services/api';
import { ProviderPeople, ProviderResults } from '@/components/gate/ProviderResults';
import { PersonnelList, newPersonnelDraft, type PersonnelDraft } from '@/components/gate/PersonnelList';
import {
  PassengersItemsSection,
  PASSENGER_TRANSPORT_MODES,
  itemDraftsFrom,
  passengerDraftsFrom,
  toItemPayload,
  toPassengerPayload,
  type ItemDraft,
  type PassengerDraft,
} from '@/components/gate/PassengersItemsSection';
import { useFeedback } from '@/lib/hooks/useFeedback';
import { useFeatureFlag, useFeatureFlagOn } from '@/lib/hooks/useSessionInfo';
import { GatePicker } from '@/components/gate/GatePicker';
import { ContractorBadgeScanPanel } from '@/components/gate/ContractorBadgeScanPanel';
import { VisitorBadgeScanPanel } from '@/components/gate/VisitorBadgeScanPanel';
import { ContractorBadgeIssuer } from '@/components/gate/ContractorBadgeIssuer';
import { useGateStore } from '@/lib/stores/gateStore';
import { toFrappeDateTime, fmtDateTime } from '@/lib/utils/date';
import { CHECK_IN_TYPE_LABELS, CheckInType } from '@/constants/checkInTypes';
import { VISITOR_BADGE_ENABLED } from '@/constants/featureFlags';
import type {
  VisitorAppointmentSearchResult,
  VisitorHistoryResult,
  ContractorSearchResult,
} from '@/lib/api/types';
import { COLORS, fontFamily, fontSize, spacing, borderRadius } from '@/src/core/theme';

// Bump manually with each release.
const APP_VERSION = '1.0.0';
const APP_NAME = 'Upande Security';

// Not cryptographic - just needs to be unique enough per walk-in form-fill
// to make a retried create_walk_in_notify call recognizable as "the same
// attempt" server-side. See walkInIdempotencyKeyRef below.
function generateIdempotencyKey(): string {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export default function GateTab() {
  const userEmail = useAuthStore((s) => s.user?.email ?? '');
  const [selectedType, setSelectedType] = useState<CheckInType>(CheckInType.Visitor);
  // Other Visits (service providers, mechanics...) run the visitor flow -
  // search, walk-in, host approval, check-in - plus a kind of visit.
  const isOtherVisit = selectedType === CheckInType.Other;
  const isVisitorFlow = selectedType === CheckInType.Visitor || isOtherVisit;
  const otherVisitTypesQuery = useQuery({
    queryKey: ['other-visit-types'],
    queryFn: () => api.listOtherVisitTypes(),
    enabled: isOtherVisit,
    staleTime: 10 * 60 * 1000,
  });
  const otherVisitTypes = (otherVisitTypesQuery.data ?? []).map((t) => t.name);
  const [searchQuery, setSearchQuery] = useState('');

  const [visitorResult, setVisitorResult] =
    useState<VisitorAppointmentSearchResult | null>(null);
  const [showVisitorResult, setShowVisitorResult] = useState(false);
  const [selectedAppointment, setSelectedAppointment] =
    useState<VisitorAppointmentSearchResult | null>(null);
  const [isWalkIn, setIsWalkIn] = useState(false);
  const [revisitInfo, setRevisitInfo] = useState<VisitorHistoryResult | null>(null);
  // Other Visit: providers found for the search, and the one picked.
  const [providerResults, setProviderResults] = useState<ServiceProvider[] | null>(null);
  const [provider, setProvider] = useState<ServiceProvider | null>(null);
  // Other Visit: the rest of the provider's team (the form's person leads).
  const [otherPersonnel, setOtherPersonnel] = useState<PersonnelDraft[]>([]);
  // Which identity fields to hard-lock, captured ONCE at the moment of a
  // match (onProceed / onRegisterAsWalkIn) - never re-derived from the
  // live form value. Deriving "locked" from "does this field currently
  // have a value" was the bug: the moment a guard typed into an
  // originally-blank locked field (e.g. Phone, when the matched source
  // never collected one), that keystroke itself made the value non-empty,
  // which immediately re-locked the field after a single character.
  const [lockedFields, setLockedFields] = useState<{ name?: boolean; id?: boolean; phone?: boolean }>({});
  // One idempotency key per walk-in form-fill, generated when the form
  // opens (onRegisterAsWalkIn) and resent unchanged on every retry of
  // onNotifyWalkIn - a ref, not state, because onNotifyWalkIn needs to
  // read/write it synchronously within the same call, not wait on a
  // re-render. Cleared (set back to null) on success and whenever the
  // walk-in form is abandoned, so the NEXT walk-in always gets a fresh one.
  const walkInIdempotencyKeyRef = useRef<string | null>(null);
  // Guards the background fetchVisitorHistory() call below against a race
  // with a second, later onManualSearch() call: search_visitor_appointment
  // resolving fast re-enables the search bar (isPending only tracks that
  // mutation, not this trailing history lookup), so a guard can search a
  // completely different person before this one's history check finishes.
  // Each invocation stamps its own id here; a response only gets applied if
  // it's still the most recent search when it lands, otherwise a stale
  // history match would silently lock the WRONG (currently-displayed)
  // person's Name/Phone to whoever this earlier search was actually for.
  const searchRequestIdRef = useRef(0);

  const [contractorResult, setContractorResult] = useState<ContractorSearchResult | null>(null);

  // Which gate the guard is physically at — visitor/contractor entry-gate
  // picker is scoped to this (the guard's own farm), not the appointment's
  // farm, matching check_in_visitor.py's own custom_farmunit stamping.
  const [visitorEntryGate, setVisitorEntryGate] = useState<string | null>(null);
  const ownFarm = useGateFarm().farm;
  // Per-instance feature flags — hide the corresponding chip/panel entirely
  // (not just disable) when an instance doesn't want that feature.
  const contractorCheckinEnabled = useFeatureFlag('feature_contractor_checkin');
  // The Dispatch screen also takes farm transfers and purchase returns.
  const dispatchFlag = useFeatureFlag('feature_gate_dispatch');
  const transfersFlag = useFeatureFlagOn('feature_farm_transfers');
  const returnsFlag = useFeatureFlagOn('feature_purchase_returns');
  const gateDispatchEnabled = dispatchFlag || transfersFlag || returnsFlag;
  const gateReceivingEnabled = useFeatureFlag('feature_gate_receiving');
  const vehicleGateEnabled = useFeatureFlag('feature_vehicle_gate_tracking');
  const visitorBadgesEnabled = useFeatureFlag('feature_visitor_badges');
  const passengerNamesEnabled = useFeatureFlag('feature_passenger_names');
  const carriedItemsEnabled = useFeatureFlag('feature_carried_items');
  const staffCheckinEnabled = useFeatureFlag('feature_staff_checkin');
  const approvalRequired = useFeatureFlag('feature_visitor_approval_workflow');
  // Per kind of visit, under the master switch: Other Visits, Contractors and
  // Customers can each skip the host (booked Open: badge, then check in).
  const approvalOtherVisits = useFeatureFlag('feature_approval_other_visits');
  const approvalContractors = useFeatureFlag('feature_approval_contractors');
  const approvalCustomers = useFeatureFlag('feature_approval_customers');
  const approvalFor = (visitorType?: string | null): boolean => {
    if (!approvalRequired) return false;
    if (visitorType === OTHER_VISIT) return approvalOtherVisits;
    if (visitorType === 'Contractor') return approvalContractors;
    if (visitorType === 'Customer') return approvalCustomers;
    return true;
  };
  const hostReceiptEnabled = useFeatureFlag('feature_host_receipt_confirmation');
  const hiddenCheckInTypes: CheckInType[] = [
    ...(staffCheckinEnabled ? [] : [CheckInType.Staff]),
    ...(contractorCheckinEnabled ? [] : [CheckInType.Contractor]),
    ...(gateDispatchEnabled ? [] : [CheckInType.Dispatch]),
    ...(gateReceivingEnabled ? [] : [CheckInType.Receiving]),
    ...(vehicleGateEnabled ? [] : [CheckInType.Vehicle]),
  ];

  // A flag switched off mid-session (session info refetched) hides its chip;
  // drop back to Visitor rather than leave that panel open with no chip.
  const selectedTypeHidden = hiddenCheckInTypes.includes(selectedType);
  useEffect(() => {
    if (selectedTypeHidden) setSelectedType(CheckInType.Visitor);
  }, [selectedTypeHidden]);

  const feedback = useFeedback();

  // A document scanned with the Scan button opens the Dispatch check, which
  // then reads the scan (DispatchGatePanel consumes pendingScannedDispatch).
  const pendingScannedDispatchDoc = useGateStore((s) => s.pendingScannedDispatch);
  useEffect(() => {
    if (pendingScannedDispatchDoc && gateDispatchEnabled) setSelectedType(CheckInType.Dispatch);
  }, [pendingScannedDispatchDoc, gateDispatchEnabled]);
  const pendingScannedIdCard = useGateStore((s) => s.pendingScannedIdCard);
  const setPendingScannedIdCard = useGateStore((s) => s.setPendingScannedIdCard);
  const setScanIdContext = useGateStore((s) => s.setScanIdContext);
  const pendingScannedIdForSearch = useGateStore((s) => s.pendingScannedIdForSearch);
  // The last card scanned from the search bar, so "Register as walk-in"
  // after a miss can fill in its name too, not only the ID searched for.
  const scannedForSearchRef = useRef<{ idNumber: string; name?: string } | null>(null);
  const setPendingScannedIdForSearch = useGateStore((s) => s.setPendingScannedIdForSearch);

  const form = useForm<VisitorFormValues>({ defaultValues: emptyVisitorForm });
  const {
    control,
    formState: { errors },
    setValue,
    watch,
    reset,
    getValues,
  } = form;
  const watchTransport = watch('custom_mode_of_transport');
  const watchHostId = watch('custom_meet_with');
  const watchHostName = watch('host_name');
  const watchCustomerName = watch('customer_name');

  // Passenger names + carried items for the visitor currently on the form.
  // hadSavedBelongings: the server already holds some for this visit, so an
  // emptied list still has to be sent (to clear it) rather than skipped.
  const [passengerDrafts, setPassengerDrafts] = useState<PassengerDraft[]>([]);
  const [itemDrafts, setItemDrafts] = useState<ItemDraft[]>([]);
  const [hadSavedBelongings, setHadSavedBelongings] = useState(false);
  const showPassengerNames = passengerNamesEnabled && PASSENGER_TRANSPORT_MODES.includes(watchTransport);

  const visitorSearch = useVisitorSearch();
  const contractorSearch = useContractorSearch();
  const workflowQuery = useAppointmentWorkflowState(selectedAppointment?.name ?? null);
  const checkIn = useCheckIn();
  const [vehicleBusy, setVehicleBusy] = useState(false);

  const loading =
    visitorSearch.isPending ||
    contractorSearch.isPending ||
    checkIn.isPending ||
    vehicleBusy;

  function clearForm() {
    setSearchQuery('');
    setVisitorResult(null);
    setShowVisitorResult(false);
    setSelectedAppointment(null);
    setIsWalkIn(false);
    setRevisitInfo(null);
    setContractorResult(null);
    setVisitorEntryGate(null);
    setProviderResults(null);
    setProvider(null);
    setOtherPersonnel([]);
    walkInIdempotencyKeyRef.current = null;
    reset(emptyVisitorForm);
    resetBelongings();
    Keyboard.dismiss();
  }

  function resetBelongings() {
    setPassengerDrafts([]);
    setItemDrafts([]);
    setHadSavedBelongings(false);
  }

  // Prefill from whatever is already saved for this visit (e.g. a walk-in
  // reopened from search). Best-effort - an empty form is a fine fallback.
  async function loadBelongings(appointment: string) {
    if (!passengerNamesEnabled && !carriedItemsEnabled) return;
    try {
      const saved = await api.getVisitPeopleAndItems(appointment);
      setPassengerDrafts(passengerDraftsFrom(saved.passengers));
      setItemDrafts(itemDraftsFrom(saved.items));
      setHadSavedBelongings(saved.passengers.length > 0 || saved.items.length > 0);
    } catch {
      // keep the form empty
    }
  }

  // Send passengers / items for an appointment. Skipped when there is
  // nothing to record and nothing saved before. Throws on failure.
  async function saveBelongings(appointment: string) {
    const passengers = showPassengerNames ? toPassengerPayload(passengerDrafts) : [];
    const items = toItemPayload(itemDrafts);
    if (!passengers.length && !items.length && !hadSavedBelongings) return;
    const input: SaveVisitPeopleAndItemsInput = { appointment };
    if (passengerNamesEnabled) input.passengers = passengers;
    if (carriedItemsEnabled) input.items = items;
    if (!input.passengers && !input.items) return;
    await api.saveVisitPeopleAndItems(input);
    setHadSavedBelongings(true);
  }

  function onTypeSelect(t: CheckInType) {
    setSelectedType(t);
    clearForm();
  }

  async function onManualSearch(queryOverride?: string) {
    // queryOverride lets a scan result search immediately without waiting
    // on setSearchQuery's state update to land first (React state updates
    // aren't synchronous, so reading searchQuery right after setting it in
    // the same tick could still see the old value).
    const q = (queryOverride ?? searchQuery).trim();
    if (!q) {
      feedback.warning('Please enter a search query');
      return;
    }
    searchRequestIdRef.current += 1;
    const requestId = searchRequestIdRef.current;
    setVisitorResult(null);
    setShowVisitorResult(false);
    setSelectedAppointment(null);
    setContractorResult(null);
    // Unconditionally clear the walk-in/revisit-lock state too, same as
    // selectedAppointment above — otherwise a fresh search for a DIFFERENT
    // person that doesn't itself find a history match leaves the previous
    // person's revisitInfo (and therefore their locked, uneditable Name/
    // Phone) sitting in the still-open walk-in panel, letting the new
    // visitor's actual check-in get saved under the old person's identity
    // with no way for the guard to correct it.
    setIsWalkIn(false);
    setRevisitInfo(null);
    setLockedFields({});
    setVisitorEntryGate(null);
    setProviderResults(null);
    setProvider(null);
    resetBelongings();

    try {
      // Other Visit: search the service provider, not the person. A visit
      // code (all digits) still finds an already-booked visit below.
      if (isOtherVisit && !/^\d{4,8}$/.test(q)) {
        const list = await api.searchServiceProviders(q);
        if (searchRequestIdRef.current === requestId) setProviderResults(list);
        return;
      }
      if (isVisitorFlow) {
        const result = await visitorSearch.mutateAsync(q);
        setVisitorResult(result);
        setShowVisitorResult(true);
        if (!result.has_appointment) {
          // No appointment today — check whether they've visited before so
          // we can skip re-typing their details for a walk-in registration.
          const history = await fetchVisitorHistory(q);
          if (history.found && searchRequestIdRef.current === requestId) {
            onRegisterAsWalkIn(history);
          }
        }
      } else if (selectedType === CheckInType.Contractor) {
        const result = await contractorSearch.mutateAsync(q);
        setContractorResult(result);
      }
    } catch (e) {
      feedback.error(e instanceof Error ? e.message : 'Search failed');
    }
  }

  function onProceed(result: VisitorAppointmentSearchResult) {
    setSelectedAppointment(result);
    setIsWalkIn(false);
    resetBelongings();
    if (result.name) loadBelongings(result.name);
    // Only lock on a genuinely unique match (ID number or the appointment's
    // own doc name). A name/phone LIKE match ('other') can easily be the
    // wrong person - names aren't unique ("Peter A" vs "Peter B") - so
    // those fields stay editable in case the guard needs to correct them.
    const uniqueMatch = result.matched_by === 'id' || result.matched_by === 'appointment';
    setLockedFields({
      name: uniqueMatch && !!result.visitor_name,
      id: uniqueMatch && !!result.id_no,
      phone: uniqueMatch && !!result.phone_number,
    });
    reset({
      customer_name: result.visitor_name ?? '',
      id_ref: result.id_no ?? '',
      customer_phone_number: result.phone_number ?? '',
      customer_organization: result.organization ?? '',
      custom_mode_of_transport: result.transport_mode ?? 'On Foot',
      custom_vehicles_number_plate: result.vehicle_reg_no ?? '',
      custom_vehicles_colour: result.vehicle_color ?? '',
      custom_number_of_passengers: undefined,
      custom_meet_with: result.host_id ?? '',
      host_name: result.host_name ?? '',
      customer_details: result.purpose ?? '',
    });
  }

  // A provider picked from the Other Visit search (or a new one typed in):
  // open the registration with it filled in. A new provider is kept on this
  // visit only - never added to Supplier.
  function onPickProvider(p: ServiceProvider) {
    setProviderResults(null);
    onRegisterAsWalkIn();
    setProvider(p);
    setOtherPersonnel([]);
    // onRegisterAsWalkIn may put the search text in Name - it was the provider.
    setValue('customer_name', '');
    setValue('customer_organization', p.provider);
    if (p.other_visit_type) setValue('custom_other_visit_type', p.other_visit_type);
  }

  function onRegisterAsWalkIn(history?: VisitorHistoryResult) {
    setIsWalkIn(true);
    resetBelongings();
    setSelectedAppointment(null);
    setShowVisitorResult(false);
    walkInIdempotencyKeyRef.current = generateIdempotencyKey();
    if (history?.found) {
      setRevisitInfo(history);
      // fetchVisitorHistory's own lookups are always ID-keyed, so an
      // undefined matched_by (the normal case for that path) is treated as
      // safe. Only an explicit 'other' - a name/phone match passed through
      // from the FoundResultCard "different visit" path above - withholds
      // the lock, since that's the one route where "found" doesn't mean
      // "the same, uniquely-identified person".
      const uniqueMatch = history.matched_by !== 'other';
      setLockedFields({
        name: uniqueMatch && !!history.visitor_name,
        id: uniqueMatch && !!history.id_no,
        phone: uniqueMatch && !!history.phone_number,
      });
      reset({
        // Never fall back to the raw search query here - it's whatever the
        // guard typed to find this person (often their ID number or phone,
        // both all-digit), and history.visitor_name should always be
        // populated for a real match anyway. Falling back to the query
        // used to put a literal ID number into the locked Name field.
        customer_name: history.visitor_name ?? '',
        id_ref: history.id_no ?? '',
        customer_phone_number: history.phone_number ?? '',
        customer_organization: history.organization ?? '',
        custom_other_visit_type: history.other_visit_type ?? '',
        custom_mode_of_transport: history.transport_mode ?? 'On Foot',
        custom_vehicles_number_plate: history.vehicle_reg_no ?? '',
        custom_vehicles_colour: history.vehicle_color ?? '',
        custom_number_of_passengers: undefined,
        custom_meet_with: history.host_id ?? '',
        host_name: history.host_name ?? '',
        customer_details: history.purpose ?? '',
      });
    } else {
      setRevisitInfo(null);
      setLockedFields({});
      // Only prefill Name from the search query when it actually looks like
      // a name (no digits) - the search bar also matches on ID number and
      // phone, both all-digit, and no real name has numbers in it. Blindly
      // reusing the query put a raw ID/phone straight into the Name field.
      const queryLooksLikeName = searchQuery.trim().length > 0 && !/\d/.test(searchQuery.trim());
      // A search started from an ID scan: the card's name and ID carry over,
      // as long as the guard hasn't since typed a different query.
      const scanned = scannedForSearchRef.current;
      const fromScan = scanned && scanned.idNumber === searchQuery.trim() ? scanned : null;
      reset({
        ...emptyVisitorForm,
        customer_name: fromScan?.name ?? (queryLooksLikeName ? searchQuery.trim() : ''),
        id_ref: fromScan?.idNumber ?? '',
      });
    }
  }

  async function onNotifyHost() {
    if (!selectedAppointment?.name) return;
    setVehicleBusy(true);
    try {
      await api.notifyHost(selectedAppointment.name);
      feedback.success('Host notified — waiting for approval');
      workflowQuery.refetch();
    } catch (e) {
      feedback.error(e instanceof Error ? e.message : 'Failed to notify host');
    } finally {
      setVehicleBusy(false);
    }
  }

  async function onVisitorCheckIn() {
    if (!selectedAppointment?.name) return;
    const values = getValues();
    try {
      await saveBelongings(selectedAppointment.name);
    } catch (e) {
      feedback.error('Passengers / items not saved — ' + (e instanceof Error ? e.message : String(e)));
      return;
    }
    await checkIn.mutateAsync({
      name: selectedAppointment.name,
      custom_mode_of_transport: values.custom_mode_of_transport,
      custom_vehicles_number_plate: values.custom_vehicles_number_plate,
      custom_vehicles_colour: values.custom_vehicles_colour,
      organization: values.customer_organization,
      // The typed count; with passenger names on, saveBelongings sets it.
      passengers: passengerNamesEnabled ? undefined : values.custom_number_of_passengers,
      entry_gate: visitorEntryGate ?? undefined,
    });
    workflowQuery.refetch();
  }

  async function onNotifyWalkIn() {
    const values = getValues();
    if (!values.customer_name?.trim()) {
      feedback.warning('Full name is required');
      return;
    }
    if (!values.customer_phone_number?.trim()) {
      feedback.warning('Phone is required');
      return;
    }
    if (!values.custom_meet_with) {
      feedback.warning('Please select a host');
      return;
    }
    if (isOtherVisit && !values.custom_other_visit_type) {
      feedback.warning('Pick the kind of visit');
      return;
    }
    if (isOtherVisit && !values.customer_organization?.trim()) {
      feedback.warning('Enter the service provider - search for it above, or type it in');
      return;
    }
    const phone = values.customer_phone_number.trim();
    // Lazily generated here too, in case this ever gets called without
    // having gone through onRegisterAsWalkIn first — never send the
    // request with no key at all.
    if (!walkInIdempotencyKeyRef.current) {
      walkInIdempotencyKeyRef.current = generateIdempotencyKey();
    }
    const idempotencyKey = walkInIdempotencyKeyRef.current;
    setVehicleBusy(true);
    try {
      const result = await api.createWalkInAndNotify({
        customer_name: values.customer_name.trim(),
        id_number: values.id_ref?.trim() || undefined,
        phone,
        host: values.custom_meet_with,
        purpose: values.customer_details,
        transport: values.custom_mode_of_transport,
        plate: values.custom_vehicles_number_plate,
        colour: values.custom_vehicles_colour,
        organization: values.customer_organization,
        visitor_type: isOtherVisit ? OTHER_VISIT : VISITOR,
        other_visit_type: isOtherVisit ? values.custom_other_visit_type : undefined,
        // Other Visit team: the person on the form leads, then everyone listed.
        personnel: isOtherVisit
          ? [
              {
                full_name: values.customer_name.trim(),
                id_number: values.id_ref?.trim() ?? '',
                is_team_leader: true,
              },
              ...otherPersonnel
                .filter((r) => r.full_name.trim())
                .map((r) => ({ full_name: r.full_name.trim(), id_number: r.id_number.trim(), is_team_leader: false })),
            ]
          : undefined,
        passengers: showPassengerNames
          ? toPassengerPayload(passengerDrafts).length
          : values.custom_number_of_passengers,
        scheduled_time: toFrappeDateTime(),
        idempotency_key: idempotencyKey,
      });
      // Success — this attempt is done, the NEXT walk-in (for anyone) must
      // get its own fresh key rather than ever reusing this one.
      walkInIdempotencyKeyRef.current = null;
      setOtherPersonnel([]);
      try {
        await saveBelongings(result.name);
      } catch (e) {
        // The visit itself exists; the guard can fix the lists before CHECK IN.
        feedback.warning('Host notified, but passengers / items were not saved — ' + (e instanceof Error ? e.message : String(e)));
      }
      // Collapse the walk-in form and let ActionButtons handle the rest via polling
      setSelectedAppointment({
        has_appointment: true,
        name: result.name,
        visitor_name: values.customer_name.trim(),
        phone_number: phone,
        host_name: watchHostName || '',
        purpose: values.customer_details || '',
      });
      setIsWalkIn(false);
      feedback.success(
        result.approval_required === false
          ? 'Registered — issue the badge, then check them in'
          : 'Host notified — waiting for approval',
      );
    } catch (e) {
      // Deliberately leave walkInIdempotencyKeyRef untouched on error — a
      // retry of this same attempt (same guard, same form, tapping SAVE
      // again) must resend the same key so the server can recognize it,
      // in case this failure was just the response getting lost after the
      // create actually went through.
      feedback.error(e instanceof Error ? e.message : 'Failed to notify host');
    } finally {
      setVehicleBusy(false);
    }
  }

  async function onContractorNotify(input: {
    host?: string;
    plate?: string;
    passengers?: number;
    transportMode: string;
    scopeOfWork?: string;
    purpose?: string;
    expectedExit?: string;
    personnel?: ContractorPersonnelInput[];
    items?: VisitCarriedItem[];
  }) {
    if (!contractorResult) return;
    setVehicleBusy(true);
    try {
      const result = await api.createContractorNotify({
        // custom_contractor_ref is a Link to Supplier — contract_name is now
        // the real Contract docname (see ContractorSearchResult), not the
        // Supplier's own name, so this must use supplier_id instead.
        contractor_ref: contractorResult.supplier_id ?? undefined,
        contractor_name: contractorResult.contractor_name ?? undefined,
        host: input.host,
        plate: input.plate,
        passengers: input.passengers,
        transport_mode: input.transportMode,
        scope_of_work: input.scopeOfWork,
        purpose: input.purpose,
        expected_exit: input.expectedExit,
        personnel: input.personnel,
      });
      if (carriedItemsEnabled && input.items?.length) {
        try {
          await api.saveVisitPeopleAndItems({ appointment: result.name, items: input.items });
        } catch (e) {
          feedback.warning('Host notified, but registered personal items were not saved — ' + (e instanceof Error ? e.message : String(e)));
        }
      }
      // Collapse the contractor form and hand off to the shared ActionButtons,
      // which polls the workflow and surfaces CHECK IN once the host approves.
      setSelectedAppointment({
        has_appointment: true,
        name: result.name,
        visitor_name: contractorResult.contractor_name ?? '',
        host_name: result.host_id,
      } as VisitorAppointmentSearchResult);
      setContractorResult(null);
      feedback.success(
        result.approval_required === false
          ? 'Registered — issue the badges, then check them in'
          : 'Host notified — waiting for approval',
      );
    } catch (e) {
      feedback.error(e instanceof Error ? e.message : 'Failed to notify host');
    } finally {
      setVehicleBusy(false);
    }
  }

  async function onContractorCheckIn() {
    if (!selectedAppointment?.name) return;
    // Plate / transport were stored at notify time — send only the name so the
    // server preserves them rather than overwriting with blanks.
    await checkIn.mutateAsync({
      name: selectedAppointment.name,
      entry_gate: visitorEntryGate ?? undefined,
    });
    workflowQuery.refetch();
  }

  useEffect(() => {
    if (pendingScannedIdCard) {
      const { name, idNumber } = pendingScannedIdCard;
      setPendingScannedIdCard(null);
      if (name) setValue('customer_name', name);
      if (idNumber) setValue('id_ref', idNumber);
      if (idNumber && !name) {
        // Older ID cards: the number reads, the name line does not (lib/mrz/engine.ts).
        feedback.success('ID number scanned — type the name');
      } else if (name || idNumber) {
        feedback.success('Scanned — please confirm details');
      } else {
        feedback.warning('Could not read the ID card — enter details manually');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingScannedIdCard]);

  useEffect(() => {
    if (!pendingScannedIdForSearch) return;
    const { idNumber, name } = pendingScannedIdForSearch;
    setPendingScannedIdForSearch(null);
    scannedForSearchRef.current = idNumber ? { idNumber, name } : null;
    if (!idNumber) {
      // A name-only read (no MRZ, or "enter manually") isn't useful here -
      // the ID number is what a search actually matches on. Name alone
      // would just repeat whatever the guard already typed, or nothing.
      feedback.warning('Could not read an ID number - type it in below instead');
      return;
    }
    setSearchQuery(idNumber);
    onManualSearch(idNumber);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingScannedIdForSearch]);

  return (
    <Screen title="Gate" scroll={false} contentPadded={false} avoidKeyboard={false}>
      <KeyboardAwareScrollView
        style={s.scroll}
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        enableOnAndroid
        extraScrollHeight={Platform.OS === 'ios' ? 20 : 60}
        enableAutomaticScroll
        showsVerticalScrollIndicator={false}
      >
        <View style={s.card}>
          <FarmPicker />

          {/* One button for every badge: visitor or contractor, in or out or
              back to stock. The QR says which kind; the panels below show the
              result (and nothing until then), whichever tab is open. */}
          <TouchableOpacity
            onPress={() => router.push('/scan?intent=gateBadge')}
            activeOpacity={0.8}
            accessibilityRole="button"
            style={s.scanBadge}
          >
            <Ionicons name="qr-code-outline" size={18} color={COLORS.primary} />
            <Text style={s.scanBadgeText}>Scan</Text>
            <Text style={s.scanBadgeHint}>badge, dispatch, transfer or return</Text>
          </TouchableOpacity>
          <VisitorBadgeScanPanel />
          <ContractorBadgeScanPanel />

          <HeaderSelectors
            selected={selectedType}
            onSelect={onTypeSelect}
            hiddenTypes={hiddenCheckInTypes}
          />

          {isVisitorFlow ||
          selectedType === CheckInType.Contractor ? (
            <SearchBar
              value={searchQuery}
              placeholder={
                isOtherVisit
                  ? 'Search service provider (or visit code)'
                  : `Search ${CHECK_IN_TYPE_LABELS[selectedType]} (ID/Name)`
              }
              onChangeText={setSearchQuery}
              // Explicit no-arg call - onManualSearch now takes an optional
              // override param for the scan-to-search path below, and
              // TextInput/Pressable both call onSubmit with an event
              // object that must never flow into that param.
              onSubmit={() => onManualSearch()}
              disabled={loading}
            />
          ) : null}

          {isVisitorFlow ? (
            <TouchableOpacity
              onPress={() => {
                setScanIdContext('search');
                router.push('/scan-id');
              }}
              disabled={loading}
              activeOpacity={0.7}
              accessibilityRole="button"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                marginTop: -spacing.xs,
                marginBottom: spacing.sm,
                paddingVertical: 8,
              }}
            >
              <Ionicons name="scan-outline" size={16} color={COLORS.primary} />
              <Text style={{ color: COLORS.primary, fontWeight: '600', fontSize: fontSize.sm, marginLeft: 6 }}>
                Or scan their ID instead of typing
              </Text>
            </TouchableOpacity>
          ) : null}

          {isVisitorFlow && showVisitorResult && visitorResult ? (
            visitorResult.has_appointment ? (
              <FoundResultCard
                result={visitorResult}
                onProceed={() => onProceed(visitorResult)}
                onRegisterAsWalkIn={() =>
                  // "Different visit? Register as new walk-in" — this person
                  // is already known (we just found their scheduled
                  // appointment right here), so treat it exactly like a
                  // revisit-history match: prefill + lock identity from the
                  // data already on hand, no extra lookup needed. Previously
                  // this called onRegisterAsWalkIn with no history at all,
                  // silently wiping Name/ID/Phone back to blank for a
                  // visitor we'd just identified seconds earlier.
                  onRegisterAsWalkIn({
                    found: true,
                    visitor_name: visitorResult.visitor_name,
                    phone_number: visitorResult.phone_number,
                    id_no: visitorResult.id_no,
                    organization: visitorResult.organization,
                    host_id: visitorResult.host_id,
                    host_name: visitorResult.host_name,
                    purpose: visitorResult.purpose,
                    transport_mode: visitorResult.transport_mode,
                    vehicle_reg_no: visitorResult.vehicle_reg_no,
                    vehicle_color: visitorResult.vehicle_color,
                    matched_by: visitorResult.matched_by,
                  })
                }
              />
            ) : (
              <NoAppointmentCard onRegisterAsWalkIn={onRegisterAsWalkIn} />
            )
          ) : null}

          {isOtherVisit && providerResults ? (
            <ProviderResults query={searchQuery} results={providerResults} onPick={onPickProvider} />
          ) : null}

          {selectedType === CheckInType.Staff ? <StaffCheckInPanel /> : null}
          {selectedType === CheckInType.Staff ? <StaffInsideBatch /> : null}

          {selectedType === CheckInType.Dispatch ? <DispatchGatePanel /> : null}

          {selectedType === CheckInType.Vehicle ? <VehicleGatePanel /> : null}

          {selectedType === CheckInType.Receiving ? <ReceivingGatePanel /> : null}

          {selectedType === CheckInType.Customer ? <CustomerBookingForm /> : null}

          {selectedType === CheckInType.Contractor && contractorResult ? (
            <ContractorForm
              result={contractorResult}
              onNotify={onContractorNotify}
              busy={vehicleBusy}
              showItems={carriedItemsEnabled}
              needsApproval={approvalFor('Contractor')}
            />
          ) : null}

          {selectedType === CheckInType.Contractor && selectedAppointment ? (
            <View style={s.appointmentSection}>
              <GatePicker
                farm={ownFarm}
                value={visitorEntryGate}
                onChange={setVisitorEntryGate}
                label="Entry Gate"
              />
              {/* Book -> host approves -> issue badges -> check in. Not before the
                  host has approved, and not after check-in (they have them then). */}
              {selectedAppointment.name &&
              workflowQuery.data &&
              !workflowQuery.data.custom_check_in_time &&
              canCheckInFrom((workflowQuery.data.workflow_state as WorkflowState) ?? 'Open', approvalFor('Contractor')) ? (
                <ContractorBadgeIssuer appointment={selectedAppointment.name} />
              ) : null}
              <ActionButtons
                approvalRequired={approvalFor('Contractor')}
                appointment={workflowQuery.data}
                loading={workflowQuery.isLoading}
                onNotifyHost={() => {}}
                onCheckIn={onContractorCheckIn}
                busy={checkIn.isPending || vehicleBusy}
              />
            </View>
          ) : null}

          {isWalkIn ? (
            <WalkInSection
              onClose={() => {
                setIsWalkIn(false);
                setRevisitInfo(null);
                setLockedFields({});
                setVisitorEntryGate(null);
                walkInIdempotencyKeyRef.current = null;
                reset(emptyVisitorForm);
                resetBelongings();
              }}
              onSave={onNotifyWalkIn}
              saving={vehicleBusy}
              needsApproval={approvalFor(isOtherVisit ? OTHER_VISIT : VISITOR)}
            >
              {revisitInfo?.found ? (
                <InfoAlert tone="info">
                  Welcome back! Details filled in from their last visit
                  {revisitInfo.last_visit_date
                    ? ` on ${fmtDateTime(revisitInfo.last_visit_date)}`
                    : ''}
                  . Please confirm the transport / vehicle details below.
                </InfoAlert>
              ) : null}
              {isOtherVisit && provider ? (
                <>
                  <InfoAlert tone="info">
                    Service provider: {provider.provider}
                    {provider.source === 'supplier'
                      ? ' (supplier)'
                      : provider.people.length
                        ? ' (from earlier visits)'
                        : ' (new — kept on this visit only)'}
                  </InfoAlert>
                  <ProviderPeople
                    people={provider.people}
                    onPick={(person) => {
                      // First pick fills the team leader (the form); the rest
                      // join the personnel list below.
                      if (!getValues('customer_name')?.trim()) {
                        setValue('customer_name', person.name);
                        setValue('customer_phone_number', person.phone);
                        setValue('id_ref', person.id_number);
                        return;
                      }
                      const taken = (n: string) => n.trim().toLowerCase() === person.name.trim().toLowerCase();
                      if (taken(getValues('customer_name') ?? '') || otherPersonnel.some((r) => taken(r.full_name))) return;
                      setOtherPersonnel((rows) => [...rows, newPersonnelDraft(person.name, person.id_number)]);
                    }}
                  />
                </>
              ) : null}
              <VisitorForm
                control={control}
                errors={errors}
                setValue={(f, v) => setValue(f, v as never)}
                watchTransport={watchTransport}
                watchHostId={watchHostId}
                watchHostName={watchHostName}
                organizationLabel={isOtherVisit ? 'Service provider' : undefined}
                onScanId={() => {
                  // Explicit, not relying on the store's default - a
                  // search-bar scan elsewhere in the same session could
                  // otherwise leave this at 'search'.
                  setScanIdContext('walkin');
                  router.push('/scan-id');
                }}
                lockedFields={lockedFields}
                hidePassengerCount={passengerNamesEnabled}
                otherVisitTypes={isOtherVisit ? otherVisitTypes : undefined}
              />
              {isOtherVisit ? (
                <PersonnelList rows={otherPersonnel} onChange={setOtherPersonnel} disabled={vehicleBusy} />
              ) : null}
              <PassengersItemsSection
                visitorName={watchCustomerName ?? ''}
                showPassengers={showPassengerNames}
                showItems={carriedItemsEnabled}
                passengers={passengerDrafts}
                onPassengersChange={setPassengerDrafts}
                items={itemDrafts}
                onItemsChange={setItemDrafts}
                busy={vehicleBusy}
              />
              <GatePicker
                farm={ownFarm}
                value={visitorEntryGate}
                onChange={setVisitorEntryGate}
                label="Entry Gate"
              />
            </WalkInSection>
          ) : null}

          {isVisitorFlow && selectedAppointment && !isWalkIn ? (() => {
            const wf = workflowQuery.data;
            // The loaded visit's own kind decides (a customer booking found by
            // a visitor search follows the customer rule), else the screen's.
            const visitApproval = approvalFor(
              (wf as { custom_visitor_type?: string | null } | undefined)?.custom_visitor_type ||
                (isOtherVisit ? OTHER_VISIT : VISITOR),
            );
            const visitorState: WorkflowState | null = wf
              ? wf.custom_check_out_time
                ? 'Visitor Checked Out'
                : wf.custom_check_in_time
                  ? 'Visitor Checked In'
                  : ((wf.workflow_state as WorkflowState) ?? 'Open')
              : null;
            // Badge issuance only makes sense once the visit is approved and
            // ready to check in (or already past that point) — not while
            // still waiting on the host to approve.
            const showBadgePanel =
              VISITOR_BADGE_ENABLED &&
              visitorBadgesEnabled &&
              visitorState != null &&
              (canCheckInFrom(visitorState, visitApproval) ||
                visitorState === 'Visitor Checked In' ||
                visitorState === 'Visitor Checked Out');
            const hasBadge = Boolean(wf?.custom_visitor_badge_number);
            // New-app-only enforcement: a badge must be issued before the
            // guard can check the visitor in. This is purely a client-side
            // gate — check_in_visitor itself is unchanged, so guards still
            // on an older build are completely unaffected. Gated behind
            // VISITOR_BADGE_ENABLED (constants/featureFlags.ts) and the
            // per-instance feature_visitor_badges flag — an instance with
            // badges off entirely has no way to issue one, so it can't also
            // require one to check in.
            const checkInBlockedReason =
              VISITOR_BADGE_ENABLED &&
              visitorBadgesEnabled &&
              visitorState &&
              canCheckInFrom(visitorState, visitApproval) &&
              !hasBadge
                ? 'Issue a visitor badge before checking them in.'
                : undefined;

            return (
              <View style={s.appointmentSection}>
                <VisitorForm
                  control={control}
                  errors={errors}
                  setValue={(f, v) => setValue(f, v as never)}
                  watchTransport={watchTransport}
                  watchHostId={watchHostId}
                  watchHostName={watchHostName}
                  lockedFields={lockedFields}
                  hidePassengerCount={passengerNamesEnabled}
                />
                <PassengersItemsSection
                  visitorName={watchCustomerName ?? ''}
                  showPassengers={showPassengerNames}
                  showItems={carriedItemsEnabled}
                  passengers={passengerDrafts}
                  onPassengersChange={setPassengerDrafts}
                  items={itemDrafts}
                  onItemsChange={setItemDrafts}
                  busy={vehicleBusy || checkIn.isPending}
                />
                <GatePicker
                  farm={ownFarm}
                  value={visitorEntryGate}
                  onChange={setVisitorEntryGate}
                  label="Entry Gate"
                />
                {showBadgePanel && selectedAppointment.name ? (
                  <IssueVisitorBadge
                    appointmentName={selectedAppointment.name}
                    currentBadge={wf?.custom_visitor_badge_number ?? undefined}
                    hostReceivedAt={hostReceiptEnabled ? wf?.custom_host_received_time : undefined}
                  />
                ) : null}
                <ActionButtons
                  approvalRequired={visitApproval}
                  appointment={workflowQuery.data}
                  loading={workflowQuery.isLoading}
                  onNotifyHost={onNotifyHost}
                  onCheckIn={onVisitorCheckIn}
                  busy={checkIn.isPending || vehicleBusy}
                  checkInBlockedReason={checkInBlockedReason}
                />
              </View>
            );
          })() : null}

        </View>

        {selectedType === CheckInType.Contractor && !contractorResult && !loading ? (
          <View style={s.contractorHint}>
            <Ionicons name="search-outline" size={28} color={COLORS.border} />
            <Text style={s.contractorHintText}>
              Search for contractor by contract name or ID
            </Text>
          </View>
        ) : null}
      </KeyboardAwareScrollView>

      {loading ? <Loader /> : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bgMuted },
  scanBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
    backgroundColor: COLORS.surface,
  },
  scanBadgeText: { fontFamily: fontFamily.semiBold, fontSize: fontSize.sm, color: COLORS.primary },
  scanBadgeHint: { flex: 1, fontFamily: fontFamily.regular, fontSize: fontSize.xs, color: COLORS.textMuted, textAlign: 'right' },
  infoBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: COLORS.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
    gap: spacing.sm - 4,
  },
  infoAppName: {
    fontSize: fontSize.sm,
    fontFamily: fontFamily.bold,
    color: COLORS.text,
  },
  infoDot: { fontSize: fontSize.sm, color: COLORS.textMuted },
  infoEmail: {
    fontSize: fontSize.xs + 1,
    color: COLORS.textSecondary,
    fontFamily: fontFamily.regular,
    flex: 1,
  },
  versionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: 2,
    paddingHorizontal: spacing.sm - 2,
    borderRadius: borderRadius.sm,
    backgroundColor: COLORS.bgMuted,
  },
  versionChipDisabled: { opacity: 0.6 },
  versionText: {
    fontSize: fontSize.xs,
    color: COLORS.textMuted,
    fontFamily: fontFamily.semiBold,
  },
  scroll: { flex: 1 },
  content: { padding: spacing.md, paddingBottom: 60 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  appointmentSection: { marginTop: spacing.sm },
  contractorHint: { padding: spacing.lg, alignItems: 'center' },
  contractorHintText: {
    color: COLORS.textMuted,
    fontFamily: fontFamily.regular,
    marginTop: spacing.sm - 2,
    fontSize: fontSize.xs + 1,
  },
});
