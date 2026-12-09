// Demo calls, ported from frontend/src/core/data/mock.js (seedCall and the `calls` list): the dispatcher queues,
// the manager's overview, crews that are busy, and two past calls of the demo citizen. Times are relative to
// the moment the seed runs. The mock's x/y map positions become lat/lng with domain/geo.ts → toLatLng.
import type { Db } from '../db/prisma.js';
import { CALL_REASONS } from '../domain/reference.js';
import { toLatLng } from '../domain/geo.js';
import { calculateSeverity } from '../domain/triage.js';
import { placeholderIdPhoto } from '../lib/identity.js';
import { PROTOCOL_START, protocolOf, toRow, type Address, type CallData, type CallEvent, type MedicalShare } from '../modules/calls/model.js';
import { SEED_CITIZEN, SEED_STAFF } from './accounts.js';

const agoIso = (minutes: number, now: number) => new Date(now - minutes * 60_000).toISOString();
const staffName = (id: string) => SEED_STAFF.find((item) => item.id === id)?.name ?? 'Fəridə Dadaşova';
const symptomLabel = (id: string) => CALL_REASONS.find((item) => item.id === id)?.label ?? id;

interface Stages {
  accepted?: number;
  onWay?: number;
  arrived?: number;
  hospRequest?: number;
  hospSelected?: number;
  transporting?: number;
  closed?: number;
}

interface SeedCall {
  id: string;
  name: string;
  age: number;
  symptomId: string;
  severity: number;
  condition: string;
  location: string;
  x: number;
  y: number;
  provider: 'government' | 'private';
  hospitalId: string;
  ambulanceId: string;
  eta: number | null;
  /** Minutes ago the call came in; stages are minutes after that. */
  start: number;
  stages?: Stages;
  source?: 'app' | 'phone';
  dispatcherId?: string;
  outcome?: 'done' | 'hospitalized' | 'refused';
  userId?: string;
  phone?: string;
  service?: 'ambulance' | 'doctor';
  doctor?: { patientType: string; specialty: string };
  hospitalShort?: string;
  note?: string;
  reason?: string;
  summary?: string;
  duplicate?: boolean;
  voice?: { seconds: number; url: null };
  medical?: Partial<MedicalShare>;
  callerName?: string;
  address?: Address;
  /** Minutes ago the citizen rated it. */
  rating?: { stars: number; comment: string; ago: number };
}

const NIGAR = { userId: SEED_CITIZEN.id, name: SEED_CITIZEN.name, phone: SEED_CITIZEN.phone };

export const SEED_CALLS: SeedCall[] = [
  { id: 'sos-417', name: 'Aysel Məmmədova', age: 42, symptomId: 'chest', severity: 5, condition: 'Hipertoniya', location: 'Nərimanov, Fətəli Xan Xoyski 12', x: 58, y: 40, provider: 'government', hospitalId: 'gov-1', ambulanceId: 'TTY-07', eta: 6, start: 7, stages: { accepted: 1 }, voice: { seconds: 12, url: null }, medical: { blood: 'B(III) Rh+', allergies: 'Yoxdur', conditions: 'Hipertoniya', notes: 'Hər gün təzyiq dərmanı qəbul edir.' }, reason: 'Sinə ağrısı + xroniki hipertoniya', summary: 'Sinə ağrısı və riskli təzyiq tarixçəsi. Prioritetli cavab tövsiyə olunur.' },
  { id: 'sos-416', name: 'Elvin Quliyev', age: 29, symptomId: 'injury', severity: 4, condition: 'Qeyd yoxdur', location: 'Yasamal, Şərifzadə 41', x: 22, y: 54, provider: 'private', hospitalId: 'private-2', ambulanceId: 'TTY-03', eta: 5, start: 12, stages: { accepted: 2, onWay: 4 }, duplicate: true, reason: 'Travma + yaxınlıqda oxşar çağırış', summary: 'Yıxılma hadisəsi. Yaxınlıqda bənzər çağırış işarələnib.' },
  { id: 'sos-415', name: 'Rauf Əliyev', age: 67, symptomId: 'breath', severity: 5, condition: 'KOAH', location: 'Xətai, Əhmədli qəsəbəsi', x: 72, y: 72, provider: 'government', hospitalId: 'gov-2', ambulanceId: 'TTY-02', eta: 9, start: 19, stages: { accepted: 1 }, note: 'Atam nəfəs ala bilmir, dodaqları göyərib.', reason: 'Nəfəs darlığı + KOAH', summary: 'Nəfəs darlığı və KOAH qeyd olunub. Oksigen dəstəyi nəzərdən keçirilməlidir.' },
  // From the app, nobody has taken it yet (pending)
  { id: 'sos-418', name: 'Günay Kərimova', age: 34, symptomId: 'other', severity: 2, condition: 'Qeyd yoxdur', location: 'Nəsimi, Süleyman Rəhimov 109', x: 34, y: 44, provider: 'private', service: 'doctor', doctor: { patientType: 'child', specialty: 'pediatrician' }, hospitalId: 'private-1', ambulanceId: 'HK-01', eta: 18, start: 4, note: 'Uşaqda 2 gündür yüksək hərarət var, 38.6.', reason: 'Təcili olmayan xidmət: evə həkim çağırışı', summary: 'Evə həkim çağırışı: uşaq üçün pediatr istənilir.' },
  // In the hospitalisation phase (the manager's overview)
  { id: 'sos-414', name: 'Məhəmməd Talıbov', age: 61, symptomId: 'stroke', severity: 5, condition: 'Hipertoniya', location: 'Sabunçu, Bakıxanov qəsəbəsi', x: 64, y: 22, provider: 'government', hospitalId: 'gov-4', ambulanceId: 'TTY-21', eta: null, start: 34, dispatcherId: 'd-6', stages: { accepted: 1, onWay: 2, arrived: 14, hospRequest: 22 } },
  { id: 'ph-0412', source: 'phone', dispatcherId: 'd-10', name: 'Zərifə Abdullayeva', age: 79, symptomId: 'pressure', severity: 4, condition: 'Hipertoniya', location: 'Xətai rayonu, Babək prospekti 22, mənzil 14', x: 68, y: 62, provider: 'government', hospitalId: 'gov-1', hospitalShort: 'Respublika Təcili Yardım', ambulanceId: 'TTY-22', eta: null, start: 41, stages: { onWay: 2, arrived: 15, hospRequest: 24, hospSelected: 26 }, callerName: 'Qızı, Nərgiz', address: { districtId: 'xatai', street: 'Babək prospekti 22', apt: '14', landmark: 'Aptekin yanı' } },
  { id: 'ph-0410', source: 'phone', dispatcherId: 'd-2', name: 'Akif Məlikov', age: 52, symptomId: 'abdominal', severity: 3, condition: 'Qeyd yoxdur', location: 'Nizami rayonu, Qara Qarayev prospekti 81', x: 72, y: 50, provider: 'government', hospitalId: 'gov-2', hospitalShort: 'Şəhər Xəstəxanası №1', ambulanceId: 'TTY-23', eta: null, start: 52, stages: { onWay: 3, arrived: 16, hospRequest: 25, hospSelected: 27, transporting: 30 }, address: { districtId: 'nizami', street: 'Qara Qarayev prospekti 81' } },
  // An open call created from a phone call (phone dispatcher Orxan Quliyev)
  { id: 'ph-0415', source: 'phone', dispatcherId: 'd-2', name: 'Tamara Orlova', age: 84, symptomId: 'headache', severity: 2, condition: 'Hipertoniya', location: 'Xətai rayonu, Nobel prospekti 15, korpus 2, mərtəbə 3, mənzil 41', x: 66, y: 68, provider: 'government', hospitalId: 'gov-1', ambulanceId: 'TTY-24', eta: 12, start: 6, callerName: 'Özü', address: { districtId: 'xatai', street: 'Nobel prospekti 15', block: '2', floor: '3', apt: '41', landmark: 'Marketin üstü' } },
  { id: 'sos-409', name: 'Leyla Qasımova', age: 54, symptomId: 'chest', severity: 5, condition: 'Diabet', location: 'Səbail, İstiqlaliyyət 31', x: 40, y: 22, provider: 'government', hospitalId: 'gov-5', hospitalShort: 'Semaşko Tibb Mərkəzi', ambulanceId: 'TTY-07', eta: null, start: 95, outcome: 'hospitalized', stages: { accepted: 1, onWay: 3, arrived: 11, hospRequest: 19, hospSelected: 21, transporting: 23, closed: 42 }, rating: { stars: 5, comment: '', ago: 50 } },
  { id: 'sos-402', name: 'Tural Babayev', age: 36, symptomId: 'burn', severity: 3, condition: 'Qeyd yoxdur', location: 'Xətai, Babək prospekti 88', x: 64, y: 80, provider: 'private', hospitalId: 'private-3', ambulanceId: 'TTY-11', eta: null, start: 180, stages: { accepted: 2, onWay: 6, arrived: 19, closed: 55 }, rating: { stars: 4, comment: 'Tez gəldilər.', ago: 120 } },
  { id: 'sos-398', name: 'Səbinə Rzayeva', age: 71, symptomId: 'breath', severity: 5, condition: 'Diabet', location: 'Nəsimi, Azadlıq prospekti 54', x: 30, y: 30, provider: 'government', hospitalId: 'gov-3', ambulanceId: 'TTY-02', eta: null, start: 260, outcome: 'refused', stages: { accepted: 1, onWay: 2, arrived: 12, closed: 20 } },
  { id: 'sos-391', name: 'Kamal İsmayılov', age: 19, symptomId: 'injury', severity: 4, condition: 'Qeyd yoxdur', location: 'Nərimanov, Təbriz küçəsi 7', x: 80, y: 46, provider: 'private', hospitalId: 'private-1', ambulanceId: 'TTY-14', eta: null, start: 410, stages: { accepted: 2, onWay: 5, arrived: 14, closed: 61 }, rating: { stars: 5, comment: '', ago: 340 } },
  { id: 'ph-0401', source: 'phone', dispatcherId: 'd-11', name: 'Rasim Həsənli', age: 45, symptomId: 'fracture', severity: 3, condition: 'Qeyd yoxdur', location: 'Binəqədi rayonu, 8-ci mikrorayon', x: 30, y: 28, provider: 'government', hospitalId: 'gov-3', ambulanceId: 'TTY-05', eta: null, start: 150, outcome: 'hospitalized', stages: { onWay: 2, arrived: 14, hospRequest: 20, hospSelected: 21, transporting: 23, closed: 45 }, address: { districtId: 'binagadi', street: '8-ci mikrorayon' } },
  { id: 'ph-0398', source: 'phone', dispatcherId: 'd-2', name: 'Sona Vəliyeva', age: 33, symptomId: 'allergy', severity: 4, condition: 'Qeyd yoxdur', location: 'Yasamal rayonu, Şərifzadə küçəsi 12', x: 24, y: 56, provider: 'government', hospitalId: 'gov-1', ambulanceId: 'TTY-21', eta: null, start: 220, stages: { onWay: 1, arrived: 10, closed: 30 }, address: { districtId: 'yasamal', street: 'Şərifzadə küçəsi 12' } },
  { id: 'ph-0395', source: 'phone', dispatcherId: 'd-12', name: 'Fuad Kazımlı', age: 70, symptomId: 'pressure', severity: 4, condition: 'Hipertoniya', location: 'Suraxanı rayonu, Hövsan qəsəbəsi', x: 80, y: 32, provider: 'government', hospitalId: 'gov-2', ambulanceId: 'TTY-22', eta: null, start: 300, outcome: 'refused', stages: { onWay: 3, arrived: 18, closed: 26 }, address: { districtId: 'suraxani', street: 'Hövsan qəsəbəsi' } },
  // The demo citizen's past calls (SOS history)
  { id: 'sos-352', ...NIGAR, age: 31, symptomId: 'injury', severity: 4, condition: 'Miqren', location: 'Nərimanov, Atatürk prospekti 20', x: 46, y: 60, provider: 'government', hospitalId: 'gov-1', ambulanceId: 'TTY-07', eta: null, start: 2960, stages: { accepted: 1, onWay: 4, arrived: 13, closed: 50 }, rating: { stars: 5, comment: 'Briqada çox diqqətli idi.', ago: 2900 } },
  { id: 'sos-301', ...NIGAR, age: 31, symptomId: 'burn', severity: 3, condition: 'Miqren', location: 'Nərimanov, Atatürk prospekti 20', x: 46, y: 60, provider: 'private', hospitalId: 'private-1', ambulanceId: 'TTY-03', eta: null, start: 12900, stages: { accepted: 2, onWay: 6, arrived: 15, closed: 44 }, rating: { stars: 4, comment: '', ago: 12800 } },
];

/** mock.js → seedCall. `index` gives the protocol (260070301…) and a made-up phone number. */
export function seedCallData(seed: SeedCall, index: number, now = Date.now()): CallData {
  const { stages = {}, start, source = 'app', dispatcherId = 'd-1', outcome = 'done' } = seed;
  const actor = staffName(dispatcherId);
  const unit = seed.ambulanceId;
  let n = 0;
  const event = (type: string, after: number, by: string, text: string, params: Record<string, unknown> | null = null): CallEvent => ({
    id: `e-${seed.id}-${(n += 1)}`,
    type,
    at: agoIso(start - after, now),
    actor: by,
    text,
    params,
  });
  const events = [event('created', 0, source === 'phone' ? actor : seed.name, source === 'phone' ? 'Zəng qəbul edildi, çağırış yaradıldı' : 'SOS göndərildi')];
  if (stages.accepted != null) events.push(event('accepted', stages.accepted, actor, 'Dispetçer qəbul etdi: {name}', { name: actor }));
  if (stages.onWay != null) events.push(event('on-way', stages.onWay, actor, '{unit} yola salındı', { unit }));
  if (stages.arrived != null) events.push(event('arrived', stages.arrived, unit, 'Ekipaj yerə çatdı'));
  if (stages.hospRequest != null) events.push(event('hosp-request', stages.hospRequest, unit, 'Ekipaj hospitalizasiya üçün icazə istəyir'));
  if (stages.hospSelected != null) events.push(event('hosp-selected', stages.hospSelected, actor, 'Xəstəxana seçildi: {hospital}', { hospital: seed.hospitalShort ?? '' }));
  if (stages.transporting != null) events.push(event('transporting', stages.transporting, unit, 'Xəstə xəstəxanaya aparılır'));
  if (stages.closed != null) {
    const text = outcome === 'refused' ? 'Xəstə təcili yardımdan imtina etdi' : outcome === 'hospitalized' ? 'Xəstə xəstəxanaya təhvil verildi' : 'Çağırış bağlandı';
    events.push(event('closed', stages.closed, actor, text));
  }
  const status =
    stages.closed != null ? 'closed'
    : stages.transporting != null ? 'transporting'
    : stages.hospSelected != null ? 'hosp-selected'
    : stages.hospRequest != null ? 'hosp-request'
    : stages.arrived != null ? 'arrived'
    : stages.onWay != null ? 'on-way'
    : stages.accepted != null || source === 'phone' ? 'accepted'
    : 'pending';
  const triage = calculateSeverity(seed.symptomId, seed.condition, seed.note ?? '');
  const k = index + 1;
  const phone = seed.phone ?? `+994 50 ${String(400 + k * 7).padStart(3, '0')} ${String(10 + ((k * 13) % 89)).padStart(2, '0')} ${String(20 + ((k * 17) % 79)).padStart(2, '0')}`;
  const createdAt = agoIso(start, now);
  const point = toLatLng(seed);
  const medical = seed.medical ? { blood: '', allergies: '', conditions: '', notes: '', permanentMedications: '', records: [], ...seed.medical } : null;

  return {
    id: seed.id,
    protocol: protocolOf(PROTOCOL_START - 117 + k), // 260070301 …
    source,
    status,
    outcome: status === 'closed' ? outcome : null,
    cancelled: false,
    createdAt,
    userId: seed.userId ?? null,
    dispatcherId: status === 'pending' ? null : dispatcherId,
    dispatcherName: status === 'pending' ? null : actor,
    name: seed.name,
    age: seed.age,
    gender: null,
    birthDate: null,
    fin: null,
    photo: source === 'app' ? placeholderIdPhoto(seed.name) : null,
    phone,
    callerName: seed.callerName ?? null,
    callerPhone: source === 'phone' ? phone : null,
    callerExtra: null,
    forOther: null,
    symptomId: seed.symptomId,
    symptom: symptomLabel(seed.symptomId),
    severity: seed.severity,
    suggestedSeverity: seed.severity,
    severityConfirmed: !['pending', 'accepted'].includes(status),
    redFlag: triage.redFlag,
    triageFlags: triage.flags,
    reason: seed.reason ?? `${symptomLabel(seed.symptomId)} · nümunə triage qaydası`,
    summary: seed.summary ?? `${symptomLabel(seed.symptomId)} üçün çağırış.`,
    condition: seed.condition,
    location: seed.location,
    lat: point.lat,
    lng: point.lng,
    address: seed.address ? { building: '', block: '', floor: '', apt: '', landmark: '', ...seed.address } : null,
    provider: seed.provider,
    service: seed.service ?? 'ambulance',
    doctor: seed.doctor ?? null,
    hospitalId: seed.hospitalId,
    ambulanceId: seed.ambulanceId,
    eta: seed.eta,
    waitingCrew: null,
    refusal: null,
    manualClose: null,
    duplicate: seed.duplicate ?? false,
    note: seed.note ?? '',
    voice: seed.voice ?? null,
    medical,
    events,
    messages: seed.note ? [{ id: `cm-${seed.id}-1`, from: 'user', text: seed.note, voice: null, at: createdAt }] : [],
    notes: [],
    familyReplies: [],
    rating: seed.rating ? { stars: seed.rating.stars, comment: seed.rating.comment, at: agoIso(seed.rating.ago, now) } : null,
  };
}

/** Creates the demo calls that are missing and makes sure new calls get protocols after them. */
export async function seedCalls(db: Db) {
  const now = Date.now();
  await db.call.createMany({ skipDuplicates: true, data: SEED_CALLS.map((seed, index) => toRow(seedCallData(seed, index, now))) });
  await db.counter.upsert({ where: { name: 'protocol' }, create: { name: 'protocol', value: PROTOCOL_START }, update: {} });
}
