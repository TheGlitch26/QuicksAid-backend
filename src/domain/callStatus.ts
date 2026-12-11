// The call status machine, ported from frontend/src/core/data/callStatus.js and mockApi.js (moveTo, ALLOWED).
// Every text here is an Azerbaijani template the frontend translates (keys in frontend/src/core/i18n/en.js);
// {placeholders} are filled from the event's or notification's params.

export const CALL_STATUSES = ['pending', 'accepted', 'on-way', 'arrived', 'hosp-request', 'hosp-selected', 'transporting', 'closed'] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];

export const OUTCOMES = ['done', 'hospitalized', 'refused', 'doctor-refused'] as const;
export type CallOutcome = (typeof OUTCOMES)[number];
export const REFUSALS: readonly string[] = ['refused', 'doctor-refused'];

/** The crew is busy with the call: it cannot be suggested for another one (Ambulance.activeCall). */
export const CREW_BUSY: readonly string[] = ['on-way', 'arrived', 'hosp-request', 'hosp-selected', 'transporting'];
/** The crew is with the patient: a refusal here is "Həkimə imtina", before it "Xəstə imtina etdi". */
export const ON_SCENE: readonly string[] = ['arrived', 'hosp-request', 'hosp-selected', 'transporting'];
/** The citizen may cancel only before the crew arrives. */
export const CANCELLABLE: readonly string[] = ['pending', 'accepted', 'on-way'];
/** The crew's ETA still means something (it is recalculated when the place changes). */
export const ETA_STATUSES: readonly string[] = ['pending', 'accepted', 'on-way'];

/** Which step may follow which (server rule). "closed" is always allowed. */
export const ALLOWED: Record<string, readonly string[]> = {
  pending: ['accepted', 'closed'],
  accepted: ['on-way', 'closed'],
  // The doctor may ask for hospitalisation by radio before "arrived" is recorded.
  'on-way': ['arrived', 'hosp-request', 'closed'],
  arrived: ['hosp-request', 'closed'],
  'hosp-request': ['hosp-selected', 'closed'],
  'hosp-selected': ['transporting', 'closed'],
  transporting: ['closed'],
};

/**
 * The crew tablet's buttons (frontend callStatus.js → CREW_STEPS): the only steps a crew may record.
 * The dispatcher answers hosp-request (hosp-selected, or arrived when hospitalisation is refused).
 */
export const CREW_STEPS: Record<string, ReadonlyArray<{ status: string; outcome: CallOutcome | null }>> = {
  'on-way': [{ status: 'arrived', outcome: null }],
  arrived: [
    { status: 'closed', outcome: 'done' },
    { status: 'hosp-request', outcome: null },
  ],
  'hosp-selected': [{ status: 'transporting', outcome: null }],
  transporting: [{ status: 'closed', outcome: 'hospitalized' }],
};

export const crewStepAllowed = (status: string, patch: { status?: string | undefined; outcome?: string | undefined }) =>
  (CREW_STEPS[status] ?? []).some((step) => step.status === patch.status && step.outcome === (patch.status === 'closed' ? (patch.outcome ?? null) : null));

/** A tablet sees its calls from "on-way" on, and the ones it worked that closed in the last CREW_DONE_MS. */
export const CREW_VISIBLE: readonly string[] = [...CREW_BUSY, 'closed'];
export const CREW_DONE_MS = 24 * 60 * 60_000;

/** The state shown to people: the status, or for a closed call its outcome (or "cancelled"). */
export type CallState = Exclude<CallStatus, 'closed'> | CallOutcome | 'cancelled';
export const stateOf = (call: { status: string; outcome: string | null; cancelled: boolean }): CallState =>
  (call.status === 'closed' ? (call.cancelled ? 'cancelled' : (call.outcome ?? 'done')) : call.status) as CallState;

/** callStatus.js → CALL_STATES labels: notification titles for the citizen and family. */
export const STATE_LABELS: Record<CallState, string> = {
  pending: 'Gözləmədə',
  accepted: 'Qəbul edildi',
  'on-way': 'Yoldadır',
  arrived: 'Yerə çatdı',
  'hosp-request': 'Hospitalizasiya icazəsi istənib',
  'hosp-selected': 'Xəstəxana seçildi',
  transporting: 'Xəstəxanaya aparılır',
  done: 'Tamamlandı',
  hospitalized: 'Xəstəxanaya təhvil verildi',
  refused: 'Xəstə imtina etdi',
  'doctor-refused': 'Həkimə imtina',
  cancelled: 'Ləğv edilib',
};

/** Timeline text of a status change (event type = the new status). */
export const STATUS_TEXT: Record<string, string> = {
  accepted: 'Dispetçer qəbul etdi: {name}',
  'on-way': '{unit} yola salındı',
  arrived: 'Ekipaj yerə çatdı',
  'hosp-request': 'Ekipaj hospitalizasiya üçün icazə istəyir',
  'hosp-selected': 'Xəstəxana seçildi: {hospital}',
  transporting: 'Xəstə xəstəxanaya aparılır',
  done: 'Çağırış bağlandı',
  hospitalized: 'Xəstə xəstəxanaya təhvil verildi',
  refused: 'Xəstə imtina etdi. İmtina edən: {by}',
  'doctor-refused': 'Həkimə imtina. İmtina edən: {by}',
};

/** Notification body for the citizen on a status change (title = STATE_LABELS). */
export const CITIZEN_BODY: Record<string, string> = {
  accepted: 'Dispetçer çağırışınızı qəbul etdi. Ekipaj təyin olunur.',
  'on-way': 'Ekipaj {unit} yoldadır.',
  arrived: 'Ekipaj {unit} yerə çatdı.',
  'hosp-request': 'Ekipaj xəstəni xəstəxanaya aparmaq üçün icazə istəyir.',
  'hosp-selected': 'Xəstəxana: {hospital}.',
  transporting: 'Təyinat: {hospital}.',
  done: 'Çağırış bağlandı. Xidməti qiymətləndirə bilərsiniz.',
  hospitalized: 'Xəstəxana: {hospital}. Çağırış bağlandı.',
  refused: 'Çağırış bağlandı.',
  'doctor-refused': 'Çağırış bağlandı.',
};

/** Other timeline texts (mockApi.js). */
export const EVENT_TEXT = {
  createdApp: 'Çağırış göndərildi: {service}',
  createdPhone: 'Zəng qəbul edildi, çağırış yaradıldı',
  cancelled: 'İstifadəçi çağırışı ləğv etdi',
  transfer: 'Çağırış ötürüldü: {from} → {to}',
  addressChanged: 'Ünvan dəyişdirildi: {address}',
  pointChanged: 'Hadisə yeri dəqiqləşdirildi: {lat}, {lng}',
  detailsChanged: 'Məlumat düzəldildi: {fields}',
  waitAdded: 'Ekipaj gözləmə siyahısına əlavə edildi',
  waitRemoved: 'Ekipaj gözləmə siyahısından çıxarıldı',
  provider: 'Briqada tipi: {provider}',
  service: 'Xidmət: {service}',
  hospital: 'Xəstəxana: {hospital}',
  assigned: 'Ekipaj təyin edildi: {unit}',
  levelChanged: 'Dərəcə dəyişdirildi: {from} → {to}. Səbəb: {reason}',
  levelConfirmed: 'Dərəcə təsdiqləndi: {level}',
  hospDenied: 'Hospitalizasiya icazəsi verilmədi: yerində yardım',
  manualClose: 'Dispetçer əl ilə bağladı. Səbəb: {reason}',
} as const;

export const PROVIDER_LABELS: Record<string, string> = { government: 'Dövlət', private: 'Özəl' };

/** reference.js → SPECIALTIES (home doctor). */
export const SPECIALTIES: Record<string, string> = {
  therapist: 'Terapevt',
  pediatrician: 'Pediatr',
  cardiologist: 'Kardioloq',
  neurologist: 'Nevroloq',
  ent: 'LOR',
  traumatologist: 'Travmatoloq',
  auto: 'Bilmirəm, klinika seçsin',
};

/** reference.js → FAMILY_REPLIES: the answers a family member can send to an SOS. */
export const FAMILY_REPLIES: readonly string[] = ['Zəng edirəm', 'Yoldayam', '103-ə bildirdim'];
