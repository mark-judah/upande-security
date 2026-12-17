import client from '@/lib/api/client';

/**
 * Single network surface for the upande_security mobile app.
 *
 * Every method on the exported `api` object maps 1:1 to a Server Script verb
 * deployed on the Frappe instance — see `frappe/scripts/*.py` and
 * `frappe/server_scripts.json` for the server-side source of truth.
 *
 * Soft-fail contract: server scripts return `frappe.response["message"]`,
 * with `{ error: "..." }` on validation/business failure (HTTP 200). The
 * `call<T>` wrapper below promotes that to a thrown error so callers see one
 * consistent failure path.
 *
 * Convention: client method names use lowerCamelCase; server api_method
 * names use snake_case. The mapping is in the path passed to `call`.
 */

async function call<T>(method: string, body: object = {}): Promise<T> {
  const res = await client.post<{ message: T }>(`/api/method/${method}`, body);
  const msg = res.data.message as unknown as { error?: string } | T;
  if (
    msg &&
    typeof msg === 'object' &&
    'error' in msg &&
    (msg as { error?: string }).error
  ) {
    throw new Error((msg as { error: string }).error);
  }
  // A 2xx response with no `message` field at all means the server didn't
  // actually return the shape every verb is supposed to produce — an
  // unhandled exception that fell through without setting
  // frappe.response["message"], a maintenance/redeploy page served at 200,
  // etc. Silently resolving to undefined here just moves the crash
  // downstream to whatever field a caller reads off it next (e.g.
  // `result.found`) with a much more confusing error. Fail loudly here
  // instead, at the one place that actually knows what happened.
  if (msg === undefined || msg === null) {
    throw new Error('Server returned an unexpected empty response for ' + method);
  }
  return res.data.message;
}

// --- Types ---

// --- Occurrence Book & shift handover (api/occurrence_book.py) ---
export type ObEntry = {
  name: string;
  ob_number: number;
  entry_time: string;
  category: string;
  details: string;
  farm: string;
  post: string;
  guard_name: string;
  photo: string;
  incident: string;
  correction_of: string;
  handover: string;
};
export type ObList = { farm: string | null; categories?: string[]; entries: ObEntry[] };
export type HandoverItem = {
  item: string;
  expected_qty: number;
  qty: number;
  condition: 'Good' | 'Needs Attention' | 'Missing';
  received?: boolean;
  remark: string;
};
export type HandoverSearchHit = {
  user: string;
  name: string;
  ref: string;
  designation: string;
  farm: string;
  same_farm: boolean;
};
export type HandoverSummary = {
  visitors_inside: { name: string; visitor: string }[];
  still_inside: number;
  vehicles_inside: string[];
  incidents: { name: string; what: string; severity: string; status: string }[];
  checkpoint_scans: number;
  ob_entries: number;
};
export type Handover = {
  name: string;
  status: 'Pending' | 'Accepted' | 'Disputed' | 'Cancelled';
  farm: string;
  post: string;
  handed_over_at: string | null;
  responded_at: string | null;
  outgoing_name: string;
  incoming_name: string;
  notes: string;
  summary: string;
  response_note: string;
  /** 'Security Head': a head handing their duty to the next head. */
  handover_type?: 'Post' | 'Security Head';
  farms?: string[];
  items?: HandoverItem[];
  summary_data?: HandoverSummary | HeadHandoverSummary | null;
  shift_start?: string | null;
  shift_end?: string | null;
};
export type HeadHandoverSummary = {
  farms: {
    farm: string;
    visitors_inside: number;
    still_inside: number;
    open_incidents: number;
    pending_handovers: number;
    disputed_handovers: number;
  }[];
  farms_covered: number;
  open_incidents: { name: string; farm: string; what: string; severity: string; status: string }[];
};
export type HeadCandidate = { user: string; name: string; shared: number; farms: string };
export type HeadHandoverPrep = {
  farms: string[];
  since: string;
  equipment: { item: string; expected_qty: number }[];
  summary: HeadHandoverSummary;
  candidates: HeadCandidate[];
  pending: Handover | null;
};
export function isHeadSummary(x: HandoverSummary | HeadHandoverSummary | null | undefined): x is HeadHandoverSummary {
  return Boolean(x && 'farms_covered' in x);
}
export type HandoverCandidate = { user: string; name: string; shift: string; post: string; starts: string; same_post: boolean };
export type HandoverPrep = {
  farm: string;
  post: string;
  shift: string | null;
  shift_start: string;
  shift_end: string | null;
  equipment: { item: string; expected_qty: number }[];
  summary: HandoverSummary;
  entries: ObEntry[];
  candidates: HandoverCandidate[];
  /** Gates to suggest when the server knows no post (not on the roster). */
  post_options?: string[];
  pending: Handover | null;
};

// --- CCTV (Command Center > CCTV) ---
// Who may watch is set per user in the ERP (CCTV Viewer); the server decides
// every camera and every stream, the app only shows what it is given.
export type CctvAccess =
  | { enabled: false }
  | { enabled: true; live: boolean; playback: boolean; playback_max_hours: number };
export type CctvCamera = {
  name: string;
  camera_name: string | null;
  farm: string | null;
  zone: string | null;
  gate: string | null;
  role: string | null;
  status: string | null;
  last_frame_time: string | null;
};
// A short-lived pass for one stream from the site's media gateway.
export type CctvStreamTicket = {
  token: string;
  path: string;
  whep_url: string;
  hls_url: string;
  expires_in: number;
  start?: string;
  end?: string;
};

export type SecurityHeadContact = {
  name: string;
  phone: string;
  company: string;
  farm: string;
};

// Per-instance feature flags — this app now deploys to multiple separate
// client instances, and not every instance wants every feature. Server-
// resolved in get_session_info.py (backed by a per-site config doctype);
// all keys are booleans that default `true` server-side. Treat a missing
// key (or a missing `features` object entirely, e.g. a stale cached
// session from before this shipped) as `true` client-side too — fail open,
// never let a stale session silently blank out a feature nobody actually
// turned off.
export type SecurityFeatureFlags = {
  feature_visitor_approval_workflow: boolean;
  /** Per kind, under feature_visitor_approval_workflow: off = booked Open,
   *  badge and check-in straight away. Absent on older servers (= on). */
  feature_approval_other_visits?: boolean;
  feature_approval_contractors?: boolean;
  feature_approval_customers?: boolean;
  feature_contractor_checkin: boolean;
  feature_sos_alert: boolean;
  feature_patrol_geofence_alerts: boolean;
  feature_watchlist: boolean;
  feature_asset_scanning: boolean;
  feature_checkpoint_scanning: boolean;
  feature_pipeline_trace: boolean;
  /** Off by default. Staff sign-in shows Permanent/Casual and asks for a
   *  department - driven by get_employee's pick_department, not read here. */
  feature_staff_categories?: boolean;
  /** Off by default. Vehicle task pick, driver and mileage - driven by the
   *  vehicle search returning `tasks`, not read here. */
  feature_vehicle_trip_details?: boolean;
  /** Off by default. Command Center > Correct Gate Records. */
  feature_gate_record_corrections?: boolean;
  /** Occurrence Book & shift handover; absent on servers without it. */
  feature_occurrence_book?: boolean;
  feature_gate_dispatch: boolean;
  /** Off by default. Farm-to-farm transfers and purchase returns, scanned
   *  on the Dispatch screen (upande_security.api.gate_goods_movement). */
  feature_farm_transfers?: boolean;
  feature_purchase_returns?: boolean;
  feature_gate_receiving: boolean;
  feature_vehicle_stickers: boolean;
  feature_visitor_badges: boolean;
  feature_supplier_badges: boolean;
  feature_command_center: boolean;
  feature_security_alerts: boolean;
  feature_visitor_sms_otp: boolean;
  feature_vehicle_gate_tracking: boolean;
  feature_staff_checkin: boolean;
  feature_taxi_driver_checkout: boolean;
  feature_gate_temp_exit: boolean;
  feature_host_receipt_confirmation: boolean;
  feature_passenger_names: boolean;
  feature_carried_items: boolean;
};

// Passenger names + carried items for one visit (upande_security
// api/gate_belongings.py). Gated by feature_passenger_names /
// feature_carried_items; both lists come back empty when a flag is off.
export type VisitPassenger = {
  name?: string;
  full_name: string;
  id_number?: string;
  phone?: string;
};

export type CarriedItemExitStatus =
  | 'Inside'
  | 'Left with owner'
  | 'Not seen leaving'
  | 'Left with document'
  // Contractor materials for the job: used up on site, never checked at exit.
  | 'Used on site';

export type VisitCarriedItem = {
  name?: string;
  carried_by: string;
  item: string;
  qty?: number;
  serial_notes?: string;
  /** 'Personal item' | 'Tool / Equipment' | 'Materials for the job'; the last
   *  is used up on site (exit status 'Used on site', no exit check). */
  item_kind?: string;
  exit_status?: CarriedItemExitStatus;
  exit_time?: string | null;
  exit_checked_by?: string | null;
};

export type VisitPeopleAndItems = {
  appointment: string;
  visitor_name: string;
  checked_out: boolean;
  passengers: VisitPassenger[];
  items: VisitCarriedItem[];
  // Everyone an item may be assigned to: visitor, passengers, contractor personnel.
  people: string[];
};

export type SaveVisitPeopleAndItemsInput = {
  appointment: string;
  // Leave a list out to keep what is already saved for it.
  passengers?: VisitPassenger[];
  items?: VisitCarriedItem[];
};

export type CheckOutItemsResult = {
  appointment: string;
  not_seen_leaving: string[];
};

// Items a staff member brought in, on their staff gate record (Staff Gate
// Movement or Attendance). carried_by is always the staff member.
export type StaffItems = {
  record: string;
  employee_name: string;
  checked_out: boolean;
  items: VisitCarriedItem[];
};

export type CheckOutStaffItemsResult = {
  record: string;
  not_seen_leaving: string[];
};

// Contractor badges (upande_security.api.contractor_badge): a pool card
// assigned to one crew member per job, scanned at any gate of the company.
export type ContractorBadgeInfo = {
  badge: string;
  badge_number: number;
  company: string;
  holder_name: string;
  holder_id_number?: string;
  contractor?: string | null;
  contractor_name?: string | null;
  valid_until: string;
};

/** An item leaving that was not registered on the way in, with its proof. */
export type ExitExtraItem = {
  item: string;
  qty?: number;
  supporting_document?: string;
  supporting_document_file?: string;
};

export type ContractorBadgeScan =
  | (ContractorBadgeInfo & {
      accepted: true;
      direction: 'Entry' | 'Exit';
      movement: string;
      farm: string;
      /** On an exit: the holder's registered items still inside (newer servers). */
      items?: VisitCarriedItem[];
    })
  | { accepted: false; error: string };

// Visitors going on to other farms of the company on one badge
// (upande_security.api.visitor_route): each gate of a booked farm scans the
// visitor badge; the visit is checked out once, at the last gate.
export type VisitorRouteStop = { farm: string; date: string; time_in: string; time_out: string; remarks: string };

export type VisitorRoute = {
  badge: string;
  badge_number: number;
  badge_farm: string;
  appointment: string;
  visitor: string;
  phone?: string | null;
  host?: string | null;
  home_farm: string;
  route: VisitorRouteStop[];
  /** Booked farms not entered yet. */
  remaining: string[];
  /** Every booked farm, the booking farm first. */
  farms: string[];
};

export type VisitorBadgeScan =
  | (VisitorRoute & { accepted: true; direction: 'Entry' | 'Exit'; movement: string; farm: string })
  | { accepted: true; direction: 'Returned'; badge: string; badge_number: number; farm: string }
  | { accepted: false; error: string };

export type VisitorFinalExit =
  | (VisitorRoute & {
      accepted: true;
      direction: 'Final Exit';
      farm: string;
      visit_checked_out: boolean;
      badge_status: string;
      /** Set when the badge was collected away from its own farm. */
      return_badge_to: string | null;
    })
  | { accepted: false; error: string };

export type ContractorVisitBadges = {
  crew: { full_name: string; id_number?: string; is_team_leader?: number }[];
  badges: ContractorBadgeInfo[];
  valid_until: string;
  // The company keeps a contractor badge pool: every crew member needs a
  // badge before the visit can be checked in.
  required?: boolean;
  available?: number;
};

export type IssueBadgesToCrewResult = {
  issued: { holder_name: string; badge_number: number }[];
  still_needed: number;
};

export type GuardLocation = {
  rostered: { farm: string; gate: string | null } | null;
  change: { name: string; farm: string; gate: string; reason: string; started_at: string } | null;
  farm: string | null;
  gate: string | null;
  source: 'roster' | 'change' | 'record' | null;
};

// ---------------------------------------------------------------------------
// My Visitors - a host's own visits (upande_security.api.visit_review)
// ---------------------------------------------------------------------------
export type ServiceProviderPerson = { name: string; phone: string; id_number: string };

export type ServiceProvider = {
  provider: string;
  /** "supplier": on the Supplier list; "previous": keyed in on an earlier visit. */
  source: 'supplier' | 'previous';
  supplier?: string | null;
  /** Kind of their last Other Visit, to preselect. */
  other_visit_type?: string | null;
  /** People they sent before, newest first. */
  people: ServiceProviderPerson[];
  last_visit?: string | null;
};

export type MyVisit = {
  name: string;
  customer_name: string;
  customer_phone_number?: string | null;
  customer_organization?: string | null;
  custom_visitor_type?: string | null;
  scheduled_time?: string | null;
  customer_details?: string | null;
  workflow_state: string;
  custom_check_in_time?: string | null;
  custom_check_out_time?: string | null;
  custom_mode_of_transport?: string | null;
  custom_vehicles_number_plate?: string | null;
  creation?: string;
  /** Workflow actions the host may take now (waiting list only). */
  actions?: string[];
};

export type MyVisitsResult = {
  is_host: boolean;
  employee?: string;
  employee_name?: string;
  /** False when the login lacks the workflow role (Visit Approver) needed to
   *  approve - the screen then says who to ask instead of offering buttons. */
  can_review?: boolean;
  waiting: MyVisit[];
  upcoming: MyVisit[];
};

export type ReviewVisitInput = {
  name: string;
  action: string;
  /** Reschedule only: "YYYY-MM-DD HH:mm:ss" server (Nairobi) time. */
  scheduled_time?: string;
  /** Redirect to Another Host only: the new host's Employee ID. */
  new_host?: string;
  note?: string;
};

export type HostBookVisitInput = {
  visitor_name: string;
  phone: string;
  scheduled_time: string;
  purpose?: string;
  id_number?: string;
  organization?: string;
  transport?: string;
  plate?: string;
  colour?: string;
};

export type HostBookVisitResult = {
  name: string;
  customer_name: string;
  scheduled_time: string;
  workflow_state: string;
};

export type SessionInfo = {
  user: string;
  full_name: string;
  roles: string[];
  is_gate_guard: boolean;
  is_security_head: boolean;
  // Gates the mobile "Command Center" admin section (shift planning, full
  // incident list, sticker/badge approvals, Security Ops Settings).
  // Server-resolved in get_session_info.py: true for Security Head /
  // System Manager by role, OR anyone listed in Security Ops Settings'
  // command_center_extra_users allowlist. Never re-derive this from
  // `roles` client-side — the allowlist-membership case has no signal the
  // client can see on its own. Also now gated server-side by
  // feature_command_center — nothing extra needed client-side for that.
  has_command_center_access: boolean;
  // Optional: absent entirely on an older cached session predating this
  // field. See useFeatureFlag() in lib/hooks/useSessionInfo.ts for the
  // fail-open read pattern every caller should use instead of reading this
  // directly.
  features?: Partial<SecurityFeatureFlags>;
  /** Farm whose gate this login checks at (Employee, else Security Guard).
   * Absent on servers predating it - fall back to employee.custom_farm. */
  checking_farm?: string | null;
  /** Where this guard is posted: the roster, or an emergency location
   * change on top of it. Absent on servers predating it. */
  location?: GuardLocation | null;
  /** On-duty location between patrols. Absent on servers that can't store
   *  it apart from patrol work - the app then never starts it. */
  on_duty_tracking?: { enabled: boolean; interval_minutes: number } | null;
  /** Security Ops Settings > Visit Purposes; empty or absent = free text. */
  visit_purposes?: string[];
  employee:
    | {
        name?: string;
        employee_name?: string;
        department?: string;
        designation?: string;
        company?: string;
        custom_farm?: string;
      }
    | Record<string, never>;
};

export type VisitorSearchHit = {
  has_appointment: true;
  name: string;
  visitor_name: string;
  id_no: string;
  phone_number: string;
  organization: string;
  host_id: string;
  host_name: string;
  scheduled_time: string;
  purpose: string;
  transport_mode: string;
  vehicle_reg_no: string;
  vehicle_color: string;
  status: string;
  reporting_status: string;
};
export type VisitorSearchMiss = { has_appointment: false; query: string };
export type VisitorSearchResult = VisitorSearchHit | VisitorSearchMiss;

export type StaffSearchMatch = {
  employee_id: string;
  full_name: string;
  department: string;
  designation: string;
  company: string;
  default_shift: string;
  custom_farm: string;
  custom_employee_category: string;
};
export type StaffSearchResult = { matches: StaffSearchMatch[] };

// Loose shape returned by getTodayAttendance/listTodayStaffAttendance —
// callers (lib/api/attendance.ts) cast to the full Attendance type from
// lib/api/types.ts, same pattern as createStaffAttendance/submitStaffAttendance.
export type GateAttendanceRow = {
  name: string;
  employee: string;
  employee_name?: string;
  department?: string;
  in_time?: string;
  out_time?: string;
  status?: string;
  attendance_date?: string;
  custom_temp_exit_time?: string;
};

// Staff Vehicle Sticker scan — a durable badge assigned to one employee at a
// time (see search_staff_vehicle_sticker), scanned once to resolve straight
// to that employee instead of the guard typing a name/ID. Always resolves to
// at most one employee (a sticker has exactly one holder), unlike Supplier
// Badge's scan which can fan out to several open POs.
export type StaffStickerScanHit = StaffSearchMatch & {
  found: true;
  vehicle_type: string;
  plate_number: string;
  color: string;
  /** The sticker itself - sent back when someone other than the owner drives. */
  sticker?: string;
};
export type StaffStickerScanMiss = { found: false; error: string };
export type StaffStickerScanResult = StaffStickerScanHit | StaffStickerScanMiss;

export type ContractorVehicle = {
  number_plate: string;
  colour: string;
  vehicle_type: string;
};

export type ContractorProject = {
  name: string;
  project_name?: string;
  status?: string;
  is_active?: 'Yes' | 'No' | string;
  expected_end_date?: string;
};

export type ContractorContractResult = {
  // Real Contract docname (party_type=Supplier) — not the Supplier's own
  // name — may point at a lapsed/unsigned contract when has_active_contract
  // is false.
  contract_name: string | null;
  contractor_name: string | null;
  supplier_id: string | null;
  supplier_group?: string | null;
  // is_contractor = a Supplier matched (custom_is_contractor=1); their
  // standing identity, independent of contract status.
  is_contractor: boolean;
  // has_active_contract = the real gate-access decision: a Contract row
  // for this supplier with status=Active (ERPNext-computed from is_signed
  // + start_date/end_date).
  has_active_contract?: boolean;
  contract_status?: 'Unsigned' | 'Active' | 'Inactive' | 'Cancelled' | string;
  fulfilment_status?: string;
  contract_start?: string | null;
  contract_end?: string | null;
  project?: ContractorProject | null;
  contact_phone?: string;
  vehicles: ContractorVehicle[];
  error?: string;
};

export type ContractorCheckInInput = {
  appointment_name?: string;
  contractor_ref?: string;
  contractor_name?: string;
  phone?: string;
  company?: string;
  purpose?: string;
  transport_mode?: string;
  number_plate?: string;
  vehicle_color?: string;
  passengers?: number;
  entry_gate?: string;
};
export type ContractorCheckInResult = {
  success: boolean;
  appointment_name: string;
  check_in_time: string;
};
export type ContractorCheckOutResult = {
  success: boolean;
  appointment: string;
  check_out_time: string;
};

export type EmployeeHit = {
  name: string;
  employee_name: string;
  designation: string;
  department: string;
  status: string;
};

export type EmployeeFull = {
  name: string;
  employee_name: string;
  department: string;
  designation: string;
  company: string;
  default_shift: string;
  custom_farm: string;
  custom_employee_category: string;
  status: string;
};

export type DailySummaryRow = {
  name: string;
  customer_name: string;
  customer_phone_number: string;
  custom_meet_with: string;
  host_name: string;
  workflow_state: string;
  custom_reporting_status: string;
  custom_check_in_time: string;
  custom_check_out_time: string;
  scheduled_time: string;
  custom_mode_of_transport: string;
  custom_vehicles_number_plate: string;
  custom_vehicles_colour: string;
  custom_number_of_passengers: number;
  custom_visitor_type: 'Visitor' | 'Staff' | 'Contractor' | 'Customer' | 'Other Visit';
  custom_contractor_ref: string;
  custom_temp_exit_time: string;
  customer_details: string;
};

export type DailySummary = {
  date: string;
  total_checked_in: number;
  total_checked_out: number;
  still_inside: number;
  still_inside_list: DailySummaryRow[];
  all: DailySummaryRow[];
};

export type AppointmentDoc = {
  name: string;
  customer_name: string;
  customer_phone_number: string;
  customer_email: string;
  custom_meet_with: string;
  host_name: string;
  scheduled_time: string;
  customer_details: string;
  custom_mode_of_transport: string;
  custom_vehicles_number_plate: string;
  custom_vehicles_colour: string;
  workflow_state: string;
  status: string;
  custom_reporting_status: string;
  custom_check_in_time: string;
  custom_check_out_time: string;
};

export type CheckInResult = {
  name: string;
  custom_reporting_status: string;
  custom_check_in_time: string;
};
export type CheckOutResult = {
  name: string;
  custom_reporting_status: string;
  custom_check_out_time: string;
};
export type IssueVisitorBadgeResult = {
  badge_number: number;
  /** Set when the badge went to a passenger of the visit. */
  holder_name?: string | null;
  company: string;
  confirm_url: string;
};
/** Badges given to a visitor's passengers, and the passenger names recorded
 * on the visit (suggestions for the next badge). */
export type VisitPassengerBadges = {
  badges: { name: string; badge_number: number; farm: string; holder_name: string | null; status: string }[];
  passenger_names: { full_name: string; id_number?: string | null }[];
  passengers: number;
};
export type CreateWalkInResult = {
  name: string;
  customer_name: string;
  host_id: string;
  custom_reporting_status: string;
  custom_check_in_time: string;
};

export type NotifyHostResult = {
  success: boolean;
  appointment: string;
  workflow_state: string;
  notified: number;
};

export type CreateWalkInNotifyResult = {
  /** False when this kind of visit skips host approval (booked Open). Absent on older servers. */
  approval_required?: boolean;
  name: string;
  customer_name: string;
  host_id: string;
  workflow_state: string;
  notified: number;
  /** True when this call matched an idempotency_key from an earlier
   * attempt — the server returned the existing Appointment instead of
   * creating a new one. */
  duplicate_suppressed?: boolean;
};

export type ContractorPersonnelInput = {
  full_name: string;
  id_number?: string;
  is_team_leader?: boolean;
};
export type CreateContractorNotifyInput = {
  contractor_ref?: string;
  contractor_name?: string;
  /** Optional: contractors mostly come to work, not to see someone. */
  host?: string;
  phone?: string;
  purpose?: string;
  plate?: string;
  passengers?: number;
  transport_mode?: string;
  scope_of_work?: string;
  /** "YYYY-MM-DD HH:MM:SS" (Frappe datetime format) — see toFrappeDateTime in lib/utils/date.ts. */
  expected_exit?: string;
  /** Structured input — this method JSON-stringifies it into the `personnel` string param the server script expects. */
  personnel?: ContractorPersonnelInput[];
};
export type CreateContractorNotifyResult = {
  /** False when this kind of visit skips host approval (booked Open). Absent on older servers. */
  approval_required?: boolean;
  name: string;
  customer_name: string;
  host_id: string;
  workflow_state: string;
  notified: number;
};

export type FarmGate = {
  gate_name: string;
  is_main_gate: boolean;
};

export type CheckInInput = {
  name: string;
  transport?: string;
  plate?: string;
  colour?: string;
  organization?: string;
  passengers?: number;
  entry_gate?: string;
};
export type IncidentSeverity = 'Low' | 'Medium' | 'High' | 'Critical';

export type IncidentCategory = { name: string };

export type IncidentSummary = {
  name: string;
  incident_datetime: string;
  location: string;
  nature_of_incident: string;
  severity: string;
  description: string;
  status: string;
  reported_datetime: string;
  reported_by?: string;
  reporter_name?: string;
  /** Filed with nobody's name on it. */
  is_anonymous?: 0 | 1;
};

export type ListIncidentsInput = {
  from_date?: string; // YYYY-MM-DD
  to_date?: string;   // YYYY-MM-DD
  limit?: number;
};

export type CreateIncidentInput = {
  incident_datetime?: string;
  location?: string;
  nature_of_incident: string;
  severity: IncidentSeverity;
  description?: string;
  attachment_1?: string;
  attachment_2?: string;
  attachment_3?: string;
  attachment_4?: string;
  // Employee IDs to tell about this incident (api/incident_notify.py).
  notify?: string[];
  /** File it with nobody's name on it: the server keeps no trace of who
   *  reported it (create_incident's anonymous). */
  anonymous?: boolean;
};

export type CreatedIncident = {
  name: string;
  incident_datetime: string;
  location: string;
  nature_of_incident: string;
  severity: string;
  description: string;
  reported_by: string;
  reporter_name: string;
  status: string;
};

export type StaffAttendanceResult = {
  name: string;
  employee?: string;
  employee_name?: string;
  status?: string;
  in_time?: string;
  docstatus: number;
  message?: string;
};

export type StaffCheckOutResult = {
  success: boolean;
  out_time: string;
  working_hours?: number;
};

export type CheckedInStaffRow = {
  name: string;
  employee: string;
  employee_name?: string;
  department?: string;
  in_time?: string;
  custom_temp_exit_time?: string;
  docstatus: number;
};

export type TempExitDoctype = 'Appointment' | 'Attendance';
export type TempExitDirection = 'out' | 'in';
export type TempExitResult = {
  success: boolean;
  direction: TempExitDirection;
  temp_exit_time?: string;
  out_time?: string;
  duration_minutes?: number;
};

export type VisitorHistoryResult =
  | {
      found: true;
      visitor_name?: string;
      id_no?: string;
      phone_number?: string;
      organization?: string;
      /** What they last came as (newer servers only): Visitor or Other Visit, and its kind. */
      visitor_type?: string;
      other_visit_type?: string;
      last_visit_date?: string;
    }
  | { found: false };

// Contractor Personnel history — unlike VisitorHistoryResult, there is no
// "today's appointment" match path: the same individual can legitimately be
// sent by different contractor companies (or the same one) on different
// visits, so this is a pure history-by-exact-ID-number lookup across ALL
// past Appointments' Contractor Personnel child rows. See
// get_contractor_personnel_history.py.
export type ContractorPersonnelHistoryResult =
  | {
      found: true;
      full_name?: string;
      id_number?: string;
      last_contractor_name?: string;
      last_visit_date?: string;
    }
  | { found: false };

export type CreateWalkInInput = {
  customer_name: string;
  id_number?: string;
  phone: string;
  host: string;
  email?: string;
  purpose?: string;
  transport?: string;
  plate?: string;
  colour?: string;
  organization?: string;
  passengers?: number;
  /** 'Visitor' or 'Other Visit' - see constants/visitorTypes. Older
   * servers ignore it (stored as Visitor). */
  visitor_type?: string;
  /** For an Other Visit: its kind from api.listOtherVisitTypes. */
  other_visit_type?: string;
  /** Everyone the visitor brought (an Other Visit's team), saved on the
   *  visit's Personnel Sent table. Older servers ignore it. */
  personnel?: ContractorPersonnelInput[];
  scheduled_time?: string;
  /** One key per form-fill, resent unchanged on every retry of the same
   * submission — lets the server recognize "this exact attempt already
   * landed" (e.g. a timeout where the create actually succeeded) instead
   * of inserting a duplicate Appointment. See useWalkInIdempotencyKey. */
  idempotency_key?: string;
};

export type PendingApprovalRow = {
  name: string;
  customer_name: string;
  phone: string;
  purpose: string;
  scheduled_time: string;
  workflow_state: string;
  host_id: string;
  host_name: string;
};

export type GateActivityRow = {
  name: string;
  customer_name: string;
  phone: string;
  purpose: string;
  scheduled_time: string;
  workflow_state:
    | 'Open'
    | 'Pending Secretary Review'
    | 'Pending Host Review'
    | 'Approved by Secretary'
    | 'Rescheduled by Secretary'
    | 'Rescheduled by Host'
    | 'Redirected to Another Host'
    | 'Rejected by Secretary'
    | 'Rejected by Host'
    | string;
  modified: string;
  host_id: string;
  host_name: string;
  actor: string;
  reason: string;
  extra_label: string;
  extra_value: string;
};

export type ApprovedAppointmentRow = {
  name: string;
  customer_name: string;
  phone: string;
  purpose: string;
  scheduled_time: string;
  workflow_state: 'Approved by Host' | 'Visitor Checked In' | string;
  host_id: string;
  host_name: string;
  check_in_time: string;
  transport: string;
  plate: string;
  colour: string;
  passengers: number;
  organization?: string;
  custom_visitor_badge_number?: number | null;
  custom_host_received_time?: string;
  /** Set while an inside visitor has stepped out (gate temp exit). */
  custom_temp_exit_time?: string | null;
  custom_visitor_type?: 'Visitor' | 'Staff' | 'Contractor' | 'Customer' | 'Other Visit' | string;
  /** Service Provider, Mechanic... for an Other Visit (newer servers). */
  other_visit_type?: string;
  /** Checked in on an earlier day and still inside (staying overnight). */
  overnight?: boolean;
};

export type PatrolPointInput = {
  patrol_tag: string;
  guard?: string;
  latitude: number | string;
  longitude: number | string;
  accuracy?: number | string | null;
  captured_at: string;
};
export type PatrolPointResult = {
  status: 'success' | 'error';
  name?: string;
  patrol_tag?: string;
  captured_at?: string;
  duplicate?: boolean;
  message?: string;
};

export type PatrolReportType = 'Routine' | 'Incident';

export type FilePatrolReportInput = {
  patrol: string;
  report_type: PatrolReportType;
  observations: string;
  farm?: string;
  started_at?: string;
  ended_at?: string;
  severity?: IncidentSeverity;
  nature_of_incident?: string;
  incident_report?: string;
  attachment_1?: string;
  attachment_2?: string;
  attachment_3?: string;
  attachment_4?: string;
};
export type FilePatrolReportResult = {
  name: string;
  patrol: string;
  report_type: string;
  status: string;
  filed_at: string;
  points_logged: number;
  updated: boolean;
};

export type CurrentShift = {
  name: string;
  farm: string;
  shift_type: 'Day' | 'Night' | 'First' | 'Second' | 'Third';
  start_date: string;
  end_date: string;
  status: 'Scheduled' | 'Active' | 'Ended' | 'Cancelled';
  guard_type: 'Internal' | 'External' | null;
  checked_in: 0 | 1;
};
export type MyCurrentShiftResult = { shift: CurrentShift | null; guard_type?: 'Internal' | 'External' | null };
export type CheckInShiftResult = { name: string; checked_in: 1 };

export type ScanAssetInput = {
  asset_code: string;
  latitude: number | string;
  longitude: number | string;
  accuracy?: number | string | null;
};
export type ScanAssetResult = {
  asset_code: string;
  asset_name: string | null;
  farm: string | null;
  is_new: boolean;
  latitude: string | null;
  longitude: string | null;
  location_sample_count: number;
};

export type ReportAssetMissingInput = {
  asset_code: string;
  latitude?: number | string;
  longitude?: number | string;
  accuracy?: number | string | null;
  remarks?: string;
};
export type ReportAssetMissingResult = { asset_code: string; status: 'Missing'; reported_at: string };

export type KnownAsset = {
  asset_code: string;
  asset_name: string | null;
  category: string | null;
  last_status: 'Found' | 'Missing' | null;
  last_seen_at: string | null;
  last_missing_reported_at: string | null;
};
export type MyAssetsAtFarmResult = { assets: KnownAsset[] };

// Patrol checkpoints (upande_security.api.checkpoints). A scan counts only
// at the checkpoint's own GPS position; a refused scan still answers with
// accepted=false and a message for the guard, not an error.
export type PatrolCheckpoint = {
  checkpoint: string;
  checkpoint_name: string;
  location_hint: string | null;
  position: number;
  has_position: boolean;
  scanned: boolean;
  scanned_at: string | null;
};
export type PatrolCheckpointPlan = {
  patrol: string;
  route: string | null;
  farm: string | null;
  checkpoints: PatrolCheckpoint[];
  done: number;
  total: number;
};
export type ScanCheckpointInput = {
  code: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  mocked: 0 | 1;
  patrol: string;
};
export type ScanCheckpointResult = {
  accepted: boolean;
  result: 'Valid' | 'Too Far' | 'Poor GPS' | 'Fake GPS' | 'Position Not Set' | 'Inactive Checkpoint' | 'Unknown Code' | 'Pipeline Point';
  message: string;
  checkpoint_name: string | null;
  distance_m?: number | null;
  allowed_m?: number | null;
  plan?: PatrolCheckpointPlan;
};
// Pipeline Trace (upande_security api/pipeline.py): Security Checkpoints of
// type Pipeline, grouped by pipeline name; a scan is an Asset Scan Log row.
export type PipelineCondition = 'OK' | 'Leak' | 'Damaged' | 'Valve Issue' | 'Blocked' | 'Other';
export type PipelinePoint = {
  checkpoint: string;
  checkpoint_name: string;
  sequence: number | null;
  farm: string | null;
  location_hint: string | null;
  has_position: boolean;
  last_scanned_at: string | null;
  last_condition: PipelineCondition | null;
  scanned_today: boolean;
};
export type PipelineLine = {
  pipeline: string;
  farms: string[];
  points: PipelinePoint[];
  total: number;
  done_today: number;
  issues: number;
};
export type ScanPipelineInput = {
  code: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  mocked: 0 | 1;
  condition: PipelineCondition;
  remarks?: string;
  photo?: string;
};
export type ScanPipelineResult = {
  accepted: boolean;
  result: 'Valid' | 'Too Far' | 'Poor GPS' | 'Fake GPS' | 'Position Not Set' | 'Inactive' | 'Unknown Code' | 'Patrol Checkpoint';
  message: string;
  checkpoint_name: string | null;
  distance_m?: number | null;
  allowed_m?: number | null;
  pipeline?: PipelineLine | null;
};
export type SetupCheckpoint = {
  checkpoint: string;
  checkpoint_name: string;
  farm: string | null;
  location_hint: string | null;
  has_position: boolean;
  position_accuracy_m: number | null;
  position_set_at: string | null;
  radius_m: number | null;
  checkpoint_type?: 'Patrol' | 'Pipeline';
  pipeline?: string | null;
};
export type GpsReading = { latitude: number; longitude: number; accuracy: number | null };
/** A patrol checkpoint created from the app (checkpoints.create_checkpoint). */
export type CreatedCheckpoint = {
  checkpoint: string;
  checkpoint_name: string;
  farm: string;
  qr_image: string | null;
  has_position: boolean;
  accuracy_m: number | null;
  /** Why the position was not set (weak or fake GPS); null when it was. */
  position_error: string | null;
};
export type SetCheckpointPositionResult = {
  checkpoint: string;
  checkpoint_name: string;
  latitude: number;
  longitude: number;
  accuracy_m: number;
  readings_used: number;
  readings_dropped: number;
};

export type ReportKpi = { label: string; value: number | string; sub?: string };
export type ReportColumn = { key: string; label: string; align?: 'left' | 'right' };
export type ReportTable = {
  title: string;
  columns: ReportColumn[];
  rows: Record<string, string | number>[];
};
export type ReportWatch = {
  title: string;
  tone: 'danger' | 'warn' | 'ok';
  /** name + action: a stale visit the app can check out from the list. */
  rows: { label: string; detail: string; name?: string; action?: 'check_out' | 'contractor_check_out' }[];
};
export type IncidentPerson = {
  name: string;
  type: string;
  id_number: string;
  contact: string;
  notes: string;
  // Photo/scan of a statement written on paper (Desk attach field).
  statement?: string;
};
export type IncidentDetail = {
  name: string;
  datetime: string;
  severity: string;
  status: string;
  nature: string;
  location: string;
  reporter: string;
  description: string;
  remarks: string;
  corrective_actions: string;
  resolution: string;
  resolution_datetime: string;
  assigned_to: string;
  attachments: string[];
  witnesses: IncidentPerson[];
  victims: IncidentPerson[];
  responsible: IncidentPerson[];
};
export type PatrolPoint = {
  lat: string;
  lng: string;
  at: string;
  guard: string;
  patrol: string;
};

export type SecurityReport = {
  tab: string;
  from_date: string;
  to_date: string;
  kpis: ReportKpi[];
  tables: ReportTable[];
  watch: ReportWatch[];
  /** incidents tab only — full incident records */
  details?: IncidentDetail[];
  /** patrols tab only — GPS points for the map */
  points?: PatrolPoint[];
  /** visitors/contractors tabs — farm filter options */
  farms?: string[];
  /** incidents tab — location filter options */
  locations?: string[];
};

export type SecurityReportFilters = { farm?: string; location?: string };

export type ReportTab =
  | 'overview'
  | 'visitors'
  | 'contractors'
  | 'staff'
  | 'vehicles'
  | 'incidents'
  | 'patrols';

// --- Gate Dispatch Verification (config-driven gate check against a
// Dispatch Form or similar dispatch doctype — see
// upande_security.api.gate_dispatch on the server) ---

export type DispatchExpectedItem = {
  row_id: string;
  item_code: string;
  item_name: string;
  qty: number;
  uom: string | null;
};

// Fields shared by the primary scanned match AND every entry in its
// related_by_vehicle list — both come from the same server-side
// _lookup_in_source(). The related entries do NOT carry `found` or their
// own `related_by_vehicle` (only the top-level search_dispatch_for_gate
// response adds those two), so this base type is what actually matches
// the wire shape of a related_by_vehicle[] element; DispatchSearchHit
// below only adds the two extra fields on top of it for the primary
// match.
export type DispatchSearchHitFields = {
  reference_doctype: string;
  reference_name: string;
  vehicle_no: string;
  driver_name: string;
  dispatch_datetime: string;
  farm: string;
  items_summary: string;
  source_status: string;
  is_authorized: boolean;
  expected_items: DispatchExpectedItem[];
  /** Set when the most recent Gate Dispatch Verification for this reference
   * already has status "Verified" — the client should block re-verifying
   * (re-verifying after a Rejected attempt is still allowed server-side, so
   * this only ever reflects a prior Verified record). */
  already_verified?: boolean;
  already_verified_at?: string | null;
  already_verified_by?: string | null;
};

export type DispatchSearchHit = DispatchSearchHitFields & {
  found: true;
  /** Other open (not yet Verified) dispatch documents — across ALL enabled
   * Dispatch Sources, not just this one's — that share this match's
   * vehicle_no. One truck can genuinely be carrying more than one delivery
   * note at once; these are what let the guard release the whole load in
   * one action via verifyDispatchAtGateBulk instead of scanning each
   * document separately. Never includes the primary match itself, and
   * elements never carry their own nested related_by_vehicle.
   *
   * Optional, NOT guaranteed present: the server-side piece that adds this
   * (_find_related_by_vehicle / search_dispatch_for_gate) is real app code
   * pending its own redeploy — a live response can genuinely omit this
   * field entirely until that lands, and every read of it must treat
   * undefined the same as an empty list (this crashed the whole Dispatch
   * screen once already from a bare `.length` access — don't repeat that). */
  related_by_vehicle?: DispatchSearchHitFields[];
};
export type DispatchSearchMiss = { found: false; error: string };
export type DispatchSearchResult = DispatchSearchHit | DispatchSearchMiss;

// --- Farm transfers and purchase returns (gate_goods_movement on the
// server). Scanned on the Dispatch screen when the number is not a dispatch:
// a transfer is scanned out at the sending farm and in at the receiving one.
export type GoodsMovementType = 'Farm Transfer' | 'Purchase Return';
export type GoodsMatch = {
  movement_type: GoodsMovementType;
  direction: 'Exit' | 'Arrival';
  reference_doctype: string;
  reference_name: string;
  from_farm?: string | null;
  to_farm?: string | null;
  exit_record?: string | null;
  vehicle_no?: string | null;
  driver_name?: string | null;
  carrier_id_number?: string | null;
  carrier_phone?: string | null;
  mode_of_transport?: string | null;
  dispatch_datetime?: string | null;
  items_summary?: string | null;
  source_status?: string | null;
  expected_items: DispatchExpectedItem[];
};
export type GoodsSearchResult = GoodsMatch | { error: string };
export const TRANSPORT_MODES = [
  'Company Vehicle',
  'Supplier Vehicle',
  'Hired Vehicle',
  'Tractor',
  'Motorbike',
  'On Foot',
  'Courier',
  'Other',
] as const;
export type RecordGoodsInput = {
  reference: string;
  gate_verification_status: GateVerificationStatus;
  item_checks?: { row_id: string; actual_qty: number }[];
  carried_by?: string;
  carrier_id_number?: string;
  carrier_phone?: string;
  mode_of_transport?: string;
  vehicle_no?: string;
  remarks?: string;
  gate?: string;
  gate_arrival_time?: string;
};

export type GateVerificationStatus = 'Verified' | 'Rejected';

export type DispatchItemCheckInput = {
  row_id: string;
  actual_qty: number;
};

export type VerifyDispatchInput = {
  reference: string;
  gate_verification_status: GateVerificationStatus;
  remarks?: string;
  /** Gate picked by the guard; the server defaults to the farm's main gate. */
  gate?: string;
  item_checks?: DispatchItemCheckInput[];
  /** ISO timestamp captured client-side the moment the guard's search
   * found a match — distinct from gate_exit_time, which the server stamps
   * itself at submission time. */
  gate_arrival_time?: string;
  /** Guard-entered vehicle/driver at the gate — AUTHORITATIVE over whatever
   * the source document says (a guard swap of trucks/drivers must be
   * reflected even if the source document is stale), not just a fallback
   * for blank values. */
  vehicle_no?: string;
  driver_name?: string;
};

export type DispatchItemCheckResult = {
  item_code: string;
  item_name: string;
  expected_qty: number;
  actual_qty: number | null;
  match_status: 'Not Checked' | 'Matches' | 'Short' | 'Over';
};

export type VerifyDispatchResult = {
  name: string;
  reference_name: string;
  gate_verification_status: GateVerificationStatus;
  is_authorized: boolean;
  // Set to the new Incident Report's name when any item cleared the gate
  // short of its own paperwork — auto-filed server-side, category Theft.
  shortfall_incident: string | null;
  item_checks: DispatchItemCheckResult[];
};

// Bulk verify — the primary scanned dispatch plus any related_by_vehicle
// documents the guard additionally selected, released together against
// one shared vehicle/driver. No item_checks input here: item_checks is
// always returned empty per reference (every row lands "Not Checked",
// same as calling verify_dispatch_at_gate with item_checks omitted) —
// per-item quantity counting stays exclusive to the ONE primary document
// the guard is actually looking at, verified separately via the existing
// verifyDispatchAtGate/VerifyDispatchInput. Each reference still gets its
// own Gate Dispatch Verification record and can independently succeed or
// fail, hence the per-reference result union.
export type VerifyDispatchBulkHit = {
  name: string;
  reference_name: string;
  gate_verification_status: GateVerificationStatus;
  is_authorized: boolean;
  shortfall_incident: string | null;
  item_checks: DispatchItemCheckResult[];
};
export type VerifyDispatchBulkMiss = { reference: string; error: string };
export type VerifyDispatchBulkResult = {
  results: (VerifyDispatchBulkHit | VerifyDispatchBulkMiss)[];
};

// --- Gate Receiving Verification (inbound supplier deliveries checked
// against Purchase Order — see upande_security.api.gate_receiving on the
// server). Single-doctype, not config-driven like dispatch, since there's
// exactly one clear inbound-authorization document in this system. ---

export type ReceivingSearchHit = {
  found: true;
  purchase_order: string;
  supplier: string;
  supplier_name: string;
  po_status: string;
  supplier_active: boolean;
  transaction_date: string | null;
  schedule_date: string | null;
  items_summary: string;
  is_authorized: boolean;
};
export type ReceivingSearchMiss = { found: false; error: string };
/** Type-ahead row: a supplier and how many open POs it has. */
export type SupplierMatch = { supplier: string; supplier_name: string; open_pos: number };
/** One open Purchase Order of the picked supplier. */
export type SupplierPurchaseOrder = {
  name: string;
  supplier_name: string;
  status: string;
  transaction_date: string | null;
  schedule_date: string | null;
  company: string | null;
  items_summary: string;
};
export type ReceivingSearchResult = ReceivingSearchHit | ReceivingSearchMiss;

export type VerifyReceivingInput = {
  reference: string;
  gate_verification_status: GateVerificationStatus;
  vehicle_no?: string;
  driver_name?: string;
  remarks?: string;
  /** Gate picked by the guard; the server defaults to the farm's main gate. */
  gate?: string;
  /** What the supplier brings in that is not part of the delivery (feature_carried_items). */
  items?: VisitCarriedItem[];
  /** Purpose of the visit (Security Ops Settings > Visit Purposes); older servers ignore it. */
  purpose?: string;
};
export type VerifyReceivingResult = {
  name: string;
  purchase_order: string;
  gate_verification_status: GateVerificationStatus;
  is_authorized: boolean;
  supplier: string;
  supplier_name: string;
  /** Whether this supplier already has an Issued Supplier Badge - hides
   *  the issue-badge prompt after a Verified decision. */
  has_badge: boolean;
};

export type IssueSupplierBadgeForReceivingResult = {
  badge_number: number;
  company: string;
  supplier: string;
  supplier_name: string;
};

// --- Gate Vehicle Verification (company vehicles/tractors checked at the
// gate against whichever task doctype Security Ops Settings' Vehicle Task
// Sources points at — see upande_security.api.gate_vehicle).
//
// One record per LEG of a trip, not per gate event: an Exit scan opens a
// leg, and the later Entry scan — different gate, different guard, possibly
// hours later — closes that same leg. A round trip is therefore two legs,
// each showing its departure and arrival side by side. ---

export type VehicleTaskLeg = {
  name: string;
  from_farm: string | null;
  to_farm: string | null;
  task_description: string | null;
  gate_exit_time: string | null;
  gate_exit_verified_by: string | null;
  gate_exit_status: string | null;
  gate_entry_time: string | null;
  gate_entry_verified_by: string | null;
  gate_entry_status: string | null;
  creation: string;
};

export type VehicleTaskSearchHit = {
  found: true;
  reference_doctype: string;
  reference_name: string;
  vehicle_no: string;
  task_description: string | null;
  source_status: string | null;
  is_authorized: boolean;
  recent_legs: VehicleTaskLeg[];
  // Newer servers (gate_vehicle._task_choices etc.); absent on older ones.
  /** Open tasks the guard can pick for this trip, the scanned one first. */
  tasks?: VehicleTaskChoice[];
  /** The trip this vehicle is out on, if any - what a return closes. */
  open_leg?: {
    name: string;
    reference_doctype: string;
    reference_name: string;
    task_description: string | null;
    driver: string | null;
    driver_name: string | null;
    exit_mileage: number | null;
    gate_exit_time: string | null;
    from_farm: string | null;
    destination?: string | null;
  } | null;
  /** Last odometer reading at a gate, km. */
  last_mileage?: number | null;
  /** The scanned task's summary, and what went out on the open trip. */
  summary?: VehicleTaskSummary | null;
  goods_out?: VehicleGoodsOut[];
  driver?: string | null;
  driver_name?: string | null;
};
export type VehicleTaskChoice = {
  reference_doctype: string;
  reference_name: string;
  task_description: string | null;
  source_status: string | null;
  is_authorized: boolean;
  driver: string | null;
  driver_name: string | null;
  /** What the task is for (gate_vehicle._task_summary); newer servers only. */
  summary?: VehicleTaskSummary | null;
  /** Set when the task was given to another machine at this farm. */
  other_vehicle?: string | null;
};
export type VehicleTaskSummary = {
  title: string;
  lines: [string, string][];
  implement: string | null;
  implement_name: string | null;
  work_date: string | null;
  vehicle: string | null;
  /** Where the task says the work is (its blocks / farm) - the destination's starting point. */
  destination?: string | null;
};
/** One line of goods on a vehicle trip (Gate Vehicle Goods). */
export type VehicleGoodsLine = {
  item: string;
  qty: number;
  uom: string;
  comes_back: boolean;
  remark?: string;
};
export type VehicleGoodsOut = { idx: number; item: string; qty: number; uom: string; comes_back: 0 | 1; remark: string | null };
export type VehicleTaskSearchMiss = { found: false; error: string };
export type VehicleTaskSearchResult = VehicleTaskSearchHit | VehicleTaskSearchMiss;

export type VehicleMovementType = 'Exit' | 'Entry';

// Gate record corrections (Command Center, feature_gate_record_corrections):
// a Security Head fixes what a guard typed, within the correction window.
export type GateCorrectionFieldType = 'text' | 'longtext' | 'int' | 'number' | 'select' | 'employee' | 'department';
export type GateCorrectionField = {
  fieldname: string;
  label: string;
  type: GateCorrectionFieldType;
  options: string[] | null;
  value: string | number | null;
  /** Employee or department name for a link value. */
  display: string | null;
};
export type GateCorrectionKind = 'visit' | 'contractor' | 'staff' | 'attendance' | 'vehicle';
export type GateCorrectionRecord = {
  kind: GateCorrectionKind;
  kind_label: string;
  name: string;
  title: string;
  subtitle: string;
  farm: string | null;
  keyed_at: string;
  editable_until: string;
  recorded_by: string | null;
  fields: GateCorrectionField[];
};
export type GateCorrectionList = { window_minutes: number; now: string; records: GateCorrectionRecord[] };

export type VerifyVehicleTaskInput = {
  reference: string;
  movement_type: VehicleMovementType;
  gate_verification_status: GateVerificationStatus;
  remarks?: string;
  /** Gate picked by the guard; the server defaults to the farm's main gate. */
  gate?: string;
  /** Leaving: the task picked from VehicleTaskSearchHit.tasks. */
  task_doctype?: string;
  task_name?: string;
  /** The driver: an Employee, or just a name for someone not on staff. */
  driver?: string;
  driver_name?: string;
  /** Odometer, km - mileage out on Exit, mileage in on Entry. */
  mileage?: number;
  /** Leaving: where the vehicle is going. */
  destination?: string;
  /** JSON VehicleGoodsLine[]: what goes out (Exit) / comes in (Entry). */
  goods?: string;
  /** JSON [{idx, returned_qty, remark}]: on Entry, what came back of goods_out. */
  goods_back?: string;
};

export type VerifyVehicleTaskResult = {
  name: string;
  reference_name: string;
  farm: string;
  movement_type: VehicleMovementType;
  gate_verification_status: GateVerificationStatus;
  is_authorized: boolean;
  /** Entry closed an open leg opened by an earlier Exit scan. */
  leg_complete: boolean;
  /** Where it said it was going (newer servers). */
  destination?: string;
  /** Return: "All Back" / "Short" / "Not Checked" / "" (newer servers). */
  goods_status?: string;
  goods_note?: string;
  /** Entry with no Exit on file anywhere — recorded as its own leg rather
   *  than dropped, since an unlogged departure is itself worth knowing. */
  unmatched_entry: boolean;
  driver_name?: string | null;
  task_description?: string | null;
  exit_mileage?: number | null;
  entry_mileage?: number | null;
  distance_km?: number | null;
  /** Mileage out below the vehicle's last reading - recorded, but flagged. */
  mileage_warning?: string | null;
};

export type ConfirmReceivingDepartureResult = {
  name: string;
  gate_departure_time: string;
  // Newer servers: every record that left with this truck, and the exit check.
  records?: string[];
  not_seen_leaving?: string[];
  left_with_document?: string[];
};

// Something leaving with the supplier that was not declared on the way in -
// needs a supporting document (reference and/or a photo's file_url).
export type ReceivingExtraItem = {
  item: string;
  qty?: number;
  serial_notes?: string;
  supporting_document?: string;
  supporting_document_file?: string;
};

export type ReceivingExitCheck = {
  items_out: string[];
  extra_items: ReceivingExtraItem[];
  // Proof of delivery - one of: the goods receipt(s), the supplier's
  // delivery note number (stores have not posted the receipt yet), or why
  // nothing was received.
  receipts?: string[];
  supplier_delivery_note?: string;
  no_receipt_reason?: string;
};

export type ReceivingReceiptCheck =
  | {
      receipt: string;
      supplier_name: string;
      posting_date: string;
      submitted: boolean;
      purchase_orders: string[];
      items: number;
      error?: undefined;
    }
  | { error: string };

// One supplier truck checked in and not yet gone (server-side list, so any
// guard at the farm sees it). name: pass to confirm/get departure.
export type ReceivingAwaitingTruck = {
  name: string;
  purchase_orders: string[];
  supplier_name: string;
  vehicle_no: string | null;
  driver_name: string | null;
  arrived_at: string;
  items_inside: number;
};

export type ReceivingDeparture = {
  name: string;
  records: string[];
  supplier_name: string;
  vehicle_no: string | null;
  driver_name: string | null;
  departed: boolean;
  items: VisitCarriedItem[];
  receipt_required?: boolean;
};

// --- Customer appointment booking (book a future visit ahead of time for
// a known Customer — see search_customers / book_customer_appointment on
// the server). Phone/email are never typed client-side; the server stamps
// whatever's on the linked Customer record. ---

export type CustomerSearchHit = {
  name: string;
  customer_name: string;
  mobile_no: string;
  email_id: string;
};

export type BookCustomerAppointmentInput = {
  customer: string;
  person_name: string;
  id_number: string;
  host: string;
  scheduled_time: string;
  purpose: string;
  // The visiting person's own phone - a Customer often sends a different
  // representative each time, and the check-in/check-out SMS needs to
  // reach whoever is actually at the gate, not the Customer account's main
  // number. Optional only because the server still falls back to the
  // Customer record's number if this is left blank.
  phone?: string;
};

export type BookCustomerAppointmentResult = {
  /** False when this kind of visit skips host approval (booked Open). Absent on older servers. */
  approval_required?: boolean;
  name: string;
  customer_name: string;
  custom_customer: string;
  host_id: string;
  scheduled_time: string;
  workflow_state: string;
};

// --- Command Center: Supplier Badges (read-only for now — no
// create/edit mutation endpoint exists yet) ---

export type SupplierBadgeStatus = 'Available' | 'Issued' | 'Lost';

export type SupplierBadgeRow = {
  name: string;
  badge_number: string;
  company: string;
  supplier: string;
  supplier_name: string;
  status: SupplierBadgeStatus | string;
  qr_image: string;
  creation: string;
};

export type ListSupplierBadgesInput = {
  status?: SupplierBadgeStatus | '';
  company?: string;
  limit?: number;
};

// --- Command Center: Security Ops Settings ---
//
// The "Security Command Center User" allowlist (command_center_extra_users)
// was removed entirely on 2026-09-02 — Command Center access is now
// strictly Security Head / System Manager by role
// (see has_command_center_access on SessionInfo above). get_session_info.py,
// get_security_ops_settings.py, and update_security_ops_settings.py no
// longer read or write it, so there is nothing left for the mobile UI to
// surface here.

export type SecurityOpsSettings = {
  nearby_guard_alert_radius_m: number;
  nearby_alert_stale_minutes: number;
  missed_checkin_minutes: number;
  escalation_minutes: number;
};

export type UpdateSecurityOpsSettingsInput = {
  nearby_guard_alert_radius_m?: number;
  nearby_alert_stale_minutes?: number;
  missed_checkin_minutes?: number;
  escalation_minutes?: number;
};

export type UpdateSecurityOpsSettingsResult = SecurityOpsSettings & {
  success: true;
};

// --- Command Center: Shift Assignment edit ---
//
// Internal Guard shifts are an HR-mirrored, read-only calendar (Date/Time
// split, same lock already enforced in Desk) — the server accepts a
// status/remarks-only edit for those and returns an `{error}` if the
// caller also tries to change start/end date or time, which the `call<T>`
// wrapper promotes to a thrown Error. The UI should proactively disable
// those fields when `security_guard === 'Internal Guard'` rather than rely
// on the error alone, but must still surface the error message if it ever
// gets one (e.g. a stale client that didn't know the row was Internal).
export type UpdateShiftAssignmentInput = {
  name: string;
  status?: string;
  start_date?: string;
  end_date?: string;
  start_time?: string;
  end_time?: string;
  remarks?: string;
};

export type UpdateShiftAssignmentResult = {
  success: true;
  name: string;
  status: string;
  start_date: string;
  end_date: string;
  start_time: string;
  end_time: string;
  remarks: string;
  security_guard: 'Internal Guard' | 'External Guard';
};

// --- Command Center: Incident review (status transition + resolution
// notes) — a review/close-out action, distinct from create_incident's
// initial filing. ---

export type UpdateIncidentInput = {
  name: string;
  status?: 'Open' | 'In Progress' | 'Resolved' | 'Closed';
  resolution?: string;
  corrective_actions?: string;
};

export type UpdateIncidentResult = {
  success: true;
  name: string;
  status: string;
  resolution: string;
  corrective_actions: string;
};

// --- Command Center: Supplier Badge edit/issue. Issuing a badge is this
// same verb — set supplier + company + status="Issued" on a currently
// "Available" badge in one call; there is no separate "issue" endpoint. ---

export type UpdateSupplierBadgeInput = {
  name: string;
  supplier?: string;
  company?: string;
  status?: SupplierBadgeStatus;
};

export type UpdateSupplierBadgeResult = {
  success: true;
  name: string;
  badge_number: number;
  supplier: string;
  supplier_name: string;
  company: string;
  status: SupplierBadgeStatus;
};

// --- API surface ---


// ── Guard performance (Command Center) ── upande_security.api.patrol_ranking
export type GuardRankingPeriod = 'today' | 'yesterday' | 'this_week' | 'last_week' | 'this_month' | 'last_month';
export type GuardRankingHalf = 'all' | 'day' | 'night';

export type GuardRankingRow = {
  farm: string;
  guard: string;
  name: string;
  kind: string;
  rank: number;
  score: number;
  distance_km: number;
  cells: number;
  coverage_pct: number | null;
  area_ha: number | null;
  patrol_hours: number;
  patrols: number;
  scans: number;
  valid_scans: number;
  shifts: number;
  incidents: number;
  incidents_scored: number;
  incidents_serious: number;
  points?: number;
  first_at?: string | null;
  last_at?: string | null;
  incident_list?: { name: string; nature: string; severity: string; at: string; scored: boolean }[];
};

export type GuardRankingFarm = {
  farm: string;
  guards: number;
  coverage_pct: number | null;
  area_ha: number | null;
  covered_ha: number | null;
  distance_km: number;
  patrol_hours: number;
  patrols: number;
  scans: number;
  valid_scans: number;
};

export type GuardRankingResult = {
  period: string;
  from_date: string;
  to_date: string;
  window_label?: string;
  start?: string;
  end?: string;
  checkpoints: boolean;
  farms: GuardRankingFarm[];
  rows: GuardRankingRow[];
};


// ── Security messages ── upande_security.api.messaging
export type ConversationRow = {
  name: string;
  title: string;
  type: 'Direct' | 'Group';
  farm: string | null;
  members: number;
  last_message: string;
  last_message_at: string | null;
  unread: number;
};

export type ChatMessage = {
  name: string;
  sender: string;
  sender_name: string;
  body: string;
  sent_at: string;
  mine: boolean;
};

export type ConversationThread = {
  conversation: string;
  title: string;
  type: 'Direct' | 'Group';
  members: { user: string; name: string }[];
  messages: ChatMessage[];
};

export type MessageContact = { user: string; name: string; kind: 'Guard' | 'Supervisor'; farm: string | null };


// ── Patrol map: farm boundaries and playback ── upande_security.api.patrol_playback
export type FarmBoundaryShape = { farm: string; geometry: { type: string; coordinates: unknown } };

export type PlaybackPoint = { t: string; lat: number; lng: number; patrol: string; mode: string; brk: 0 | 1 };

export type PlaybackGuard = { guard: string; kind: string; name: string; points: PlaybackPoint[] };

export type PatrolPlayback = {
  enabled: boolean;
  error?: string;
  farm?: string;
  from_datetime?: string;
  to_datetime?: string;
  guards?: PlaybackGuard[];
  total_points?: number;
  thinned_every?: number | null;
};

// ── Command Center: Operations dashboard ── upande_security.api.dashboard_v2
// The same endpoints the web Security Dashboard v2 uses; each one checks
// permissions on the server, so a section a user may not see fails on its own.
const OPS = 'upande_security.api.dashboard_v2.';

export type OpsBootstrap = {
  companies: string[];
  farms: { name: string; company: string }[];
  can_check_in_out: boolean;
  can_watchlist: boolean;
  can_setup: boolean;
  features: Record<string, boolean>;
};

export type OpsScope = { from_date?: string; to_date?: string; company?: string; farm?: string; search?: string; start?: number; page_length?: number };

export type OpsBucket = 'review' | 'expected' | 'on_site' | 'left' | 'rejected';

export type OpsVisit = {
  name: string;
  customer_name?: string;
  customer_phone_number?: string;
  customer_organization?: string;
  custom_id_number?: string;
  custom_visitor_type?: string;
  custom_meet_with_name?: string;
  custom_visit_purpose?: string;
  custom_farmunit?: string;
  scheduled_time?: string;
  workflow_state?: string;
  custom_check_in_time?: string;
  custom_check_out_time?: string;
  custom_entry_gate?: string;
  custom_exit_gate?: string;
  custom_mode_of_transport?: string;
  custom_vehicles_number_plate?: string;
  custom_number_of_passengers?: number;
  can_check_in?: boolean;
  can_check_out?: boolean;
};

export type OpsVisitorBoard = { bucket: OpsBucket; counts: Record<OpsBucket, number>; total: number; rows: OpsVisit[] };

export type OpsGateLogKind = 'dispatch' | 'receiving' | 'vehicles';
export type OpsGateLogRow = Record<string, string | number | null | undefined> & { name: string };
export type OpsGateLog = { kind: OpsGateLogKind; total: number; rows: OpsGateLogRow[] };

export type OpsGateMovement = {
  name: string;
  party_type: 'Staff' | 'Contractor' | 'Driver' | 'Visitor';
  employee?: string | null;
  employee_name?: string | null;
  staff_category?: string | null;
  department?: string | null;
  contractor?: string | null;
  id_number?: string | null;
  phone?: string | null;
  company?: string | null;
  farm?: string | null;
  movement_date?: string | null;
  time_in?: string | null;
  time_out?: string | null;
  entry_gate?: string | null;
  exit_gate?: string | null;
  vehicle_plate?: string | null;
  sticker_owner_name?: string | null;
  recorded_by?: string | null;
  recorded_by_name?: string | null;
  remarks?: string | null;
};
export type OpsGateMovements = {
  from_date: string;
  to_date: string;
  counts: Record<string, number>;
  inside: number;
  total: number;
  start: number;
  rows: OpsGateMovement[];
};
export type ReviewQueueVisit = {
  name: string;
  customer_name: string;
  customer_phone_number?: string | null;
  customer_organization?: string | null;
  custom_visitor_type?: string | null;
  custom_meet_with?: string | null;
  host_name?: string | null;
  scheduled_time?: string | null;
  customer_details?: string | null;
  workflow_state: string;
  creation: string;
  owner: string;
  actions: string[];
};
export type OpsStaffMove = {
  name: string;
  employee?: string;
  employee_name?: string;
  farm?: string;
  date?: string;
  in_time?: string;
  out_time?: string;
  plate?: string;
  entry_gate?: string;
  exit_gate?: string;
  party_type?: string;
  contractor?: string | null;
};

export type OpsIncident = {
  name: string;
  incident_datetime?: string;
  farm?: string;
  location?: string;
  nature_of_incident?: string;
  severity?: string;
  status?: string;
  reporter_name?: string;
  assigned_to?: string;
  description?: string;
  attachments?: string[];
};

export type OpsIncidentBoard = {
  kpis: { total: number; active: number; critical_open: number; high_open: number; in_progress: number; resolved: number; avg_resolution_minutes: number | null };
  by_status: Record<string, number>;
  total: number;
  rows: OpsIncident[];
};

export type OpsIncidentDetail = OpsIncident & {
  resolution?: string;
  corrective_actions?: string;
  resolution_datetime?: string | null;
  can_manage?: boolean;
  [k: string]: unknown;
};

export type OpsAlert = {
  name: string;
  attempt_type?: string;
  reference?: string;
  farm?: string;
  attempt_time?: string;
  detail?: string;
  attempted_by_name?: string;
  person_name?: string;
  severity?: string;
  zone?: string;
};
export type OpsAlerts = { by_type: Record<string, number>; total_all: number; types: string[]; total: number; rows: OpsAlert[] };

export type OpsWatchEntry = {
  name: string;
  full_name?: string;
  person_type?: string;
  id_number?: string;
  phone_number?: string;
  vehicle_plate?: string;
  status?: string;
  reason?: string;
  added_on?: string;
  activity_count?: number;
  last_activity_on?: string;
  closure_notes?: string;
};
export type OpsWatchActivity = {
  name: string;
  watchlist?: string;
  person?: string;
  activity_type?: string;
  occurred_at?: string;
  matched_on?: string;
  reference_doctype?: string;
  reference_name?: string;
  farm?: string;
  gate?: string;
  details?: string;
};
export type OpsWatchBoard = { counts: { Active: number; Inactive: number }; total: number; rows: OpsWatchEntry[]; recent: OpsWatchActivity[] };

export type OpsBadge = {
  name: string;
  badge_type?: string;
  badge_number?: number;
  farm?: string;
  status?: string;
  held_at_farm?: string;
  current_appointment?: string;
  supplier?: string;
  holder_name?: string;
  issued_at?: string;
};
export type OpsBadgeBoard = { counts: Record<string, number>; total: number; rows: OpsBadge[]; can_manage: boolean };

export type OpsSticker = {
  name: string;
  sticker_number?: string;
  employee_name?: string;
  vehicle_type?: string;
  plate_number?: string;
  color?: string;
  status?: string;
};
export type OpsStickerBoard = { counts: Record<string, number>; total: number; rows: OpsSticker[]; can_manage: boolean };

export type OpsItem = {
  name: string;
  party_type?: string;
  carried_by?: string;
  reference_name?: string;
  farm?: string;
  item?: string;
  qty?: number;
  serial_notes?: string;
  entry_time?: string;
  exit_status?: string;
  exit_time?: string;
  item_kind?: string;
};
export type OpsItems = { counts: Record<string, number>; total: number; rows: OpsItem[]; can_edit: boolean };

export const api = {
  // Session
  getSessionInfo: () => call<SessionInfo>('get_session_info'),
  getSecurityHeadContact: () => call<SecurityHeadContact>('get_security_head_contact'),

  // Searches (visitor / staff / contractor)
  searchVisitorAppointment: (query: string) =>
    call<VisitorSearchResult>('search_visitor_appointment', { query }),
  searchStaff: (query: string) => call<StaffSearchResult>('search_staff', { query }),
  searchStaffVehicleSticker: (reference: string) =>
    call<StaffStickerScanResult>('search_staff_vehicle_sticker', { reference }),

  // Contractor flow (Supplier-backed, with vehicle child table)
  // Server scripts: getContractorContract / contractor_gate_checkin / contractor_gate_checkout
  searchContractor: (query: string) =>
    call<ContractorContractResult>('getContractorContract', { query }),
  contractorCheckIn: (input: ContractorCheckInInput) =>
    call<ContractorCheckInResult>('contractor_gate_checkin', input),
  contractorCheckOut: (appointment_name: string, exit_gate?: string) =>
    call<ContractorCheckOutResult>('contractor_gate_checkout', { appointment_name, exit_gate }),

  // Patrol GPS — body is an array; response is an array of per-row results.
  // The wrapper's soft-fail check only runs for object responses, so the
  // top-level shape passes through.
  submitPatrolPoints: (points: PatrolPointInput[]) =>
    call<PatrolPointResult[]>('submit_patrol_points', points as unknown as object),
  filePatrolReport: (input: FilePatrolReportInput) =>
    call<FilePatrolReportResult>('file_patrol_report', input),
  myCurrentShift: () => call<MyCurrentShiftResult>('my_current_shift'),
  checkInShift: () => call<CheckInShiftResult>('check_in_shift'),

  // Asset protection — QR-scanned physical assets (water pumps, generators,
  // etc.). Scanning confirms presence and slowly refines the asset's
  // location as more guards scan the same sticker over time; missing-asset
  // reports go through a separate verb since there's no QR left to scan.
  scanAsset: (input: ScanAssetInput) => call<ScanAssetResult>('scan_asset', input),
  reportAssetMissing: (input: ReportAssetMissingInput) =>
    call<ReportAssetMissingResult>('report_asset_missing', input),
  myAssetsAtFarm: () => call<MyAssetsAtFarmResult>('my_assets_at_farm'),
  patrolCheckpoints: (patrol: string) =>
    call<PatrolCheckpointPlan>('upande_security.api.checkpoints.get_patrol_checkpoints', { patrol }),
  scanCheckpoint: (input: ScanCheckpointInput) =>
    call<ScanCheckpointResult>('upande_security.api.checkpoints.scan_checkpoint', input),
  pipelinePoints: () =>
    call<{ pipelines: PipelineLine[] }>('upande_security.api.pipeline.get_pipeline_points'),
  scanPipelinePoint: (input: ScanPipelineInput) =>
    call<ScanPipelineResult>('upande_security.api.pipeline.scan_pipeline_point', input),
  checkpointsForSetup: () =>
    call<{ checkpoints: SetupCheckpoint[] }>('upande_security.api.checkpoints.list_checkpoints_for_setup'),
  createCheckpoint: (input: {
    checkpoint_name: string;
    farm: string;
    location_hint?: string;
    readings: GpsReading[];
    mocked: 0 | 1;
  }) =>
    call<CreatedCheckpoint>('upande_security.api.checkpoints.create_checkpoint', {
      ...input,
      readings: JSON.stringify(input.readings),
    }),
  setCheckpointPosition: (code: string, readings: GpsReading[], mocked: 0 | 1) =>
    call<SetCheckpointPositionResult>('upande_security.api.checkpoints.set_checkpoint_position', {
      code,
      readings: JSON.stringify(readings),
      mocked,
    }),

  // Employees (host search + lookup)
  searchEmployees: (query: string) =>
    call<EmployeeHit[]>('search_employees', { query }),
  getEmployee: (name: string) => call<EmployeeFull>('get_employee', { name }),

  // Summary tab
  dailySummary: (date?: string) =>
    call<DailySummary>('daily_summary', date ? { date } : {}),

  // Visitor flow
  getAppointment: (name: string) => call<AppointmentDoc>('get_appointment', { name }),
  notifyHost: (name: string) => call<NotifyHostResult>('notify_host', { name }),
  createWalkInAndNotify: (input: CreateWalkInInput) =>
    call<CreateWalkInNotifyResult>('create_walk_in_notify', input),
  createContractorNotify: (input: CreateContractorNotifyInput) => {
    const { personnel, ...rest } = input;
    const body: Record<string, unknown> = { ...rest };
    if (personnel && personnel.length > 0) {
      body.personnel = JSON.stringify(
        personnel.map((p) => ({
          full_name: p.full_name,
          id_number: p.id_number ?? '',
          is_team_leader: Boolean(p.is_team_leader),
        })),
      );
    }
    return call<CreateContractorNotifyResult>('create_contractor_notify', body);
  },
  // Passengers + carried items (whitelisted Python, not a server script).
  getVisitPeopleAndItems: (appointment: string) =>
    call<VisitPeopleAndItems>('upande_security.api.gate_belongings.get_visit_people_and_items', {
      appointment,
    }),
  saveVisitPeopleAndItems: (input: SaveVisitPeopleAndItemsInput) =>
    call<VisitPeopleAndItems>('upande_security.api.gate_belongings.save_visit_people_and_items', input),
  checkOutItems: (appointment: string, items_out: string[], extra_items?: ExitExtraItem[]) =>
    call<CheckOutItemsResult>('upande_security.api.gate_belongings.check_out_items', {
      appointment,
      items_out,
      ...(extra_items?.length ? { extra_items } : {}),
    }),
  issueContractorBadge: (input: {
    appointment: string;
    badge_number: string;
    holder_name: string;
    holder_id_number?: string;
    valid_until?: string;
  }) => call<ContractorBadgeInfo>('upande_security.api.contractor_badge.issue_contractor_badge', input),
  scanVisitorBadge: (reference: string, gate?: string) =>
    call<VisitorBadgeScan>('upande_security.api.visitor_route.scan_visitor_badge', { reference, gate }),
  finalExitVisitor: (reference: string, gate?: string) =>
    call<VisitorFinalExit>('upande_security.api.visitor_route.final_exit_visitor', { reference, gate }),
  visitRoute: (appointment: string) =>
    call<VisitorRoute>('upande_security.api.visitor_route.visit_route', { appointment }),
  scanContractorBadge: (reference: string, gate?: string) =>
    call<ContractorBadgeScan>('upande_security.api.contractor_badge.scan_contractor_badge', { reference, gate }),
  checkOutBadgeItems: (badge: string, itemsOut: string[], extra_items?: ExitExtraItem[]) =>
    call<{ badge: string; not_seen_leaving: string[] }>(
      'upande_security.api.contractor_badge.check_out_badge_items',
      { badge, items_out: itemsOut, ...(extra_items?.length ? { extra_items } : {}) },
    ),
  stepOutStaffItems: (record: string, itemsOut: string[], extra_items?: ExitExtraItem[]) =>
    call<{ record: string; taken_out: number; left_with_document: string[] }>(
      'upande_security.api.gate_belongings.step_out_staff_items',
      { record, items_out: itemsOut, ...(extra_items?.length ? { extra_items } : {}) },
    ),
  stepInStaffItems: (record: string, itemsIn: string[], newItems: { item: string; qty?: number }[]) =>
    call<{ record: string; back_inside: number; added: string[] }>(
      'upande_security.api.gate_belongings.step_in_staff_items',
      { record, items_in: itemsIn, new_items: newItems },
    ),
  checkInBadgeItems: (badge: string, itemsIn: string[], newItems: { item: string; qty?: number }[]) =>
    call<{ badge: string; back_inside: number; added: string[] }>(
      'upande_security.api.contractor_badge.check_in_badge_items',
      { badge, items_in: itemsIn, new_items: newItems },
    ),
  leaveForGood: (badge: string) =>
    call<{
      badge: string;
      holder_name: string;
      not_seen_leaving: string[];
      still_on_site: number;
      visit_checked_out: boolean;
    }>('upande_security.api.contractor_badge.leave_for_good', { badge }),
  issueBadgesToCrew: (appointment: string) =>
    call<IssueBadgesToCrewResult>('upande_security.api.contractor_badge.issue_badges_to_crew', { appointment }),
  contractorBadgesForVisit: (appointment: string) =>
    call<ContractorVisitBadges>('upande_security.api.contractor_badge.badges_for_visit', { appointment }),
  getStaffItems: (record: string) =>
    call<StaffItems>('upande_security.api.gate_belongings.get_staff_items', { record }),
  saveStaffItems: (record: string, items: VisitCarriedItem[]) =>
    call<StaffItems>('upande_security.api.gate_belongings.save_staff_items', { record, items }),
  checkOutStaffItems: (record: string, items_out: string[], extra_items?: ExitExtraItem[]) =>
    call<CheckOutStaffItemsResult>('upande_security.api.gate_belongings.check_out_staff_items', {
      record,
      items_out,
      ...(extra_items?.length ? { extra_items } : {}),
    }),
  checkInVisitor: (input: CheckInInput) => call<CheckInResult>('check_in_visitor', input),
  checkOutVisitor: (name: string, exit_gate?: string) =>
    call<CheckOutResult>('check_out_visitor', { name, exit_gate }),
  // `reference` is the scanned QR: it names the badge's farm, since every
  // farm numbers its badges from 1 (Karen 5 and Kapkolia 5 are different cards).
  issueVisitorBadge: (
    name: string,
    badge_number: string,
    reference?: string,
    holder?: { holder_name: string; holder_id_number?: string }
  ) =>
    call<IssueVisitorBadgeResult>('issue_visitor_badge', {
      name,
      badge_number,
      ...(reference ? { reference } : {}),
      ...(holder ?? {}),
    }),
  /** One passenger leaves for good: their badge comes back, the visit stays open. */
  passengerLeaves: (appointment: string, badge: string) =>
    call<{ badge_number: number; holder_name: string | null; badge_status: string; return_badge_to: string | null }>(
      'upande_security.api.visitor_route.passenger_leaves',
      { appointment, badge }
    ),
  visitPassengerBadges: (name: string) => call<VisitPassengerBadges>('upande_security.api.security_api.visit_passenger_badges', { name }),
  createWalkIn: (input: CreateWalkInInput) =>
    call<CreateWalkInResult>('create_walk_in', input),

  // Gate config — which gates a farm has (Security Ops Settings' Farm
  // Gates table), for the "which gate?" picker at entry/exit.
  getFarmGates: (farm: string) =>
    call<FarmGate[]>('upande_security.api.gate_movement.get_farm_gates', { farm }),
  // Every farm with its gates - the farm picker for logins linked to no farm.
  listGateFarms: () =>
    call<{ farm: string; gates: FarmGate[] }[]>('upande_security.api.gate_movement.list_gate_farms'),
  // Emergency switch away from the rostered post; logged and sent to the
  // security heads server-side.
  changeLocation: (farm: string, gate: string, reason: string) =>
    call<GuardLocation>('upande_security.api.gate_movement.change_location', { farm, gate, reason }),
  returnToRoster: () =>
    call<GuardLocation>('upande_security.api.gate_movement.return_to_roster'),

  // Staff attendance
  createStaffAttendance: (employee: string, vehiclePlate?: string, entryGate?: string, sticker?: string, department?: string) =>
    call<StaffAttendanceResult>('create_staff_attendance', {
      employee,
      sticker,
      vehicle_plate: vehiclePlate,
      entry_gate: entryGate,
      // Casuals, and permanent staff with no HR department: the one the
      // guard picked. Older servers ignore it.
      department,
    }),
  // Gate records a Security Head may still correct, and saving a correction.
  listGateCorrections: () => call<GateCorrectionList>('upande_security.api.gate_corrections.list_correctable'),
  saveGateCorrection: (kind: GateCorrectionKind, name: string, values: Record<string, string | number | null>) =>
    call<{ changed: string[] }>('upande_security.api.gate_corrections.save_correction', { kind, name, values }),
  // Kinds of Other Visit this site offers (Desk > Other Visit Type).
  listOtherVisitTypes: () =>
    call<{ name: string; description?: string }[]>('upande_security.utils.visitor_types.list_other_visit_types'),
  // Departments a guard can pick for a casual's sign-in (the guard's company).
  listDepartments: () =>
    call<{ name: string; label: string }[]>('upande_security.utils.staff_category.list_departments'),
  submitStaffAttendance: (name: string) =>
    call<StaffAttendanceResult>('submit_staff_attendance', { name }),
  checkOutStaffAttendance: (attendance_name: string, exit_gate?: string, sticker?: string) =>
    call<StaffCheckOutResult>('staff_gate_checkout', { attendance_name, exit_gate, sticker }),
  // Someone not on staff driving a staff vehicle (api/sticker_driver.py):
  // records their own entry or exit - the server works out which.
  recordStickerDriver: (input: { sticker: string; driver_name: string; id_number?: string; phone?: string; gate?: string }) =>
    call<{ direction: 'Entry' | 'Exit'; movement: string; farm: string; driver_name: string; plate_number: string; owner_name: string }>(
      'upande_security.api.sticker_driver.record_sticker_driver',
      input,
    ),
  // Staff currently checked in via this app specifically (custom_gate_app_entry=1),
  // not the general Attendance list — feeds the gate checkout picker.
  listCheckedInStaff: () => call<{ staff: CheckedInStaffRow[] }>('list_checked_in_staff'),
  // Both of these replace what used to be raw /api/resource/Attendance REST
  // calls from the client — Attendance's own DocPerm only grants read to
  // System Manager/HR User/HR Manager/the Employee role, none of which a
  // Gate Guard without an HR-linked Employee record (most external/
  // outsourced guards) ever has, so those calls threw a genuine 403 the
  // moment a staff match was picked — looked like a dead session, forced a
  // full logout. Server-side, permission-unchecked via frappe.get_all
  // (not get_list), matching list_checked_in_staff's existing pattern.
  // Return shape is intentionally loose here (not the full Attendance type
  // from lib/api/types.ts, which this file never imports) — callers cast,
  // same as createStaffAttendance/submitStaffAttendance above.
  getTodayAttendance: (employee: string) =>
    call<{ attendance: GateAttendanceRow | null }>('get_today_attendance', { employee }),
  listTodayStaffAttendance: () =>
    call<{ attendance: GateAttendanceRow[] }>('list_today_staff_attendance'),

  // Temp exit ("step out" / "return") — shared by the visitor/contractor
  // Inside list and the staff gate panel.
  setTempExit: (reference_doctype: TempExitDoctype, reference_name: string, direction: TempExitDirection) =>
    call<TempExitResult>('gate_temp_exit', { reference_doctype, reference_name, direction }),

  // Walk-in visitor history lookup (pre-fill from a past visit).
  getVisitorHistory: (query: string) =>
    call<VisitorHistoryResult>('get_visitor_history', { query }),

  // Contractor Personnel history lookup (pre-fill + lock a personnel row's
  // Full Name from a past visit, matched by exact id_number). No "today's
  // appointment" fast path — see get_contractor_personnel_history.py.
  getContractorPersonnelHistory: (id_number: string) =>
    call<ContractorPersonnelHistoryResult>('get_contractor_personnel_history', { id_number }),

  // Pending approvals
  pendingApprovals: () => call<PendingApprovalRow[]>('pending_approvals'),
  // Today's visits plus everyone inside; `search` looks across every day.
  approvedAppointments: (search?: string) =>
    call<ApprovedAppointmentRow[]>('approved_appointments', search ? { search } : {}),
  gateActivity: () => call<GateActivityRow[]>('gate_activity'),
  // Command Center patrol map: farm outlines and playback.
  farmBoundaryShapes: () => call<FarmBoundaryShape[]>('farm_boundary_shapes'),
  patrolPlayback: (args: { farm: string; from_datetime: string; to_datetime: string; guard?: string }) =>
    call<PatrolPlayback>('patrol_playback', args),
  // Security messages between guards and supervisors.
  listConversations: () => call<ConversationRow[]>('list_conversations'),
  getMessages: (conversation: string, before?: string) =>
    call<ConversationThread>('get_messages', before ? { conversation, before } : { conversation }),
  sendMessage: (args: { body: string; conversation?: string; to?: string | string[] }) =>
    call<{ conversation: string; message: ChatMessage }>('send_message', args),
  markConversationRead: (conversation: string) => call<{ ok: boolean }>('mark_conversation_read', { conversation }),
  messageContacts: (query?: string) => call<MessageContact[]>('message_contacts', query ? { query } : {}),
  messageFarmGuards: (farm: string, body?: string) =>
    call<{ conversation: string }>('message_farm_guards', body ? { farm, body } : { farm }),
  unreadMessages: () => call<{ unread: number }>('unread_messages'),
  // Command Center guard performance: the Security Dashboard's ranking.
  guardRanking: (args: { period: GuardRankingPeriod; half?: GuardRankingHalf; farm?: string; company?: string }) =>
    call<GuardRankingResult>('guard_ranking', args),

  // Reports (security management dashboard)
  securityReport: (
    tab: ReportTab,
    from_date: string,
    to_date: string,
    filters: SecurityReportFilters = {},
  ) =>
    call<SecurityReport>('security_report', {
      tab,
      from_date,
      to_date,
      farm: filters.farm || undefined,
      location: filters.location || undefined,
    }),

  // Incidents
  listIncidentCategories: () => call<IncidentCategory[]>('list_incident_categories'),
  createIncident: (input: CreateIncidentInput) =>
    call<CreatedIncident>('create_incident', input),
  myIncidents: () => call<IncidentSummary[]>('my_incidents'),
  listIncidents: (input: ListIncidentsInput = {}) =>
    call<IncidentSummary[]>('list_incidents', input),

  // Gate Dispatch Verification — config-driven gate check of trucks
  // against a Dispatch Form (or any future dispatch doctype). Read-only
  // against the source document; the server owns authorization checks.
  //
  // Full dotted path required, NOT the bare method name: these are plain
  // @frappe.whitelist() functions in api/gate_dispatch.py, not Server
  // Script api_methods. Frappe's /api/method/<cmd> resolver only resolves
  // bare names via the Server Script map (get_server_script_map()["_api"])
  // or a frappe.handler globals() lookup for legacy shorthand — neither
  // covers a plain app module function, so the bare name 404s with
  // "Failed to get method for command ...". Verified directly against
  // execute_cmd(): the bare name fails to resolve at all; the dotted path
  // resolves and calls the function correctly.
  searchDispatchForGate: (reference: string) =>
    call<DispatchSearchResult>('upande_security.api.gate_dispatch.search_dispatch_for_gate', {
      reference,
    }),
  searchGoodsMovement: (reference: string) =>
    call<GoodsSearchResult>('upande_security.api.gate_goods_movement.search_goods_movement', { reference }),
  recordGoodsMovement: (input: RecordGoodsInput) =>
    call<VerifyDispatchResult & { movement_type: GoodsMovementType; direction: 'Exit' | 'Arrival' }>(
      'upande_security.api.gate_goods_movement.record_goods_movement',
      input
    ),
  verifyDispatchAtGate: (input: VerifyDispatchInput) =>
    call<VerifyDispatchResult>('upande_security.api.gate_dispatch.verify_dispatch_at_gate', input),
  // Releases every related_by_vehicle document the guard additionally
  // selected alongside the one they scanned — one shared vehicle/driver,
  // one guard action. The primary scanned document is verified separately
  // via verifyDispatchAtGate above (its own item_checks flow); this call
  // is only ever for the OTHER references on the same truck.
  verifyDispatchAtGateBulk: (input: {
    references: string[];
    gate_verification_status: GateVerificationStatus;
    remarks?: string;
    gate_arrival_time?: string;
    vehicle_no?: string;
    driver_name?: string;
    gate?: string;
  }) =>
    call<VerifyDispatchBulkResult>(
      'upande_security.api.gate_dispatch.verify_dispatch_at_gate_bulk',
      input,
    ),

  // Gate Receiving Verification — inbound supplier deliveries checked
  // against Purchase Order. Read-only against the source document; the
  // server owns the active-supplier / authorized-status checks. Same
  // full-dotted-path requirement as Gate Dispatch Verification above —
  // api/gate_receiving.py is a plain module, not a Server Script.
  //
  // NOTE: backend rename from gate_delivery -> gate_receiving (and
  // search_delivery_for_gate -> search_receiving_for_gate, etc.) was done
  // in a parallel security-backend task. These dotted paths follow the
  // same naming convention already established for gate_dispatch — double
  // check them against what the backend agent actually landed on before
  // shipping.
  searchReceivingForGate: (reference: string) =>
    call<ReceivingSearchResult>('upande_security.api.gate_receiving.search_receiving_for_gate', {
      reference,
    }),
  supplierMatches: (query: string) =>
    call<SupplierMatch[]>('upande_security.api.gate_receiving.supplier_matches', { query }),
  supplierPurchaseOrders: (supplier: string) =>
    call<SupplierPurchaseOrder[]>('upande_security.api.gate_receiving.supplier_purchase_orders', { supplier }),
  verifyReceivingAtGate: (input: VerifyReceivingInput) =>
    call<VerifyReceivingResult>('upande_security.api.gate_receiving.verify_receiving_at_gate', input),
  confirmReceivingDeparture: (name: string, exit?: ReceivingExitCheck) =>
    call<ConfirmReceivingDepartureResult>(
      'upande_security.api.gate_receiving.confirm_receiving_departure',
      exit ? { name, ...exit } : { name },
    ),
  listReceivingsAwaitingDeparture: () =>
    call<ReceivingAwaitingTruck[]>('upande_security.api.gate_receiving.list_receivings_awaiting_departure'),
  checkReceivingReceipt: (name: string, receipt: string) =>
    call<ReceivingReceiptCheck>('upande_security.api.gate_receiving.check_receiving_receipt', { name, receipt }),
  getReceivingDeparture: (name: string) =>
    call<ReceivingDeparture>('upande_security.api.gate_receiving.get_receiving_departure', { name }),
  // Issues a Supplier Badge to the supplier behind an already-verified
  // Gate Receiving Verification record, so a future delivery from the
  // same supplier can be found by scanning the badge instead of typing
  // the PO/name again. Released back to Available by
  // confirmReceivingDeparture above.
  issueSupplierBadgeForReceiving: (name: string, badge_number: string) =>
    call<IssueSupplierBadgeForReceivingResult>(
      'upande_security.api.gate_receiving.issue_supplier_badge_for_receiving',
      { name, badge_number },
    ),

  // Gate Vehicle Verification — company vehicles/tractors checked against
  // their task document. Same full-dotted-path requirement as the dispatch
  // and receiving verbs above: api/gate_vehicle.py is a plain module, not a
  // Server Script.
  searchVehicleTaskForGate: (reference: string) =>
    call<VehicleTaskSearchResult>(
      'upande_security.api.gate_vehicle.search_vehicle_task_for_gate',
      { reference },
    ),
  verifyVehicleTaskAtGate: (input: VerifyVehicleTaskInput) =>
    call<VerifyVehicleTaskResult>(
      'upande_security.api.gate_vehicle.verify_vehicle_task_at_gate',
      input,
    ),

  // Customer appointment booking — book a future visit ahead of time
  // (Gate tab's "Book Visit" chip). Bare Server Script api_method names,
  // same convention as searchContractor/createWalkIn above.
  searchCustomers: (query: string) =>
    call<CustomerSearchHit[]>('search_customers', { query }),
  bookCustomerAppointment: (input: BookCustomerAppointmentInput) =>
    call<BookCustomerAppointmentResult>('book_customer_appointment', input),
  // Visit purposes from a site's stopgap Server Script (until its server sends
  // visit_purposes with the session). Sites without it: the call fails, and
  // Purpose stays free text.
  visitPurposes: () => call<string[]>('visit_purposes'),
  // Other Visit: find the service provider - Supplier list, or one keyed in
  // on an earlier visit (never added to Supplier).
  searchServiceProviders: (query: string) =>
    call<ServiceProvider[]>('upande_security.api.service_providers.search_service_providers', { query }),
  // My Visitors (host's own view) - upande_security.api.visit_review.
  myVisits: () => call<MyVisitsResult>('upande_security.api.visit_review.my_visits'),
  reviewVisit: (input: ReviewVisitInput) =>
    call<{ name: string; workflow_state: string; scheduled_time: string | null }>(
      'upande_security.api.visit_review.review_visit',
      input,
    ),
  hostBookVisit: (input: HostBookVisitInput) =>
    call<HostBookVisitResult>('upande_security.api.visit_review.host_book_visit', input),

  // Occurrence Book & shift handover. Guards act on their own post; the
  // server scopes everything (api/occurrence_book.py).
  obList: (input: { farm?: string; date?: string; hours?: number } = {}) => call<ObList>('upande_security.api.occurrence_book.list_entries', input),
  obAdd: (input: { category: string; details: string; correction_of?: string; incident?: string }) =>
    call<ObEntry>('upande_security.api.occurrence_book.add_entry', input),
  handoverPrepare: () => call<HandoverPrep>('upande_security.api.occurrence_book.prepare_handover'),
  handoverSubmit: (incoming_user: string, items: HandoverItem[], notes: string, post?: string) =>
    call<Handover>('upande_security.api.occurrence_book.submit_handover', {
      incoming_user,
      items: JSON.stringify(items),
      notes,
      ...(post ? { post } : {}),
    }),
  /** Search the person taking over when the roster lists nobody / the wrong person. */
  handoverSearch: (query: string) =>
    call<HandoverSearchHit[]>('upande_security.api.occurrence_book.search_handover_guards', { query }),
  /** Security Head hands their duty to the next Security Head. */
  headHandoverPrepare: () => call<HeadHandoverPrep>('upande_security.api.occurrence_book.prepare_head_handover'),
  headHandoverSubmit: (incoming_user: string, items: HandoverItem[], notes: string) =>
    call<Handover>('upande_security.api.occurrence_book.submit_head_handover', {
      incoming_user,
      items: JSON.stringify(items),
      notes,
    }),
  handoverCancel: (name: string) => call<Handover>('upande_security.api.occurrence_book.cancel_handover', { name }),
  handoverMine: () => call<{ to_take_over: Handover[]; mine: Handover[] }>('upande_security.api.occurrence_book.my_handovers'),
  handoverGet: (name: string) => call<Handover>('upande_security.api.occurrence_book.get_handover', { name }),
  handoverRespond: (name: string, accept: boolean, items: { item: string; received: boolean; remark?: string }[], note: string) =>
    call<Handover>('upande_security.api.occurrence_book.respond_handover', { name, accept: accept ? 1 : 0, items: JSON.stringify(items), note }),
  handoverBoard: (input: { farm?: string; date?: string; status?: string } = {}) =>
    call<Handover[]>('upande_security.api.occurrence_book.handover_board', input),

  // Command Center — CCTV. Server-side checks on every call (cctv/tokens.py).
  cctvAccess: () => call<CctvAccess>('upande_security.cctv.tokens.my_access'),
  cctvCameras: (farm?: string) => call<CctvCamera[]>('upande_security.cctv.tokens.list_cameras', { farm }),
  cctvLiveTicket: (camera: string, profile: 'sub' | 'main' = 'sub') =>
    call<CctvStreamTicket>('upande_security.cctv.tokens.get_live_token', { camera, profile }),
  cctvPlayback: (camera: string, start: string, end: string) =>
    call<CctvStreamTicket>('upande_security.cctv.tokens.get_playback_session', { camera, start, end, source: 'Manual' }),
  cctvEndLive: (token_id: string) => call<boolean>('upande_security.cctv.tokens.end_live_view', { token_id }),

  // Command Center — Supplier Badges: list, plus edit/issue in one verb
  // (issuing = supplier + company + status="Active" on a currently
  // "Unassigned" badge, no separate action).
  listSupplierBadges: (input: ListSupplierBadgesInput = {}) =>
    call<SupplierBadgeRow[]>('list_supplier_badges', input),
  updateSupplierBadge: (input: UpdateSupplierBadgeInput) =>
    call<UpdateSupplierBadgeResult>('update_supplier_badge', input),

  // Command Center — Shift Planning edit. See UpdateShiftAssignmentInput's
  // header comment for the Internal-Guard read-only-dates/times case.
  updateShiftAssignment: (input: UpdateShiftAssignmentInput) =>
    call<UpdateShiftAssignmentResult>('update_shift_assignment', input),

  // Command Center — incident review (status transition + resolution
  // notes), separate from the guard-facing createIncident filing flow.
  updateIncident: (input: UpdateIncidentInput) =>
    call<UpdateIncidentResult>('update_incident', input),

  // Command Center — Security Ops Settings.
  getSecurityOpsSettings: () => call<SecurityOpsSettings>('get_security_ops_settings'),
  updateSecurityOpsSettings: (input: UpdateSecurityOpsSettingsInput) =>
    call<UpdateSecurityOpsSettingsResult>('update_security_ops_settings', input),
  // Command Center — Operations dashboard (dashboard_v2, shared with the web).
  opsBootstrap: () => call<OpsBootstrap>(OPS + 'bootstrap'),
  opsVisitorBoard: (bucket: OpsBucket, scope: OpsScope = {}) =>
    call<OpsVisitorBoard>(OPS + 'visitor_board', { bucket, ...scope }),
  opsCheckOutVisitor: (name: string) => call<{ ok: boolean }>(OPS + 'check_out_visitor', { name }),
  opsCheckInVisitor: (name: string) => call<{ ok: boolean }>(OPS + 'check_in_visitor', { name }),
  opsGateLog: (kind: OpsGateLogKind, scope: OpsScope = {}) => call<OpsGateLog>(OPS + 'gate_log', { kind, ...scope }),
  opsStaffMovements: (from_date: string, to_date: string) =>
    call<{ staff: OpsStaffMove[] }>('upande_security.api.security_api.list_staff_movements', { from_date, to_date }),
  opsGateMovements: (input: OpsScope & { party_type?: string; inside?: number }) =>
    call<OpsGateMovements>(OPS + 'staff_movements', input),
  /** Visits waiting for review that this user may act on (Security Head,
   *  Visit Approver), with the workflow actions open to them. */
  reviewQueue: () => call<ReviewQueueVisit[]>('upande_security.api.visit_review.review_queue'),
  opsIncidentBoard: (scope: OpsScope & { status?: string }) => call<OpsIncidentBoard>(OPS + 'incident_board', scope),
  opsIncidentDetail: (name: string) => call<OpsIncidentDetail>(OPS + 'incident_detail', { name }),
  opsUpdateIncident: (input: { name: string; status?: string; resolution?: string; corrective_actions?: string }) =>
    call<{ ok: boolean }>(OPS + 'update_incident', input),
  opsAccessAlerts: (scope: OpsScope & { attempt_type?: string }) => call<OpsAlerts>(OPS + 'access_alerts', scope),
  opsWatchlist: (status: 'Active' | 'Inactive', search?: string) =>
    call<OpsWatchBoard>(OPS + 'watchlist_board', { status, search, page_length: 100 }),
  opsWatchActivity: (watchlist: string) =>
    call<{ total: number; rows: OpsWatchActivity[] }>(OPS + 'watchlist_activity', { watchlist }),
  opsSaveWatchEntry: (data: Record<string, string | number | null>) =>
    call<{ ok: boolean; name: string; status: string }>(OPS + 'save_watchlist_entry', { data: JSON.stringify(data) }),
  opsBadgeBoard: (scope: OpsScope & { badge_type?: string; status?: string }) => call<OpsBadgeBoard>(OPS + 'badge_board', scope),
  opsSetBadgeStatus: (name: string, status: 'Available' | 'Lost') => call<{ ok: boolean }>(OPS + 'set_badge_status', { name, status }),
  opsStickerBoard: (scope: OpsScope & { status?: string }) => call<OpsStickerBoard>(OPS + 'sticker_board', scope),
  opsSetStickerStatus: (name: string, status: string) => call<{ ok: boolean }>(OPS + 'set_sticker_status', { name, status }),
  opsPersonalItems: (scope: OpsScope & { exit_status?: string }) => call<OpsItems>(OPS + 'personal_items', scope),
  opsSetItemExit: (name: string, exit_status: string, note?: string) =>
    call<{ ok: boolean }>(OPS + 'set_item_exit', { name, exit_status, note }),
};
