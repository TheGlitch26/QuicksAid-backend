import { beforeEach, describe, expect, it } from 'vitest';
import { ageFrom } from '../src/lib/identity.js';
import { DEMO, useTestDb } from './db.js';

const t = useTestDb();

let citizen: string;
beforeEach(async () => {
  citizen = await t.login(DEMO.citizen);
});

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8U';

describe('GET /profile', () => {
  it('returns the citizen card in the Profile shape, with the ID card and records newest first', async () => {
    const res = await t.api('GET', '/profile', undefined, citizen);
    expect(res.statusCode).toBe(200);
    const profile = res.json();
    expect(profile).toMatchObject({
      userId: 'u-1', name: 'Nigar Həsənova', age: ageFrom('14.03.1995'), birthDate: '14.03.1995',
      verified: { method: 'id', at: '2026-09-01T10:00:00.000Z' }, idCard: { fin: '5ZK8H2P', serial: 'AZE12345678' },
      phone: '+994 50 555 12 34', blood: 'A(II) Rh+', allergies: 'Penisillin', photo: null, shareLocation: true, shareMedical: true,
    });
    expect(profile.idPhoto).toMatch(/^data:image\/svg\+xml/);
    expect(profile.records.map((r: { title: string }) => r.title)).toEqual(['Miqren müayinəsi', 'Qan analizi']);
    expect(profile.records[0].prescription).toHaveLength(2);
  });

  it('is for citizens only', async () => {
    expect((await t.api('GET', '/profile')).statusCode).toBe(401);
    expect((await t.api('GET', '/profile', undefined, await t.login(DEMO.appDispatcher))).statusCode).toBe(403);
  });
});

describe('PATCH /profile', () => {
  it('changes medical fields and sharing; registry fields in the request are ignored', async () => {
    const res = await t.api('PATCH', '/profile', {
      name: 'Başqa Ad', age: 99, birthDate: '01.01.2000', idCard: { fin: 'XXXXXXX', serial: 'AZE00000000' },
      phone: '050 555 12 34', blood: 'B(III) Rh-', allergies: '  Yoxdur ', conditions: '', notes: 'Qeyd', shareMedical: false, photo: PHOTO,
    }, citizen);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      name: 'Nigar Həsənova', birthDate: '14.03.1995', idCard: { fin: '5ZK8H2P' }, phone: '+994 50 555 12 34',
      blood: 'B(III) Rh−', allergies: 'Yoxdur', conditions: '', notes: 'Qeyd', shareMedical: false, photo: PHOTO,
    });
    expect((await t.api('PATCH', '/profile', { photo: null }, citizen)).json().photo).toBeNull();
  });

  it('rejects another phone number, an unknown blood group and a photo that is not an image', async () => {
    const phone = await t.api('PATCH', '/profile', { phone: '+994 55 000 00 00' }, citizen);
    expect([phone.statusCode, phone.json().message]).toEqual([400, 'Telefon nömrəsi hesabın girişidir və burada dəyişdirilmir.']);
    expect((await t.api('PATCH', '/profile', { blood: 'C+' }, citizen)).json().message).toBe('Qan qrupunu siyahıdan seçin.');
    const svg = await t.api('PATCH', '/profile', { photo: 'data:image/svg+xml;base64,PHN2Zz4=' }, citizen);
    expect(svg.json().message).toBe('Şəkil JPEG, PNG və ya WebP formatında, 1 MB-dan kiçik olmalıdır.');
  });
});

describe('POST /profile/records', () => {
  const record = { userId: 'u-1', title: 'Kardioloq müayinəsi', date: '01.12.2026', doctor: 'Dr. Test', hospital: 'Mərkəzi Klinika', prescription: [{ name: 'Aspirin', dose: '75 mg' }] };

  it('citizens cannot add records to their own card', async () => {
    const res = await t.api('POST', '/profile/records', record, citizen);
    expect([res.statusCode, res.json().message]).toEqual([403, 'Tibbi qeydləri yalnız xəstəxana əlavə edir.']);
  });

  it('the admin (standing in for a hospital) adds one; it shows first and is audited', async () => {
    await t.api('POST', '/auth/login', DEMO.admin);
    const admin = await t.login({ ...DEMO.admin, code: t.lastCode() });
    const res = await t.api('POST', '/profile/records', record, admin);
    expect(res.statusCode).toBe(200);
    expect(res.json().records[0]).toMatchObject({ title: 'Kardioloq müayinəsi', date: '01.12.2026', note: '', prescription: [{ name: 'Aspirin', dose: '75 mg' }] });
    expect((await t.api('GET', '/profile', undefined, citizen)).json().records).toHaveLength(3);
    expect((await t.api('GET', '/admin/audit', undefined, admin)).json()[0]).toMatchObject({ action: 'Tibbi qeyd əlavə edildi', target: 'Nigar Həsənova: Kardioloq müayinəsi' });
    expect((await t.api('POST', '/profile/records', { ...record, userId: 'd-1' }, admin)).statusCode).toBe(404);
  });
});
