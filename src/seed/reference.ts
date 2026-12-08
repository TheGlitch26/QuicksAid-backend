// Hospitals, crews, pharmacies and the call-type catalogue, ported from frontend/src/core/data/mock.js.
// The mock places things with x/y (% of its demo map); they are converted to lat/lng here once.
import type { Db } from '../db/prisma.js';
import type { AmbulanceStatus, EmergencyStatus, Provider, ServiceType } from '../generated/prisma/client.js';
import { toLatLng } from '../domain/geo.js';
import { CALL_REASONS, OTHER_REASON_ID, SYMPTOMS } from '../domain/reference.js';
import { TRIAGE_RULES } from '../domain/triage.js';

type H = [id: string, type: Provider, name: string, short: string, address: string, emergency: EmergencyStatus, x: number, y: number];
const HOSPITALS: H[] = [
  ['gov-1', 'government', 'Respublika Təcili Yardım Xəstəxanası', 'Respublika Təcili Yardım', 'Xətai prospekti 19', 'open', 38, 34],
  ['gov-2', 'government', 'Mərkəzi Şəhər Xəstəxanası №1', 'Şəhər Xəstəxanası №1', 'Nərimanov küçəsi 76', 'open', 62, 58],
  ['gov-3', 'government', 'Kliniki Tibbi Mərkəz', 'Kliniki Tibbi Mərkəz', 'Səməd Vurğun küçəsi 25', 'limited', 24, 66],
  ['gov-4', 'government', '1 saylı Uşaq Klinikası', '1 saylı Uşaq Klinikası', 'Bakıxanov küçəsi 12', 'open', 74, 28],
  ['gov-5', 'government', 'Semaşko Tibb Mərkəzi', 'Semaşko Tibb Mərkəzi', 'M. Rəsulzadə küçəsi 8', 'limited', 50, 14],
  ['private-1', 'private', 'Mərkəzi Klinika', 'Mərkəzi Klinika', 'Parlament prospekti 76', 'open', 54, 48],
  ['private-2', 'private', 'Bona Dea Hospital', 'Bona Dea Hospital', 'Mehdi Hüseyn küçəsi 2', 'limited', 16, 40],
  ['private-3', 'private', 'MedEra Hospital', 'MedEra Hospital', 'Əsəd Əhmədov küçəsi 10', 'closed', 82, 74],
  ['private-4', 'private', 'German Hospital', 'German Hospital', 'İ. Qutqaşınlı küçəsi 15', 'open', 30, 86],
  ['private-5', 'private', 'Liv Bona Dea', 'Liv Bona Dea', 'B. Sərdarov küçəsi 12', 'limited', 90, 16],
];
// mock.js: closed → 0 free beds, limited → 2, otherwise from this list by position.
const OPEN_BEDS = [12, 7, 4, 15, 9, 6, 11, 3];

type A = [id: string, service: ServiceType, phone: string, type: string, crew: string, provider: Provider, status: AmbulanceStatus, x: number, y: number];
const AMBULANCES: A[] = [
  ['TTY-07', 'ambulance', '+994 12 555 11 21', 'Reanimasiya (ALS)', '2 paramedik, 1 həkim', 'government', 'available', 52, 30],
  ['TTY-02', 'ambulance', '+994 12 555 12 22', 'Reanimasiya (ALS)', '2 paramedik', 'government', 'available', 66, 64],
  ['TTY-05', 'ambulance', '+994 12 555 13 23', 'Xətti briqada (BLS)', '2 paramedik', 'government', 'service', 34, 76],
  ['TTY-21', 'ambulance', '+994 12 555 24 34', 'Reanimasiya (ALS)', '1 həkim, 1 feldşer, sürücü', 'government', 'available', 60, 26],
  ['TTY-22', 'ambulance', '+994 12 555 25 35', 'Xətti briqada (BLS)', '1 feldşer, 1 tibb bacısı, sürücü', 'government', 'available', 70, 58],
  ['TTY-23', 'ambulance', '+994 12 555 26 36', 'Xətti briqada (BLS)', '1 feldşer, sürücü', 'government', 'available', 74, 44],
  ['TTY-24', 'ambulance', '+994 12 555 27 37', 'Xətti briqada (BLS)', '1 həkim, 1 tibb bacısı, sürücü', 'government', 'available', 62, 74],
  ['MT-01', 'moto', '+994 12 555 14 24', 'Moto-tibb ekipajı', '1 paramedik', 'government', 'available', 42, 52],
  ['MT-02', 'moto', '+994 12 555 15 25', 'Moto-tibb ekipajı', '1 paramedik', 'government', 'available', 70, 20],
  ['HV-01', 'air', '+994 12 555 16 26', 'Tibbi helikopter', '1 həkim, 1 paramedik, pilot', 'government', 'available', 86, 54],
  ['FB-01', 'disaster', '+994 12 555 17 27', 'Fövqəladə tibbi briqada', '2 həkim, 3 paramedik', 'government', 'available', 20, 22],
  ['TTY-03', 'ambulance', '+994 12 555 18 28', 'Xətti briqada (BLS)', '1 paramedik, 1 feldşer', 'private', 'available', 26, 46],
  ['TTY-11', 'ambulance', '+994 12 555 19 29', 'Xətti briqada (BLS)', '2 paramedik', 'private', 'available', 60, 84],
  ['TTY-14', 'ambulance', '+994 12 555 20 30', 'Reanimasiya (ALS)', '2 paramedik, 1 həkim', 'private', 'available', 84, 38],
  ['HK-01', 'doctor', '+994 12 555 21 31', 'Səyyar həkim', 'Həkim və sürücü', 'private', 'available', 50, 44],
  ['HK-02', 'doctor', '+994 12 555 22 32', 'Səyyar həkim', 'Həkim və sürücü', 'private', 'available', 14, 62],
  ['TN-01', 'transport', '+994 12 555 23 33', 'Tibbi nəqliyyat', '1 sanitar, sürücü', 'private', 'available', 76, 76],
];

type P = [id: string, name: string, address: string, hours: [string, string] | null, x: number, y: number];
const PHARMACIES: P[] = [
  ['ph-1', 'Şəfa Aptek', 'Atatürk prospekti 44', null, 52, 55],
  ['ph-2', 'Dərman Evi', 'Təbriz küçəsi 12', ['08:00', '22:00'], 56, 66],
  ['ph-3', 'Sağlam Aptek', 'Nərimanov rayonu, Ziya Bünyadov pr. 7', ['09:00', '21:00'], 38, 68],
  ['ph-4', 'Aptek 24', 'Heydər Əliyev prospekti 101', null, 57, 52],
  ['ph-5', 'Yaşıl Aptek', 'Əhməd Rəcəbli küçəsi 3', ['09:00', '20:00'], 36, 52],
  ['ph-6', 'Nəfəs Aptek', 'Səməd Vurğun küçəsi 58', ['10:00', '23:00'], 30, 70],
];

/**
 * Starting call-type catalogue (triage.js → seedReasons): every symptom and call-sheet reason, "other" last.
 * Priority and red flag come from the triage rules; the citizen's 18 SOS complaints are shown in the app.
 */
export function seedReasonRows() {
  const ordered = [...CALL_REASONS.filter((item) => item.id !== OTHER_REASON_ID), CALL_REASONS.find((item) => item.id === OTHER_REASON_ID)!];
  return ordered.map((item, index) => ({
    id: item.id,
    label: item.label,
    labelKey: item.label.toLocaleLowerCase('az'),
    icon: item.icon,
    priority: TRIAGE_RULES.baseScore[item.id] ?? TRIAGE_RULES.defaultScore,
    redFlag: TRIAGE_RULES.redFlags.symptoms.includes(item.id),
    active: true,
    builtIn: true,
    citizen: SYMPTOMS.some((symptom) => symptom.id === item.id),
    position: item.id === OTHER_REASON_ID ? OTHER_POSITION : index,
  }));
}

/** "other" always sorts last; manager-created types go between the built-ins and it. */
export const OTHER_POSITION = 1_000_000;

/** Creates whatever is missing; existing rows (possibly changed by the admin or manager) are left alone. */
export async function seedReference(db: Db) {
  await db.hospital.createMany({
    skipDuplicates: true,
    data: HOSPITALS.map(([id, type, name, short, address, emergency, x, y], index) => ({
      id, type, name, short, address, emergency, active: true,
      freeBeds: emergency === 'closed' ? 0 : emergency === 'limited' ? 2 : OPEN_BEDS[index % OPEN_BEDS.length]!,
      ...toLatLng({ x, y }),
    })),
  });

  await db.ambulance.createMany({
    skipDuplicates: true,
    data: AMBULANCES.map(([id, service, phone, type, crew, provider, status, x, y]) => ({ id, service, phone, type, crew, provider, status, ...toLatLng({ x, y }) })),
  });

  await db.pharmacy.createMany({
    skipDuplicates: true,
    data: PHARMACIES.map(([id, name, address, hours, x, y]) => ({ id, name, address, opensAt: hours?.[0] ?? null, closesAt: hours?.[1] ?? null, ...toLatLng({ x, y }) })),
  });

  await db.reason.createMany({ skipDuplicates: true, data: seedReasonRows() });
}
