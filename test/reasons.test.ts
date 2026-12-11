import { beforeEach, describe, expect, it } from 'vitest';
import type { BusMessage } from '../src/realtime/bus.js';
import { DEMO, useTestDb } from './db.js';

const t = useTestDb();

let manager: string;
let dispatcher: string;
let events: BusMessage[];
beforeEach(async () => {
  manager = await t.login(DEMO.manager);
  dispatcher = await t.login(DEMO.appDispatcher);
  events = [];
  t.app.ctx.events.subscribe((message) => events.push(message));
});

type R = { id: string; label: string; active: boolean; citizen: boolean; redFlag: boolean; builtIn: boolean };
const list = async (token?: string): Promise<R[]> => (await t.api('GET', '/reasons', undefined, token)).json();
const patch = (id: string, body: object, token = manager) => t.api('PATCH', `/reasons/${id}`, body, token);

describe('GET /reasons', () => {
  it('anonymous callers and citizens get the 18 SOS complaints, "Digər" last', async () => {
    const anon = await list();
    expect(anon).toHaveLength(18);
    expect(anon.at(-1)).toMatchObject({ id: 'other', label: 'Digər', builtIn: true, citizen: true });
    expect(await list(await t.login(DEMO.citizen))).toEqual(anon);
  });

  it('dispatchers get every active type; managers also see inactive ones', async () => {
    expect(await list(dispatcher)).toHaveLength(30);
    await patch('snake', { active: false });
    expect(await list(dispatcher)).toHaveLength(29);
    expect(await list(manager)).toHaveLength(30);
    expect((await list(manager)).find((r) => r.id === 'snake')).toMatchObject({ active: false });
  });

  it('seeds the red types from the triage rules; there is no priority', async () => {
    const all = await list(manager);
    expect(all.filter((r) => r.redFlag).map((r) => r.id).sort()).toEqual(
      ['bleeding', 'breath', 'chest', 'childbirth', 'choking', 'co', 'foreign', 'heartpain', 'infarct', 'poison', 'stroke'],
    );
    expect(all.find((r) => r.id === 'burn')).toMatchObject({ redFlag: false });
    expect(all.some((r) => 'priority' in r)).toBe(false);
  });
});

describe('POST /reasons', () => {
  it('creates a type before "Digər", audits and publishes it', async () => {
    const res = await t.api('POST', '/reasons', { label: '  Suda   boğulma ', redFlag: true, citizen: true }, manager);
    expect(res.statusCode).toBe(200);
    const created = res.json();
    expect(created).toMatchObject({ label: 'Suda boğulma', redFlag: true, icon: 'flag', active: true, builtIn: false, citizen: true, updatedBy: 'Səadət Kərimli' });
    expect(created.id).toMatch(/^rsn-/);

    const citizenView = await list();
    expect(citizenView.at(-2)).toMatchObject({ id: created.id });
    expect(citizenView.at(-1)).toMatchObject({ id: 'other' });
    expect(events).toContainEqual(expect.objectContaining({ channel: 'reasons', type: 'reason.upserted', reason: expect.objectContaining({ id: created.id }) }));

    const audit = await t.app.ctx.db.auditEntry.findFirst({ orderBy: { at: 'desc' } });
    expect(audit).toMatchObject({ action: 'Yeni çağırış növü', target: 'Suda boğulma (qırmızı, vətəndaş tətbiqində)' });
  });

  it('defaults: plain icon, not in the citizen app; an old client\'s priority is ignored', async () => {
    const plain = (await t.api('POST', '/reasons', { label: 'Yuxusuzluq', redFlag: false, priority: 9 }, manager)).json();
    expect(plain).toMatchObject({ icon: 'aid', citizen: false });
    expect(plain).not.toHaveProperty('priority');
    expect((await list()).map((r) => r.id)).not.toContain(plain.id);
    const audit = await t.app.ctx.db.auditEntry.findFirst({ orderBy: { at: 'desc' } });
    expect(audit?.target).toBe('Yuxusuzluq (sadə)');
  });

  it('rejects short, long and duplicate names (case-insensitive, Azerbaijani İ/i)', async () => {
    const short = await t.api('POST', '/reasons', { label: ' x ', redFlag: false }, manager);
    expect([short.statusCode, short.json().message]).toEqual([400, 'Növün adını yazın.']);
    const long = await t.api('POST', '/reasons', { label: 'a'.repeat(61), redFlag: false }, manager);
    expect(long.json().message).toBe('Ad 60 simvoldan uzun olmamalıdır.');
    const dup = await t.api('POST', '/reasons', { label: 'İNFARKT', redFlag: true }, manager);
    expect([dup.statusCode, dup.json().message]).toEqual([409, 'Bu adda növ artıq var.']);
  });

  it('is manager-only', async () => {
    const res = await t.api('POST', '/reasons', { label: 'Test növ', redFlag: false }, dispatcher);
    expect([res.statusCode, res.json().message]).toEqual([403, 'Bu bölmə yalnız müdir üçündür.']);
    expect((await t.api('POST', '/reasons', { label: 'Test növ', redFlag: false })).statusCode).toBe(401);
  });
});

describe('PATCH /reasons/:id', () => {
  it('changes flags and records who changed it, with the change list in the audit', async () => {
    const res = await patch('snake', { redFlag: true, active: false });
    expect(res.json()).toMatchObject({ redFlag: true, active: false, updatedBy: 'Səadət Kərimli', updatedAt: expect.any(String) });
    const audit = await t.app.ctx.db.auditEntry.findFirst({ orderBy: { at: 'desc' } });
    expect(audit).toMatchObject({ action: 'Çağırış növü dəyişdi', target: 'İlan dişləməsi: qırmızı, deaktiv' });
    expect(events.filter((e) => e.type === 'reason.upserted')).toHaveLength(1);
  });

  it('renames manager-created types but not built-in ones', async () => {
    const created = (await t.api('POST', '/reasons', { label: 'Köhnə ad', redFlag: false }, manager)).json();
    expect((await patch(created.id, { label: 'Yeni ad' })).json()).toMatchObject({ label: 'Yeni ad' });
    const builtIn = await patch('chest', { label: 'Döş ağrısı' });
    expect([builtIn.statusCode, builtIn.json().message]).toEqual([400, 'Sabit növün adı dəyişdirilmir.']);
    expect((await patch(created.id, { label: 'sinə AĞRISI' })).statusCode).toBe(409);
  });

  it('"Digər" stays active and in the citizen app', async () => {
    expect((await patch('other', { active: false })).json().message).toBe('«Digər» növü həmişə aktiv qalır.');
    expect((await patch('other', { citizen: false })).json().message).toBe('«Digər» vətəndaş tətbiqində həmişə qalır.');
    expect((await patch('other', { redFlag: true })).statusCode).toBe(200);
  });

  it('404 for an unknown type; manager-only', async () => {
    const missing = await patch('nope', { active: true });
    expect([missing.statusCode, missing.json().message]).toEqual([404, 'Çağırış növü tapılmadı.']);
    expect((await patch('snake', { active: false }, dispatcher)).statusCode).toBe(403);
  });
});
