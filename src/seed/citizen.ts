// The demo citizen's own data, ported from frontend/src/core/data/mock.js: medical records, family, medications
// with a week of dose history, notifications. Dates are relative to the day the seed runs (Baku time).
import type { Db } from '../db/prisma.js';
import type { IntakeStatus, Meal, Prisma } from '../generated/prisma/client.js';
import { addDays, todayKey, weekdayOf } from '../lib/dates.js';
import { NOTE } from '../lib/texts.js';
import { SEED_CITIZEN, SEED_CONTACTS } from './accounts.js';

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const [LEYLA, RASHAD] = SEED_CONTACTS as [(typeof SEED_CONTACTS)[0], (typeof SEED_CONTACTS)[0]];

const RECORDS = [
  {
    id: 'rec-seed-1', title: 'Miqren müayinəsi', date: '12.09.2026', note: 'Planlı nəzarət. 3 aydan sonra təkrar müayinə.', doctor: 'Dr. Leyla Məmmədova', specialty: 'Nevroloq', hospital: 'Mərkəzi Klinika',
    prescription: [{ name: 'Sumatriptan', dose: '50 mg', instruction: 'Ağrı başlayanda 1 tablet' }, { name: 'Maqnezium', dose: '1 kapsul', instruction: 'Gündə 1 dəfə, axşam' }],
    createdAt: new Date('2026-09-12T10:00:00Z'),
  },
  { id: 'rec-seed-2', title: 'Qan analizi', date: '18.08.2026', note: 'Nəticələr normaldır.', doctor: 'Dr. Kamran Əliyev', specialty: 'Terapevt', hospital: 'Kliniki Tibbi Mərkəz', prescription: [], createdAt: new Date('2026-08-18T10:00:00Z') },
];

/**
 * Nigar's family (one accepted, one waiting) and the two demo invite codes the frontend suggests in
 * «Kodla qoşul»: TTY-5512 belongs to Leyla Həsənova, TTY-7340 to Rəşad Quliyev; both invited Nigar's number.
 */
const FAMILY = [
  { id: 'f-1', ownerId: SEED_CITIZEN.id, name: 'Samir Həsənov', relation: 'Qardaş', phone: '+994 55 210 44 18', status: 'accepted' as const, shareLocation: true, shareMedical: true, inviteCode: 'TTY-4821', acceptedAt: ago(1560), createdAt: ago(60 * 24 * 30) },
  { id: 'f-2', ownerId: SEED_CITIZEN.id, name: 'Günel Əliyeva', relation: 'Rəfiqə', phone: '+994 70 318 90 02', status: 'pending' as const, shareLocation: true, shareMedical: false, inviteCode: 'TTY-9034', acceptedAt: null, createdAt: ago(60 * 24 * 2) },
  { id: 'f-u2-1', ownerId: LEYLA.id, name: SEED_CITIZEN.name, relation: 'Qızı', phone: SEED_CITIZEN.phone, status: 'pending' as const, shareLocation: true, shareMedical: true, inviteCode: 'TTY-5512', acceptedAt: null, createdAt: ago(60 * 24 * 5) },
  { id: 'f-u3-1', ownerId: RASHAD.id, name: SEED_CITIZEN.name, relation: 'Dost', phone: SEED_CITIZEN.phone, status: 'pending' as const, shareLocation: true, shareMedical: false, inviteCode: 'TTY-7340', acceptedAt: null, createdAt: ago(60 * 24 * 5) },
];

function medications(today: string) {
  const day = (n: number) => addDays(today, n);
  type Med = { id: string; name: string; dose: string; times: string[]; amounts: Record<string, number>; meal: Meal; days: number[]; start: string; end: string | null };
  const list: Med[] = [
    // A 14-day course ending tomorrow (shows the "treatment ends" warning).
    { id: 'med-seed-1', name: 'Amoksisillin', dose: '500 mg', times: ['08:00', '14:00', '20:00'], amounts: {}, meal: 'after', days: EVERY_DAY, start: day(-12), end: day(1) },
    { id: 'med-seed-2', name: 'Vitamin D', dose: '1 damcı', times: ['13:00'], amounts: {}, meal: 'any', days: EVERY_DAY, start: day(-40), end: null },
    { id: 'med-seed-3', name: 'Metformin', dose: '500 mg', times: ['09:00', '21:00'], amounts: { '09:00': 2 }, meal: 'before', days: EVERY_DAY, start: day(-60), end: null },
    // A finished course: listed under "Bitmiş" and can be restarted.
    { id: 'med-seed-4', name: 'İbuprofen', dose: '400 mg', times: ['10:00', '22:00'], amounts: {}, meal: 'after', days: EVERY_DAY, start: day(-12), end: day(-6) },
  ];
  return list;
}

/** The last 6 days, as mock.js seedIntakes(): mostly taken, a few skipped, two never answered. */
function intakes(meds: ReturnType<typeof medications>, today: string) {
  const list: Array<{ id: string; userId: string; medId: string; date: string; time: string; status: IntakeStatus }> = [];
  for (let back = 1; back <= 6; back += 1) {
    const date = addDays(today, -back);
    meds.forEach((med, index) => {
      if (!med.days.includes(weekdayOf(date)) || date < med.start || (med.end && date > med.end)) return;
      med.times.forEach((time, slot) => {
        if ((back === 3 && index === 0 && slot === 2) || (back === 2 && index === 2 && slot === 1)) return;
        const status = (back + index + slot) % 7 === 0 ? 'skipped' : 'taken';
        list.push({ id: `in-seed-${index + 1}-${date}-${time.replace(':', '')}`, userId: SEED_CITIZEN.id, medId: med.id, date, time, status });
      });
    });
  }
  return list;
}

const NOTIFICATIONS = [
  { id: 'n-seed-1', type: 'medication' as const, ...NOTE.medicationDue, params: { name: 'Amoksisillin', dose: '500 mg', meal: 'yeməkdən sonra', time: '14:00' }, at: ago(35), read: false },
  { id: 'n-seed-2', type: 'medication' as const, ...NOTE.courseEnds, params: { name: 'Amoksisillin' }, at: ago(90), read: false },
  { id: 'n-seed-3', type: 'family' as const, ...NOTE.inviteAccepted, params: { name: 'Samir' }, at: ago(1560), read: true },
];

/** Creates whatever is missing. Each part is skipped once the demo citizen has any data of that kind. */
export async function seedCitizenData(db: Db) {
  const userId = SEED_CITIZEN.id;
  await db.medicalRecord.createMany({
    skipDuplicates: true,
    data: RECORDS.map((record) => ({ ...record, userId, prescription: record.prescription as Prisma.InputJsonValue })),
  });
  await db.familyMember.createMany({ skipDuplicates: true, data: FAMILY });

  if ((await db.medication.count({ where: { userId } })) === 0) {
    const today = todayKey();
    const meds = medications(today);
    await db.medication.createMany({ data: meds.map((med) => ({ ...med, userId })) });
    await db.intake.createMany({ data: intakes(meds, today) });
  }

  if ((await db.notification.count({ where: { userId } })) === 0) {
    await db.notification.createMany({ data: NOTIFICATIONS.map((item) => ({ ...item, userId })) });
  }
}
