import { describe, expect, it } from 'vitest';
import { DEMO, useTestDb } from './db.js';

const t = useTestDb();

describe('POST /auth/login — citizen', () => {
  it('signs in with phone + password and returns { token, user }', async () => {
    const res = await t.api('POST', '/auth/login', DEMO.citizen);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.token).toEqual(expect.any(String));
    expect(body.user).toEqual({ id: 'u-1', role: 'user', name: 'Nigar Həsənova', phone: '+994 50 555 12 34' });
  });

  it('accepts other phone spellings (050…)', async () => {
    const res = await t.api('POST', '/auth/login', { ...DEMO.citizen, identifier: '050-555-12-34' });
    expect(res.statusCode).toBe(200);
  });

  it('wrong password → 401 with a message', async () => {
    const res = await t.api('POST', '/auth/login', { ...DEMO.citizen, password: 'nope-nope' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ message: 'Telefon nömrəsi və ya şifrə yanlışdır.', code: 'wrong_credentials' });
  });

  it('too many wrong passwords → 429', async () => {
    for (let i = 0; i < 10; i += 1) await t.api('POST', '/auth/login', { ...DEMO.citizen, password: 'wrong-wrong' });
    const res = await t.api('POST', '/auth/login', DEMO.citizen);
    expect(res.statusCode).toBe(429);
  });
});

describe('POST /auth/login — dispatcher and manager (desk rules, API.md)', () => {
  it('app dispatcher on the app desk', async () => {
    const res = await t.api('POST', '/auth/login', DEMO.appDispatcher);
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toEqual({
      id: 'd-1', role: 'dispatcher', rank: 'dispatcher', desk: 'app', pendingDesk: null, managerId: 'mgr-1',
      login: 'DSP-0103', name: 'Fəridə Dadaşova', phone: expect.any(String), presence: 'ready', mustChangePassword: false,
    });
  });

  it('service ID is case-insensitive', async () => {
    expect((await t.api('POST', '/auth/login', { ...DEMO.appDispatcher, identifier: 'dsp-0103' })).statusCode).toBe(200);
  });

  it.each([
    [{ ...DEMO.appDispatcher, desk: undefined }, 400, 'Masanı seçin: Tətbiq, Zəng və ya Müdir.'],
    [{ ...DEMO.appDispatcher, desk: 'phone' }, 403, 'Bu hesab tətbiq masasına təyin olunub. «Tətbiq» seçin.'],
    [{ ...DEMO.phoneDispatcher, desk: 'app' }, 403, 'Bu hesab zəng masasına təyin olunub. «Zəng» seçin.'],
    [{ ...DEMO.appDispatcher, desk: 'manager' }, 403, 'Bu hesab müdir hesabı deyil. Öz masanızı seçin.'],
    [{ ...DEMO.manager, desk: 'app' }, 403, 'Bu hesab müdir hesabıdır. «Müdir» seçib daxil olun.'],
  ])('desk mismatch %#', async (body, status, message) => {
    const res = await t.api('POST', '/auth/login', body);
    expect(res.statusCode).toBe(status);
    expect(res.json().message).toBe(message);
  });

  it('a pending desk change is applied at login when there is no open work', async () => {
    // d-7 (Tural Nəbiyev) has no calls.
    await t.db.user.update({ where: { id: 'd-7' }, data: { pendingDesk: 'phone' } });
    const res = await t.api('POST', '/auth/login', { identifier: 'DSP-0132', password: 'demo1234', role: 'dispatcher', desk: 'phone' });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ desk: 'phone', pendingDesk: null });
  });

  it('a pending desk change waits while the dispatcher has open calls', async () => {
    // d-1 owns open demo calls (sos-415, sos-416, sos-417).
    await t.db.user.update({ where: { id: 'd-1' }, data: { pendingDesk: 'phone' } });
    const res = await t.api('POST', '/auth/login', DEMO.appDispatcher);
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ desk: 'app', pendingDesk: 'phone' });
  });

  it('manager on the manager desk', async () => {
    const res = await t.api('POST', '/auth/login', DEMO.manager);
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ id: 'mgr-1', role: 'manager', desk: null });
  });

  it('desk is checked only after the password', async () => {
    const res = await t.api('POST', '/auth/login', { ...DEMO.appDispatcher, password: 'wrong-wrong', desk: 'phone' });
    expect(res.statusCode).toBe(401);
    expect(res.json().message).toBe('Xidməti ID və ya şifrə yanlışdır.');
  });

  it('blocked account → 403; wrong password on it still 401', async () => {
    const res = await t.api('POST', '/auth/login', DEMO.blocked);
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toBe('Hesabınız bloklanıb. Admininizə müraciət edin.');
    expect((await t.api('POST', '/auth/login', { ...DEMO.blocked, password: 'x-wrong-x' })).statusCode).toBe(401);
  });

  it('an admin account cannot sign in through the dispatcher form', async () => {
    const res = await t.api('POST', '/auth/login', { ...DEMO.admin, role: 'dispatcher', desk: 'manager' });
    expect(res.statusCode).toBe(401);
  });
});

describe('POST /auth/login — admin (two steps)', () => {
  it('step 1 sends a code to the work phone, step 2 signs in', async () => {
    const first = await t.api('POST', '/auth/login', DEMO.admin);
    expect(first.statusCode).toBe(200);
    expect(first.json()).toEqual({ otpRequired: true, phone: '+••• •• ••• 00 01' });
    expect(t.sms.at(-1)?.phone).toBe('+994 12 400 00 01');

    const wrong = await t.api('POST', '/auth/login', { ...DEMO.admin, code: t.lastCode() === '000000' ? '111111' : '000000' });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.json().message).toBe('Kod yanlışdır.');

    const second = await t.api('POST', '/auth/login', { ...DEMO.admin, code: t.lastCode() });
    expect(second.statusCode).toBe(200);
    expect(second.json().user).toMatchObject({ id: 'adm-1', role: 'admin' });
  });

  it('a code works only once', async () => {
    await t.api('POST', '/auth/login', DEMO.admin);
    const code = t.lastCode();
    expect((await t.api('POST', '/auth/login', { ...DEMO.admin, code })).statusCode).toBe(200);
    expect((await t.api('POST', '/auth/login', { ...DEMO.admin, code })).statusCode).toBe(401);
  });
});

describe('first login of an invited dispatcher', () => {
  it('must change the temporary password before anything else', async () => {
    const login = await t.api('POST', '/auth/login', DEMO.invited);
    expect(login.statusCode).toBe(200);
    expect(login.json().user.mustChangePassword).toBe(true);
    const token = login.json().token;

    const blocked = await t.api('GET', '/admin/staff', undefined, token);
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('password_change_required');

    expect((await t.api('POST', '/auth/password/change', { current: 'wrong', next: 'new-pass-123' }, token)).json().message).toBe('Hazırkı şifrə yanlışdır.');
    expect((await t.api('POST', '/auth/password/change', { current: 'Tmp-4821', next: 'Tmp-4821' }, token)).json().message).toBe('Yeni şifrə köhnəsindən fərqli olmalıdır.');
    expect((await t.api('POST', '/auth/password/change', { current: 'Tmp-4821', next: 'short' }, token)).statusCode).toBe(400);

    const changed = await t.api('POST', '/auth/password/change', { current: 'Tmp-4821', next: 'new-pass-123' }, token);
    expect(changed.statusCode).toBe(200);
    // The User itself, as the frontend expects.
    expect(changed.json()).toMatchObject({ id: 'd-3', mustChangePassword: false });
    expect((await t.db.user.findUniqueOrThrow({ where: { id: 'd-3' } })).status).toBe('active');

    expect((await t.api('POST', '/auth/login', { ...DEMO.invited, password: 'new-pass-123' })).statusCode).toBe(200);
  });
});

describe('POST /auth/logout', () => {
  it('ends the session: the token stops working', async () => {
    const token = await t.login(DEMO.phoneDispatcher);
    expect((await t.api('POST', '/auth/logout', undefined, token)).json()).toEqual({ ok: true });
    expect((await t.api('POST', '/auth/logout', undefined, token)).statusCode).toBe(401);
    expect((await t.db.user.findUniqueOrThrow({ where: { id: 'd-2' } })).presence).toBe('offline');
  });
});

describe('citizen sign-up: identity → SMS code → account', () => {
  const PHONE = '+994 70 111 22 33';

  async function verifiedIdentity(fin = '7RT3M9A', serial = 'AZE87654321') {
    const res = await t.api('POST', '/auth/identity/verify', { method: 'id', fin, serial });
    expect(res.statusCode).toBe(200);
    return res.json();
  }

  it('full flow creates the account and its profile from the registry', async () => {
    const identity = await verifiedIdentity('7rt3m9a', 'aze 87654321');
    expect(identity).toMatchObject({ method: 'id', name: 'Elvin Məmmədov', birthDate: '02.11.1988', gender: 'male', finMasked: '7R•••9A' });
    expect(identity.age).toBeGreaterThanOrEqual(37);
    expect(JSON.stringify(identity)).not.toContain('7RT3M9A');

    expect((await t.api('POST', '/auth/otp/request', { phone: PHONE })).json()).toEqual({ sent: true });
    expect(t.sms.at(-1)?.phone).toBe(PHONE);
    expect((await t.api('POST', '/auth/otp/verify', { phone: PHONE, code: '999999' === t.lastCode() ? '000000' : '999999' })).statusCode).toBe(401);
    expect((await t.api('POST', '/auth/otp/verify', { phone: PHONE, code: t.lastCode() })).json()).toEqual({ verified: true });

    const res = await t.api('POST', '/auth/register', { identityToken: identity.token, phone: PHONE, password: 'my-pass-123' });
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({ role: 'user', name: 'Elvin Məmmədov', phone: PHONE });

    const profile = await t.db.profile.findUniqueOrThrow({ where: { userId: res.json().user.id } });
    expect(profile).toMatchObject({ fin: '7RT3M9A', serial: 'AZE87654321', birthDate: '02.11.1988', verifiedVia: 'id' });

    // The identity and the code are used up.
    const again = await t.api('POST', '/auth/register', { identityToken: identity.token, phone: PHONE, password: 'my-pass-123' });
    expect(again.json().message).toBe('Şəxsiyyət təsdiqi tapılmadı. Yenidən başlayın.');
    expect((await t.api('POST', '/auth/login', { identifier: PHONE, password: 'my-pass-123', role: 'user' })).statusCode).toBe(200);
  });

  it('registry errors: bad FIN, unknown person, wrong serial, already registered', async () => {
    const verify = (fin: string, serial: string) => t.api('POST', '/auth/identity/verify', { method: 'id', fin, serial });
    expect((await verify('12', 'AZE87654321')).json().message).toBe('FİN yanlışdır.');
    expect((await verify('7RT3M9A', 'XX1')).json().message).toBe('Seriya nömrəsi yanlışdır.');
    expect((await verify('ZZZZZZZ', 'AZE87654321')).statusCode).toBe(404);
    expect((await verify('7RT3M9A', 'AZE00000000')).json().message).toBe('Seriya nömrəsi yanlışdır.');
    expect((await verify('5ZK8H2P', 'AZE12345678')).statusCode).toBe(409);
  });

  it('register needs a verified phone', async () => {
    const identity = await verifiedIdentity();
    const res = await t.api('POST', '/auth/register', { identityToken: identity.token, phone: PHONE, password: 'my-pass-123' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('phone_not_verified');
  });

  it('a phone that already has an account → 409', async () => {
    const identity = await verifiedIdentity('4PL9Q2Z', 'AZE11223344');
    await t.api('POST', '/auth/otp/request', { phone: DEMO.citizen.identifier });
    await t.api('POST', '/auth/otp/verify', { phone: DEMO.citizen.identifier, code: t.lastCode() });
    const res = await t.api('POST', '/auth/register', { identityToken: identity.token, phone: DEMO.citizen.identifier, password: 'my-pass-123' });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('phone_taken');
  });

  it('a new code cannot be requested again within 30 seconds', async () => {
    await t.api('POST', '/auth/otp/request', { phone: PHONE });
    expect((await t.api('POST', '/auth/otp/request', { phone: PHONE })).statusCode).toBe(429);
  });

  it('SİMA answers 503 until it is integrated', async () => {
    expect((await t.api('POST', '/auth/sima/start', { purpose: 'login' })).statusCode).toBe(503);
    expect((await t.api('POST', '/auth/identity/verify', { method: 'sima', fin: '7RT3M9A' })).statusCode).toBe(503);
  });
});

describe('POST /auth/password/reset', () => {
  it('code → new password; old sessions end, new password works', async () => {
    const oldToken = await t.login(DEMO.citizen);
    await t.api('POST', '/auth/otp/request', { phone: DEMO.citizen.identifier });
    const code = t.lastCode();
    expect((await t.api('POST', '/auth/otp/verify', { phone: DEMO.citizen.identifier, code })).statusCode).toBe(200);

    const res = await t.api('POST', '/auth/password/reset', { phone: DEMO.citizen.identifier, code, password: 'brand-new-1' });
    expect(res.json()).toEqual({ ok: true });

    expect((await t.api('POST', '/auth/logout', undefined, oldToken)).statusCode).toBe(401);
    expect((await t.api('POST', '/auth/login', DEMO.citizen)).statusCode).toBe(401);
    expect((await t.api('POST', '/auth/login', { ...DEMO.citizen, password: 'brand-new-1' })).statusCode).toBe(200);
    // The code is used up.
    expect((await t.api('POST', '/auth/password/reset', { phone: DEMO.citizen.identifier, code, password: 'another-1' })).statusCode).toBe(401);
  });
});
