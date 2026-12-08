import { beforeEach, describe, expect, it } from 'vitest';
import { DEMO, useTestDb } from './db.js';

const t = useTestDb();

let admin: string;
beforeEach(async () => {
  await t.api('POST', '/auth/login', DEMO.admin);
  admin = await t.login({ ...DEMO.admin, code: t.lastCode() });
});

describe('access', () => {
  it('non-admins get 403 with the admin-only message; no token → 401', async () => {
    const manager = await t.login(DEMO.manager);
    const res = await t.api('GET', '/admin/staff', undefined, manager);
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toBe('Bu əməliyyat yalnız admin üçündür.');
    expect((await t.api('GET', '/admin/staff')).statusCode).toBe(401);
  });
});

describe('GET /admin/staff', () => {
  it('lists every staff account in the Staff shape, without password hashes', async () => {
    const res = await t.api('GET', '/admin/staff', undefined, admin);
    expect(res.statusCode).toBe(200);
    const list = res.json();
    expect(list).toHaveLength(19);
    expect(list[0]).toMatchObject({ id: 'adm-1', role: 'admin' });
    expect(list.find((m: { id: string }) => m.id === 'd-2')).toMatchObject({
      login: 'DSP-0117', desk: 'phone', managerId: 'mgr-1', managerName: 'Səadət Kərimli', status: 'active', rank: 'dispatcher',
    });
    expect(res.body).not.toContain('passwordHash');
    expect(res.body).not.toContain('argon2');
  });
});

describe('POST /admin/staff', () => {
  it('creates a dispatcher with the next service ID and a one-time temporary password', async () => {
    const res = await t.api('POST', '/admin/staff', { name: ' Test Dispetçer ', phone: '050 000 00 00', role: 'dispatcher', managerId: 'mgr-1' }, admin);
    expect(res.statusCode).toBe(200);
    const { member, tempPassword } = res.json();
    expect(member).toMatchObject({
      login: 'DSP-0150', name: 'Test Dispetçer', phone: '+994 50 000 00 00', status: 'invited', desk: 'phone',
      mustChangePassword: true, presence: 'offline', managerName: 'Səadət Kərimli', lastLoginAt: null,
    });
    expect(tempPassword).toMatch(/^Tmp-[A-Za-z0-9]{8}$/);

    const login = await t.api('POST', '/auth/login', { identifier: 'DSP-0150', password: tempPassword, role: 'dispatcher', desk: 'phone' });
    expect(login.json().user.mustChangePassword).toBe(true);

    const audit = (await t.api('GET', '/admin/audit', undefined, admin)).json();
    expect(audit[0]).toMatchObject({ actor: 'Rəşad Məmmədov', action: 'Dispetçer dəvət edildi', target: 'Test Dispetçer (DSP-0150)' });
  });

  it('creates a manager as MDR-0002 without a desk', async () => {
    const res = await t.api('POST', '/admin/staff', { name: 'Yeni Müdir', phone: '+994 12 400 00 12', role: 'manager' }, admin);
    expect(res.json().member).toMatchObject({ login: 'MDR-0002', role: 'manager', desk: null, managerId: null });
  });

  it('rejects an unknown manager, an empty name and a bad phone', async () => {
    const base = { name: 'X Y', phone: '+994 50 000 00 00', role: 'dispatcher' };
    expect((await t.api('POST', '/admin/staff', { ...base, managerId: 'd-1' }, admin)).statusCode).toBe(400);
    expect((await t.api('POST', '/admin/staff', { ...base, name: '  ' }, admin)).statusCode).toBe(400);
    expect((await t.api('POST', '/admin/staff', { ...base, phone: '123' }, admin)).statusCode).toBe(400);
  });
});

describe('PATCH /admin/staff/:id', () => {
  it('moves a dispatcher to another team and edits details, with audit entries', async () => {
    const created = (await t.api('POST', '/admin/staff', { name: 'İkinci Müdir', phone: '+994 12 400 00 13', role: 'manager' }, admin)).json().member;
    const res = await t.api('PATCH', '/admin/staff/d-2', { managerId: created.id, name: 'Orxan Quliyev-Yeni' }, admin);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ managerId: created.id, managerName: 'İkinci Müdir', name: 'Orxan Quliyev-Yeni', desk: 'phone' });

    const actions = (await t.api('GET', '/admin/audit', undefined, admin)).json().map((a: { action: string }) => a.action);
    expect(actions).toContain('Komanda dəyişdirildi');
    expect(actions).toContain('Hesab məlumatı dəyişdirildi');
  });

  it('unknown id → 404', async () => {
    expect((await t.api('PATCH', '/admin/staff/nope', { name: 'A B' }, admin)).statusCode).toBe(404);
    expect((await t.api('PATCH', '/admin/staff/u-1', { name: 'A B' }, admin)).statusCode).toBe(404);
  });
});

describe('POST /admin/staff/:id/status', () => {
  it('blocking ends the sessions and stops login; activating restores it', async () => {
    const token = await t.login(DEMO.appDispatcher);
    const blocked = await t.api('POST', '/admin/staff/d-1/status', { status: 'blocked' }, admin);
    expect(blocked.json()).toMatchObject({ status: 'blocked', presence: 'offline' });
    expect((await t.api('POST', '/auth/logout', undefined, token)).statusCode).toBe(401);
    expect((await t.api('POST', '/auth/login', DEMO.appDispatcher)).statusCode).toBe(403);

    expect((await t.api('POST', '/admin/staff/d-1/status', { status: 'active' }, admin)).json().status).toBe('active');
    expect((await t.api('POST', '/auth/login', DEMO.appDispatcher)).statusCode).toBe(200);
  });

  it('unblocking someone who never changed the temporary password → invited', async () => {
    await t.api('POST', '/admin/staff/d-3/status', { status: 'blocked' }, admin);
    expect((await t.api('POST', '/admin/staff/d-3/status', { status: 'active' }, admin)).json().status).toBe('invited');
  });

  it('an admin cannot block their own account', async () => {
    const res = await t.api('POST', '/admin/staff/adm-1/status', { status: 'blocked' }, admin);
    expect(res.statusCode).toBe(409);
    expect(res.json().message).toBe('Öz hesabınızı bloklaya bilməzsiniz.');
  });
});

describe('POST /admin/staff/:id/reset-password', () => {
  it('issues a new temporary password and ends the old sessions', async () => {
    const token = await t.login(DEMO.phoneDispatcher);
    const res = await t.api('POST', '/admin/staff/d-2/reset-password', undefined, admin);
    const { member, tempPassword } = res.json();
    expect(member.mustChangePassword).toBe(true);
    expect((await t.api('POST', '/auth/logout', undefined, token)).statusCode).toBe(401);
    expect((await t.api('POST', '/auth/login', DEMO.phoneDispatcher)).statusCode).toBe(401);
    const login = await t.api('POST', '/auth/login', { ...DEMO.phoneDispatcher, password: tempPassword });
    expect(login.json().user.mustChangePassword).toBe(true);
  });
});

describe('GET /admin/audit', () => {
  it('returns entries newest first in the AuditEntry shape', async () => {
    const audit = (await t.api('GET', '/admin/audit', undefined, admin)).json();
    expect(audit.map((a: { id: string }) => a.id)).toEqual(['au-seed-3', 'au-seed-2', 'au-seed-1']);
    expect(audit[0]).toEqual({ id: 'au-seed-3', at: expect.any(String), actor: 'Rəşad Məmmədov', action: 'Dispetçer dəvət edildi', target: 'Səbinə Əhmədova (DSP-0124)', params: null });
  });
});
