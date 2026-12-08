import { beforeEach, describe, expect, it } from 'vitest';
import { toLatLng } from '../src/domain/geo.js';
import type { BusMessage } from '../src/realtime/bus.js';
import { DEMO, useTestDb } from './db.js';

const t = useTestDb();

let citizen: string;
let dispatcher: string;
let admin: string;
let events: BusMessage[];
beforeEach(async () => {
  citizen = await t.login(DEMO.citizen);
  dispatcher = await t.login(DEMO.appDispatcher);
  await t.api('POST', '/auth/login', DEMO.admin);
  admin = await t.login({ ...DEMO.admin, code: t.lastCode() });
  events = [];
  t.app.ctx.events.subscribe((message) => events.push(message));
});

const get = async (path: string, token?: string) => {
  const res = await t.api('GET', path, undefined, token);
  return { status: res.statusCode, body: res.json() };
};

describe('access', () => {
  it('every resource needs a signed-in caller', async () => {
    for (const path of ['/hospitals', '/ambulances', '/pharmacies', '/geo/search?q=nizami']) {
      expect((await get(path)).status).toBe(401);
    }
  });
});

describe('GET /hospitals', () => {
  it('returns active hospitals in the Hospital shape, nearest first', async () => {
    const { status, body } = await get('/hospitals', citizen);
    expect(status).toBe(200);
    expect(body).toHaveLength(10);
    expect(body[0]).toEqual(expect.objectContaining({ id: expect.any(String), distance: expect.any(Number), eta: expect.any(Number), lat: expect.any(Number), lng: expect.any(Number) }));
    const distances = body.map((h: { distance: number }) => h.distance);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
    expect(body.find((h: { id: string }) => h.id === 'private-3')).toMatchObject({ emergency: 'closed', freeBeds: 0 });
    expect(body.find((h: { id: string }) => h.id === 'gov-3')).toMatchObject({ emergency: 'limited', freeBeds: 2 });
  });

  it('measures from ?lat&lng when given', async () => {
    const at = toLatLng({ x: 90, y: 16 }); // Liv Bona Dea
    const { body } = await get(`/hospitals?lat=${at.lat}&lng=${at.lng}`, citizen);
    expect(body[0]).toMatchObject({ id: 'private-5', distance: 0 });
    expect((await get('/hospitals?lat=200&lng=0', citizen)).status).toBe(400);
  });

  it('hides deactivated hospitals from everyone but the admin', async () => {
    const res = await t.api('PATCH', '/admin/hospitals/gov-2', { active: false }, admin);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: 'gov-2', active: false });
    expect((await get('/hospitals', citizen)).body.map((h: { id: string }) => h.id)).not.toContain('gov-2');
    expect((await get('/hospitals', dispatcher)).body).toHaveLength(9);
    expect((await get('/hospitals', admin)).body).toHaveLength(10);
  });
});

describe('GET /ambulances', () => {
  it('citizens get crews without activeCall; staff get activeCall (null until calls exist)', async () => {
    const forCitizen = (await get('/ambulances', citizen)).body;
    expect(forCitizen).toHaveLength(17);
    expect(forCitizen[0]).not.toHaveProperty('activeCall');
    const forStaff = (await get('/ambulances', dispatcher)).body;
    expect(forStaff.find((a: { id: string }) => a.id === 'TTY-05')).toMatchObject({ status: 'service', activeCall: null, provider: 'government', service: 'ambulance' });
  });
});

describe('GET /pharmacies', () => {
  it('lists pharmacies nearest first, with opening hours or null for 24/7', async () => {
    const { body } = await get('/pharmacies', citizen);
    expect(body).toHaveLength(6);
    expect(body.find((p: { id: string }) => p.id === 'ph-1').hours).toBeNull();
    expect(body.find((p: { id: string }) => p.id === 'ph-2').hours).toEqual({ open: '08:00', close: '22:00' });
    const distances = body.map((p: { distance: number }) => p.distance);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
  });
});

describe('GET /geo/search', () => {
  it('finds a street with a house number', async () => {
    const { body } = await get('/geo/search?q=nizami%2045', citizen);
    expect(body[0]).toMatchObject({ kind: 'street', label: 'Nizami küçəsi 45', street: 'Nizami küçəsi', building: '45', districtId: 'nasimi', district: 'Nəsimi' });
    expect(body[0]).not.toHaveProperty('x');
  });

  it('finds places by name and returns nothing for a 1-letter query', async () => {
    expect((await get('/geo/search?q=28%20may', citizen)).body[0]).toMatchObject({ label: '28 May metrosu' });
    expect((await get('/geo/search?q=a', citizen)).body).toEqual([]);
  });
});

describe('PATCH /admin/hospitals/:id', () => {
  it('changes emergency status and free beds, one audit entry per change', async () => {
    const res = await t.api('PATCH', '/admin/hospitals/gov-1', { emergency: 'limited', freeBeds: 5000 }, admin);
    expect(res.json()).toMatchObject({ emergency: 'limited', freeBeds: 999 });
    const audit = (await get('/admin/audit', admin)).body;
    expect(audit.slice(0, 2).map((e: { target: string }) => e.target).sort()).toEqual(['Respublika Təcili Yardım: 999', 'Respublika Təcili Yardım: Məhdud'].sort());
  });

  it('404 for an unknown hospital; admin only', async () => {
    const missing = await t.api('PATCH', '/admin/hospitals/nope', { active: true }, admin);
    expect(missing.statusCode).toBe(404);
    expect(missing.json().message).toBe('Xəstəxana tapılmadı.');
    expect((await t.api('PATCH', '/admin/hospitals/gov-1', { active: false }, dispatcher)).statusCode).toBe(403);
  });
});

describe('POST /admin/ambulances', () => {
  const unit = { id: ' tty-30 ', provider: 'government', service: 'ambulance', type: 'Reanimasiya (ALS)', crew: '2 paramedik' };

  it('adds a crew (code upper-cased), audits it and publishes unit.updated', async () => {
    const res = await t.api('POST', '/admin/ambulances', unit, admin);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: 'TTY-30', status: 'available', provider: 'government', service: 'ambulance', phone: null });
    expect((await get('/ambulances', citizen)).body).toHaveLength(18);
    expect((await get('/admin/audit', admin)).body[0]).toMatchObject({ action: 'Yeni ekipaj əlavə edildi', target: 'TTY-30' });
    expect(events).toContainEqual(expect.objectContaining({ channel: 'units', type: 'unit.updated', ambulance: expect.objectContaining({ id: 'TTY-30', activeCall: null }) }));
  });

  it('rejects a duplicate code, a bad code, a service the provider lacks and empty details', async () => {
    const dup = await t.api('POST', '/admin/ambulances', { ...unit, id: 'TTY-07' }, admin);
    expect([dup.statusCode, dup.json().message]).toEqual([409, 'Bu kodla ekipaj artıq var.']);
    expect((await t.api('POST', '/admin/ambulances', { ...unit, id: 'TTY 30!' }, admin)).statusCode).toBe(400);
    const service = await t.api('POST', '/admin/ambulances', { ...unit, service: 'doctor' }, admin);
    expect(service.json().message).toBe('Bu briqada tipində belə xidmət yoxdur.');
    expect((await t.api('POST', '/admin/ambulances', { ...unit, crew: '  ' }, admin)).statusCode).toBe(400);
  });
});

describe('PATCH /admin/ambulances/:id', () => {
  it('takes a crew out of service and back, auditing and publishing each change', async () => {
    const out = await t.api('PATCH', '/admin/ambulances/TTY-07', { status: 'service' }, admin);
    expect(out.json()).toMatchObject({ id: 'TTY-07', status: 'service' });
    await t.api('PATCH', '/admin/ambulances/TTY-07', { status: 'available' }, admin);
    const audit = (await get('/admin/audit', admin)).body;
    expect(audit[0]).toMatchObject({ target: 'TTY-07' });
    expect(audit[1]).toMatchObject({ target: 'TTY-07' });
    expect(events.filter((e) => e.type === 'unit.updated')).toHaveLength(2);
  });

  it('no-op when the status is unchanged; 404 for an unknown crew', async () => {
    await t.api('PATCH', '/admin/ambulances/TTY-07', { status: 'available' }, admin);
    expect(events).toHaveLength(0);
    const missing = await t.api('PATCH', '/admin/ambulances/XX-99', { status: 'service' }, admin);
    expect([missing.statusCode, missing.json().message]).toEqual([404, 'Ekipaj tapılmadı.']);
  });
});
