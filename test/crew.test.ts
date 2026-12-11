// Phase 6: the crew tablet (role crew). API.md → "Ekipaj planşeti".
import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO, useTestDb } from './db.js';

const t = useTestDb();

const crew = (unit: string, password = 'demo1234') => t.login({ identifier: unit, password, role: 'crew' });
const get = async (path: string, token: string) => (await t.api('GET', path, undefined, token)).json();
const ids = (list: Array<{ id: string }>) => list.map((call) => call.id).sort();
const HERE = { label: 'Nərimanov, Atatürk prospekti 20', lat: 40.3656, lng: 49.8598 };
const SOS = { symptomId: 'chest', provider: 'government', service: 'ambulance', hospitalId: null, doctor: null, note: '', voice: null, shareMedical: true, location: HERE, forOther: null };

let fərida: string; // d-1, app desk

beforeEach(async () => {
  fərida = await t.login(DEMO.appDispatcher);
});

describe('crew login', () => {
  it('unit code (any case) and the tablet password; the session user carries the vehicle', async () => {
    const res = await t.api('POST', '/auth/login', { identifier: ' tty-07 ', password: 'demo1234', role: 'crew' });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toEqual({ id: 'crew-TTY-07', role: 'crew', unitId: 'TTY-07', name: 'TTY-07', phone: '+994 12 555 11 21', provider: 'government', service: 'ambulance' });
    expect(res.json().token).toEqual(expect.any(String));
  });

  it('wrong code or password → 401; a vehicle in service → 403; roles do not mix', async () => {
    const wrong = 'Ekipaj kodu və ya şifrə yanlışdır.';
    for (const body of [
      { identifier: 'TTY-07', password: 'nope', role: 'crew' },
      { identifier: 'TTY-99', password: 'demo1234', role: 'crew' },
      { identifier: 'DSP-0103', password: 'demo1234', role: 'crew' },
    ]) {
      const res = await t.api('POST', '/auth/login', body);
      expect([res.statusCode, res.json().message]).toEqual([401, wrong]);
    }
    const service = await t.api('POST', '/auth/login', { identifier: 'TTY-05', password: 'demo1234', role: 'crew' });
    expect([service.statusCode, service.json().message]).toEqual([403, 'Bu ekipaj hazırda xətdə deyil (təmirdə). Dispetçerə müraciət edin.']);
    const asDispatcher = await t.api('POST', '/auth/login', { identifier: 'TTY-07', password: 'demo1234', role: 'dispatcher', desk: 'app' });
    expect(asDispatcher.statusCode).toBe(401);
  });

  it('only the admin sets the tablet password', async () => {
    const token = await crew('TTY-07');
    const res = await t.api('POST', '/auth/password/change', { current: 'demo1234', next: 'yeni-sifre-123' }, token);
    expect([res.statusCode, res.json().message]).toEqual([403, 'İcazə yoxdur.']);
    expect((await t.api('POST', '/auth/logout', undefined, token)).statusCode).toBe(200);
  });
});

describe('GET /calls for a tablet', () => {
  it('its vehicle’s calls from on-way on, plus the ones it was sent to that closed in the last 24 hours', async () => {
    // TTY-07: sos-417 is only accepted (not sent yet), sos-409 closed an hour ago, sos-352 two days ago.
    expect(ids(await get('/calls', await crew('TTY-07')))).toEqual(['sos-409']);
    expect(ids(await get('/calls', await crew('TTY-22')))).toEqual(['ph-0395', 'ph-0412']);
    expect(ids(await get('/calls', await crew('TTY-03')))).toEqual(['sos-416']);
    const [call] = await get('/calls', await crew('TTY-03'));
    expect(call).toMatchObject({ ambulanceId: 'TTY-03', status: 'on-way', notes: [] }); // the full call (dispatcher notes included)
  });

  it('sees which crews are busy; cannot use citizen or dispatcher endpoints', async () => {
    const token = await crew('TTY-03');
    const units = await get('/ambulances', token);
    expect(units.find((unit: { id: string }) => unit.id === 'TTY-03').activeCall).toMatchObject({ id: 'sos-416', status: 'on-way' });
    expect((await t.api('GET', '/calls/mine', undefined, token)).statusCode).toBe(403);
    expect((await t.api('POST', '/calls/sos-416/messages', { text: 'Salam' }, token)).statusCode).toBe(403);
    expect((await t.api('POST', '/calls/sos-416/notes', { text: 'x' }, token)).statusCode).toBe(403);
    expect((await t.api('POST', '/calls/sos-418/accept', undefined, token)).statusCode).toBe(403);
    expect((await t.api('GET', '/profile', undefined, token)).statusCode).toBe(403);
  });
});

describe('PATCH /calls/:id from a tablet', () => {
  it('the whole way with hospital: arrived → hosp-request → (dispatcher) → transporting → handed over', async () => {
    const nigar = await t.login(DEMO.citizen);
    const sos = (await t.api('POST', '/calls', SOS, nigar)).json();
    expect((await t.api('PATCH', `/calls/${sos.id}`, { ambulanceId: 'TTY-07' }, fərida)).statusCode).toBe(200);
    const tablet = await crew('TTY-07');
    // Not sent yet: not the crew's step, and not in its list.
    expect((await t.api('PATCH', `/calls/${sos.id}`, { status: 'arrived' }, tablet)).statusCode).toBe(409);
    expect(ids(await get('/calls', tablet))).not.toContain(sos.id);
    expect((await t.api('PATCH', `/calls/${sos.id}`, { status: 'on-way' }, fərida)).statusCode).toBe(200);
    expect(ids(await get('/calls', tablet))).toContain(sos.id);

    const step = async (body: object, token = tablet) => {
      const res = await t.api('PATCH', `/calls/${sos.id}`, body, token);
      expect(res.statusCode, res.body).toBe(200);
      return res.json();
    };
    let now = await step({ status: 'arrived' });
    expect(now).toMatchObject({ status: 'arrived', eta: null });
    expect(now.events.at(-1)).toMatchObject({ type: 'arrived', actor: 'TTY-07', text: 'Ekipaj yerə çatdı' });
    now = await step({ status: 'hosp-request' });
    expect(now.events.at(-1)).toMatchObject({ type: 'hosp-request', actor: 'TTY-07' });
    // Waiting for the dispatcher: the tablet cannot move on by itself.
    expect((await t.api('PATCH', `/calls/${sos.id}`, { status: 'transporting' }, tablet)).statusCode).toBe(409);
    await step({ status: 'hosp-selected', hospitalId: 'gov-2' }, fərida);
    now = await step({ status: 'transporting' });
    expect(now.events.at(-1)).toMatchObject({ type: 'transporting', actor: 'TTY-07' });
    now = await step({ status: 'closed', outcome: 'hospitalized' });
    expect(now).toMatchObject({ status: 'closed', outcome: 'hospitalized', manualClose: null });
    expect(now.events.at(-1)).toMatchObject({ type: 'closed', actor: 'TTY-07' });

    // The citizen hears about every step; the closed call stays on the tablet.
    const notes = await get('/notifications', nigar);
    expect(notes.slice(0, 4).map((n: { title: string }) => n.title)).toEqual(['Xəstəxanaya təhvil verildi', 'Xəstəxanaya aparılır', 'Xəstəxana seçildi', 'Hospitalizasiya icazəsi istənib']);
    expect(ids(await get('/calls', tablet))).toContain(sos.id);
  });

  it('help on the spot: arrived → closed done', async () => {
    const tablet = await crew('TTY-03');
    await t.api('PATCH', '/calls/sos-416', { status: 'arrived' }, tablet);
    const res = await t.api('PATCH', '/calls/sos-416', { status: 'closed', outcome: 'done' }, tablet);
    expect(res.json()).toMatchObject({ status: 'closed', outcome: 'done', manualClose: null });
    expect((await get('/ambulances', fərida)).find((unit: { id: string }) => unit.id === 'TTY-03').activeCall).toBeNull();
  });

  it('another unit’s call → 403; any other step or field → 409', async () => {
    const tablet = await crew('TTY-03');
    const other = await t.api('PATCH', '/calls/ph-0410', { status: 'closed', outcome: 'hospitalized' }, tablet);
    expect([other.statusCode, other.json().message]).toEqual([403, 'Bu çağırış sizin ekipaja aid deyil.']);
    const notAllowed = 'Bu addıma indi keçmək olmur.';
    for (const body of [
      { status: 'closed', outcome: 'done' }, // on-way: only "arrived"
      { status: 'hosp-request' },
      { status: 'arrived', note: 'x' }, // a field the tablet does not send
      { status: 'closed', outcome: 'refused' },
      {},
    ]) {
      const res = await t.api('PATCH', '/calls/sos-416', body, tablet);
      expect([JSON.stringify(body), res.statusCode, res.json().message]).toEqual([JSON.stringify(body), 409, notAllowed]);
    }
    await t.api('PATCH', '/calls/sos-416', { status: 'arrived' }, tablet);
    expect((await t.api('PATCH', '/calls/sos-416', { status: 'closed', outcome: 'hospitalized' }, tablet)).statusCode).toBe(409);
    expect((await t.api('PATCH', '/calls/sos-416', { status: 'closed' }, tablet)).statusCode).toBe(409);
    expect((await t.api('PATCH', '/calls/nope', { status: 'arrived' }, tablet)).statusCode).toBe(404);
  });
});

describe('admin: tablet passwords (not in the contract yet)', () => {
  let admin: string;
  beforeEach(async () => {
    await t.api('POST', '/auth/login', DEMO.admin);
    admin = await t.login({ ...DEMO.admin, code: t.lastCode() });
  });

  it('a new password, shown once: the old one stops working and the tablet is signed out; audited', async () => {
    const old = await crew('TTY-07');
    const res = await t.api('POST', '/admin/ambulances/TTY-07/tablet-password', undefined, admin);
    expect(res.statusCode).toBe(200);
    const { ambulance, tempPassword } = res.json();
    expect(ambulance).toMatchObject({ id: 'TTY-07' });
    expect(tempPassword).toMatch(/^Tmp-/);
    expect((await t.api('GET', '/calls', undefined, old)).statusCode).toBe(401);
    expect((await t.api('POST', '/auth/login', DEMO.crew)).statusCode).toBe(401);
    expect(await crew('TTY-07', tempPassword)).toEqual(expect.any(String));
    const audit = await t.app.ctx.db.auditEntry.findFirst({ orderBy: { at: 'desc' } });
    expect(audit).toMatchObject({ action: 'Planşet şifrəsi verildi', target: 'TTY-07' });
  });

  it('a new vehicle gets its tablet account from the first password; codes never clash with staff IDs', async () => {
    const unit = { id: 'TTY-30', provider: 'government', service: 'ambulance', type: 'Xətti briqada (BLS)', crew: '2 paramedik' };
    expect((await t.api('POST', '/admin/ambulances', unit, admin)).statusCode).toBe(200);
    expect((await t.api('POST', '/auth/login', { identifier: 'TTY-30', password: 'demo1234', role: 'crew' })).statusCode).toBe(401);
    const { tempPassword } = (await t.api('POST', '/admin/ambulances/TTY-30/tablet-password', undefined, admin)).json();
    expect(await crew('TTY-30', tempPassword)).toEqual(expect.any(String));

    const clash = await t.api('POST', '/admin/ambulances', { ...unit, id: 'DSP-0103' }, admin);
    expect([clash.statusCode, clash.json().code]).toEqual([409, 'code_is_login']);
    expect((await t.api('POST', '/admin/ambulances/NOPE-1/tablet-password', undefined, admin)).statusCode).toBe(404);
    expect((await t.api('POST', '/admin/ambulances/TTY-07/tablet-password', undefined, fərida)).statusCode).toBe(403);
  });
});
