// Demo accounts and registry, ported from frontend/src/core/data/mock.js (all names and numbers are made up).
// Same logins and passwords as the frontend's demo buttons: README → "Demo giriş".
import type { Db } from '../db/prisma.js';
import type { Desk, Presence } from '../generated/prisma/client.js';
import { hashSecret } from '../auth/password.js';
import { placeholderIdPhoto } from '../lib/identity.js';

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000);

interface SeedStaff {
  id: string;
  role: 'dispatcher' | 'manager' | 'admin';
  login: string;
  name: string;
  phone: string;
  password: string;
  desk: Desk | null;
  presence: Presence;
  status?: 'active' | 'invited' | 'blocked';
  mustChangePassword?: boolean;
  managerId?: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

// mock.js → member(): dispatchers of manager mgr-1, password demo1234.
const member = (id: string, login: string, name: string, desk: Desk, presence: Presence, extra: Partial<SeedStaff> = {}): SeedStaff => ({
  id,
  role: 'dispatcher',
  login,
  name,
  phone: `+994 12 400 ${login.slice(-2)} ${String(10 + id.length * 7).slice(-2)}`,
  password: 'demo1234',
  desk,
  presence,
  managerId: 'mgr-1',
  lastLoginAt: ago(30),
  createdAt: ago(60 * 24 * 120),
  ...extra,
});

export const SEED_STAFF: SeedStaff[] = [
  { id: 'adm-1', role: 'admin', login: 'ADM-0001', name: 'Rəşad Məmmədov', phone: '+994 12 400 00 01', password: 'admin1234', desk: null, presence: 'offline', lastLoginAt: ago(60 * 26), createdAt: ago(60 * 24 * 200) },
  { id: 'mgr-1', role: 'manager', login: 'MDR-0001', name: 'Səadət Kərimli', phone: '+994 12 400 00 11', password: 'demo1234', desk: null, presence: 'ready', lastLoginAt: ago(60 * 3), createdAt: ago(60 * 24 * 400) },
  // App desk (5)
  member('d-1', 'DSP-0103', 'Fəridə Dadaşova', 'app', 'ready', { lastLoginAt: ago(40) }),
  member('d-6', 'DSP-0131', 'Aynur Səlimova', 'app', 'busy'),
  member('d-7', 'DSP-0132', 'Tural Nəbiyev', 'app', 'ready'),
  member('d-8', 'DSP-0133', 'Könül Babayeva', 'app', 'break'),
  member('d-9', 'DSP-0134', 'Vüsal Hacıyev', 'app', 'offline'),
  // Phone desk (10)
  member('d-2', 'DSP-0117', 'Orxan Quliyev', 'phone', 'ready', { lastLoginAt: ago(60 * 9) }),
  member('d-10', 'DSP-0141', 'Gülşən Əlizadə', 'phone', 'busy'),
  member('d-11', 'DSP-0142', 'Ramil Cəfərov', 'phone', 'ready'),
  member('d-12', 'DSP-0143', 'Sevda Musayeva', 'phone', 'busy'),
  member('d-13', 'DSP-0144', 'Elnur Bağırov', 'phone', 'ready'),
  member('d-14', 'DSP-0145', 'Nurlana Zeynalova', 'phone', 'break'),
  member('d-15', 'DSP-0146', 'Cavid Rüstəmov', 'phone', 'ready'),
  member('d-16', 'DSP-0147', 'Lamiyə Qafarova', 'phone', 'busy'),
  member('d-17', 'DSP-0148', 'Anar Süleymanlı', 'phone', 'offline'),
  member('d-18', 'DSP-0149', 'Pərvin Allahverdiyeva', 'phone', 'offline'),
  // Other states (admin panel examples): invited with a temporary password, and blocked
  member('d-3', 'DSP-0124', 'Səbinə Əhmədova', 'phone', 'offline', { status: 'invited', mustChangePassword: true, password: 'Tmp-4821', lastLoginAt: null, createdAt: ago(60 * 20) }),
  member('d-4', 'DSP-0098', 'Elçin Rzayev', 'app', 'offline', { status: 'blocked', lastLoginAt: ago(60 * 24 * 40), createdAt: ago(60 * 24 * 300) }),
];

/** The demo citizen (mock.js → demoUser + profile). Phone login: +994 50 555 12 34 / demo1234. */
export const SEED_CITIZEN = {
  id: 'u-1',
  name: 'Nigar Həsənova',
  phone: '+994 50 555 12 34',
  citizenPhone: '+994505551234',
  password: 'demo1234',
  profile: {
    birthDate: '14.03.1995',
    gender: 'female' as const,
    fin: '5ZK8H2P',
    serial: 'AZE12345678',
    blood: 'A(II) Rh+',
    allergies: 'Penisillin',
    permanentMedications: 'Metformin 500 mg, gündə 2 dəfə',
    conditions: 'Miqren',
    notes: 'Lateksə həssaslığım var. Hər axşam maqnezium qəbul edirəm.',
    verifiedAt: new Date('2026-09-01T10:00:00Z'),
  },
};

/**
 * Owners of the frontend's demo invite codes (Ailə → «Kodla qoşul»: TTY-5512, TTY-7340; seed/citizen.ts).
 * They are real accounts, so a developer can also sign in as them and accept Nigar's request.
 */
export const SEED_CONTACTS = [
  {
    id: 'u-2',
    name: 'Leyla Həsənova',
    phone: '+994 50 555 55 12',
    citizenPhone: '+994505555512',
    password: 'demo1234',
    profile: { birthDate: '09.07.1968', gender: 'female' as const, fin: '2LH68K5', serial: 'AZE55120068', blood: '0(I) Rh+', allergies: '', permanentMedications: 'Lizinopril 10 mq', conditions: 'Hipertoniya', notes: '', verifiedAt: new Date('2026-10-02T09:00:00Z') },
  },
  {
    id: 'u-3',
    name: 'Rəşad Quliyev',
    phone: '+994 70 734 00 73',
    citizenPhone: '+994707340073',
    password: 'demo1234',
    profile: { birthDate: '23.04.1990', gender: 'male' as const, fin: '8RQ90M2', serial: 'AZE73400090', blood: 'B(III) Rh+', allergies: '', permanentMedications: '', conditions: '', notes: '', verifiedAt: new Date('2026-10-15T12:00:00Z') },
  },
];

/**
 * Stand-in state registry. Sign-up test identities (not registered yet):
 *   7RT3M9A + AZE87654321 (Elvin Məmmədov) · 4PL9Q2Z + AZE11223344 (Aysel Rəhimova).
 * 3KD72PA and 6HN21VX are patients for the phone desk's FIN lookup (phase 4).
 */
export const SEED_REGISTRY = [
  { fin: '5ZK8H2P', serial: 'AZE12345678', firstName: 'Nigar', lastName: 'Həsənova', patronymic: 'Elşad qızı', birthDate: '14.03.1995', gender: 'female' as const, address: 'Nəsimi rayonu, Azadlıq prospekti 37' },
  { fin: '7RT3M9A', serial: 'AZE87654321', firstName: 'Elvin', lastName: 'Məmmədov', patronymic: 'Kamal oğlu', birthDate: '02.11.1988', gender: 'male' as const, address: 'Yasamal rayonu, Şərifzadə küçəsi 12' },
  { fin: '4PL9Q2Z', serial: 'AZE11223344', firstName: 'Aysel', lastName: 'Rəhimova', patronymic: 'Tofiq qızı', birthDate: '21.06.1999', gender: 'female' as const, address: 'Nərimanov rayonu, Təbriz küçəsi 40' },
  { fin: '3KD72PA', serial: null, firstName: 'Tamara', lastName: 'Orlova', patronymic: 'İvanovna', birthDate: '06.02.1942', gender: 'female' as const, address: 'Xətai rayonu, Nobel prospekti 15' },
  { fin: '2LH68K5', serial: 'AZE55120068', firstName: 'Leyla', lastName: 'Həsənova', patronymic: 'Rafiq qızı', birthDate: '09.07.1968', gender: 'female' as const, address: 'Nəsimi rayonu, Şəmsi Bədəlbəyli küçəsi 41' },
  { fin: '8RQ90M2', serial: 'AZE73400090', firstName: 'Rəşad', lastName: 'Quliyev', patronymic: 'Elman oğlu', birthDate: '23.04.1990', gender: 'male' as const, address: 'Xətai rayonu, Babək prospekti 22' },
  { fin: '6HN21VX', serial: null, firstName: 'Akif', lastName: 'Məlikov', patronymic: 'Rafiq oğlu', birthDate: '19.08.1973', gender: 'male' as const, address: 'Nizami rayonu, Qara Qarayev prospekti 81' },
];

const SEED_AUDIT = [
  { id: 'au-seed-3', at: ago(60 * 20), action: 'Dispetçer dəvət edildi', target: 'Səbinə Əhmədova (DSP-0124)' },
  { id: 'au-seed-2', at: ago(60 * 24 * 3), action: 'Ekipaj texniki baxışa göndərildi', target: 'TTY-05' },
  { id: 'au-seed-1', at: ago(60 * 24 * 40), action: 'Hesab bloklandı', target: 'Elçin Rzayev (DSP-0098)' },
];

/** Creates whatever is missing. Existing rows are left alone, so running it twice is safe. */
// Demo passwords are hashed once per process (tests re-seed before every test).
const hashes = new Map<string, Promise<string>>();
const hash = (plain: string) => {
  if (!hashes.has(plain)) hashes.set(plain, hashSecret(plain));
  return hashes.get(plain)!;
};

export async function seedAccounts(db: Db) {

  for (const person of SEED_REGISTRY) {
    await db.registryPerson.upsert({ where: { fin: person.fin }, update: {}, create: person });
  }

  // Managers before dispatchers (managerId points at them).
  const ordered = [...SEED_STAFF].sort((a, b) => Number(a.role === 'dispatcher') - Number(b.role === 'dispatcher'));
  for (const s of ordered) {
    await db.user.upsert({
      where: { id: s.id },
      update: {},
      create: {
        id: s.id,
        role: s.role,
        login: s.login,
        name: s.name,
        phone: s.phone,
        passwordHash: await hash(s.password),
        status: s.status ?? 'active',
        mustChangePassword: s.mustChangePassword ?? false,
        desk: s.desk,
        presence: s.presence,
        managerId: s.managerId ?? null,
        lastLoginAt: s.lastLoginAt,
        createdAt: s.createdAt,
      },
    });
  }

  for (const c of [SEED_CITIZEN, ...SEED_CONTACTS]) {
    await db.user.upsert({
      where: { id: c.id },
      update: {},
      create: { id: c.id, role: 'user', name: c.name, phone: c.phone, citizenPhone: c.citizenPhone, passwordHash: await hash(c.password) },
    });
    await db.profile.upsert({
      where: { userId: c.id },
      update: {},
      create: { userId: c.id, name: c.name, ...c.profile, idPhoto: placeholderIdPhoto(c.name), verifiedVia: 'id' },
    });
  }

  if ((await db.auditEntry.count()) === 0) {
    await db.auditEntry.createMany({ data: SEED_AUDIT.map((entry) => ({ ...entry, actorId: 'adm-1', actorName: 'Rəşad Məmmədov' })) });
  }
}

/** Demo tablet password of every crew (the frontend's CREW_DEMO_PASSWORD). The admin replaces it per vehicle. */
export const CREW_DEMO_PASSWORD = 'demo1234';

/** A tablet account for every vehicle that has none (runs after seedReference: the vehicles must exist). */
export async function seedTablets(db: Db) {
  const units = await db.ambulance.findMany({ where: { tablet: null } });
  for (const unit of units) {
    if (await db.user.findUnique({ where: { login: unit.id }, select: { id: true } })) continue; // code used as a staff ID
    await db.user.create({
      data: { id: `crew-${unit.id}`, role: 'crew', login: unit.id, name: unit.id, phone: unit.phone ?? '', unitId: unit.id, passwordHash: await hash(CREW_DEMO_PASSWORD) },
    });
  }
}
