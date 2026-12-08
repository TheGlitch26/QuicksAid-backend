import { beforeEach, describe, expect, it } from 'vitest';
import type { BusMessage } from '../src/realtime/bus.js';
import { DEMO, useTestDb } from './db.js';

const t = useTestDb();

let nigar: string;
let leyla: string;
let events: BusMessage[];
beforeEach(async () => {
  nigar = await t.login(DEMO.citizen);
  leyla = await t.login(DEMO.leyla);
  events = [];
  t.app.ctx.events.subscribe((message) => events.push(message));
});

const join = (code: string, token = nigar) => t.api('POST', '/family/links', { code }, token);
const notes = async (token: string) => (await t.api('GET', '/notifications', undefined, token)).json();

describe('family members (the ones I invite)', () => {
  it('lists my members in the FamilyMember shape', async () => {
    const list = (await t.api('GET', '/family', undefined, nigar)).json();
    expect(list).toEqual([
      { id: 'f-1', name: 'Samir Həsənov', relation: 'Qardaş', phone: '+994 55 210 44 18', status: 'accepted', shareLocation: true, shareMedical: true, inviteCode: 'TTY-4821' },
      expect.objectContaining({ id: 'f-2', status: 'pending', inviteCode: 'TTY-9034' }),
    ]);
  });

  it('invites someone: pending, a fresh code, phone formatted, relation defaults to "Yaxın"', async () => {
    const res = await t.api('POST', '/family', { name: ' Aynur  Həsənova ', phone: '0502223344' }, nigar);
    expect(res.statusCode).toBe(200);
    const member = res.json();
    expect(member).toMatchObject({ name: 'Aynur Həsənova', relation: 'Yaxın', phone: '+994 50 222 33 44', status: 'pending', shareLocation: true, shareMedical: false });
    expect(member.inviteCode).toMatch(/^TTY-\d{4}$/);
    expect(['TTY-4821', 'TTY-9034', 'TTY-5512', 'TTY-7340']).not.toContain(member.inviteCode);
  });

  it('checks name and phone, and allows at most 10 members', async () => {
    expect((await t.api('POST', '/family', { name: ' ', phone: '0502223344' }, nigar)).json().message).toBe('Ad və soyadı yazın.');
    expect((await t.api('POST', '/family', { name: 'A B', phone: '' }, nigar)).json().message).toBe('Telefon nömrəsini yazın.');
    expect((await t.api('POST', '/family', { name: 'A B', phone: '12345' }, nigar)).json().message).toBe('Nömrəni +994 50 123 45 67 formatında yazın.');
    for (let i = 0; i < 8; i += 1) await t.api('POST', '/family', { name: `Üzv ${i}`, phone: '0502223344' }, nigar);
    const over = await t.api('POST', '/family', { name: 'Artıq', phone: '0502223344' }, nigar);
    expect([over.statusCode, over.json().message]).toEqual([400, 'Ən çox 10 ailə üzvü əlavə etmək olar.']);
  });

  it('changes sharing; another citizen cannot touch my members', async () => {
    expect((await t.api('PATCH', '/family/f-2', { shareMedical: true, name: 'ignored' }, nigar)).json()).toMatchObject({ name: 'Günel Əliyeva', shareMedical: true });
    const foreign = await t.api('PATCH', '/family/f-2', { shareMedical: false }, leyla);
    expect([foreign.statusCode, foreign.json().message]).toEqual([404, 'Ailə üzvü tapılmadı.']);
    await t.api('DELETE', '/family/f-2', undefined, leyla);
    expect((await t.api('GET', '/family', undefined, nigar)).json()).toHaveLength(2);
  });

  it('removes a member', async () => {
    expect((await t.api('DELETE', '/family/f-2', undefined, nigar)).json()).toEqual({ ok: true });
    expect((await t.api('GET', '/family', undefined, nigar)).json().map((m: { id: string }) => m.id)).toEqual(['f-1']);
  });

  it('accepting with nobody linked is only the demo button (DEV_TOOLS); without it → 400', async () => {
    const res = await t.api('POST', '/family/f-2/accept', undefined, nigar);
    expect([res.statusCode, res.json().message]).toEqual([400, 'Bu kodla hələ heç kim müraciət göndərməyib.']);
  });

  it('family and links are citizen-only', async () => {
    expect((await t.api('GET', '/family', undefined, await t.login(DEMO.appDispatcher))).statusCode).toBe(403);
    expect((await t.api('GET', '/family/links')).statusCode).toBe(401);
  });
});

describe('links (joining someone else\'s code)', () => {
  it('join → requested → the owner accepts → accepted, with notifications and a link.updated event', async () => {
    const res = await join(' tty-5512 ');
    expect(res.statusCode).toBe(200);
    const link = res.json();
    expect(link).toMatchObject({ code: 'TTY-5512', name: 'Leyla Həsənova', relation: 'Yaxın', status: 'requested', call: null });
    expect(link.id).toMatch(/^fl-/);
    expect((await t.api('GET', '/family/links', undefined, nigar)).json()).toEqual([link]);

    expect((await notes(leyla))[0]).toMatchObject({ type: 'family', title: '{name} ailə dəvətinizə qoşulmaq istəyir', params: { name: 'Nigar Həsənova' }, read: false });

    const accepted = await t.api('POST', '/family/f-u2-1/accept', undefined, leyla);
    expect(accepted.json()).toMatchObject({ id: 'f-u2-1', status: 'accepted' });
    expect((await t.api('GET', '/family/links', undefined, nigar)).json()[0]).toMatchObject({ id: link.id, status: 'accepted' });
    expect((await notes(nigar))[0]).toMatchObject({ title: '{name} müraciətinizi təsdiqlədi', body: 'İndi o SOS göndərəndə Sizə bildiriş gələcək.', params: { name: 'Leyla Həsənova' } });

    expect(events).toContainEqual(expect.objectContaining({ channel: 'family', type: 'link.updated', userIds: ['u-1'], link: expect.objectContaining({ id: link.id, status: 'accepted' }) }));
    expect(events).toContainEqual(expect.objectContaining({ channel: 'notifications', type: 'notification.created', userIds: ['u-1'] }));
  });

  it('rejects a bad format, my own code, a repeat, an unknown code and a code someone else already used', async () => {
    expect((await join('5512')).json().message).toBe('Kod belə olmalıdır: TTY-1234.');
    const own = await join('TTY-9034');
    expect([own.statusCode, own.json().message]).toEqual([400, 'Bu, sizin öz dəvət kodunuzdur. Onu ailə üzvünüzə göndərin.']);
    expect((await join('TTY-5512')).statusCode).toBe(200);
    const repeat = await join('TTY-5512');
    expect([repeat.statusCode, repeat.json().message]).toEqual([409, 'Bu koda artıq müraciət göndərmisiniz.']);
    const unknown = await join('TTY-0000');
    expect([unknown.statusCode, unknown.json().message]).toEqual([404, 'Bu kodla dəvət tapılmadı. Kodu yenidən yoxlayın.']);
    const used = await join('TTY-5512', await t.login(DEMO.rashad));
    expect(used.statusCode).toBe(404);
  });

  it('limits guessing: 10 attempts per 15 minutes', async () => {
    for (let i = 0; i < 10; i += 1) expect((await join(`TTY-01${String(i).padStart(2, '0')}`)).statusCode).toBe(404);
    expect((await join('TTY-5512')).statusCode).toBe(429);
  });

  it('leaving frees the code; the owner sees the invite waiting again', async () => {
    const link = (await join('TTY-5512')).json();
    await t.api('POST', '/family/f-u2-1/accept', undefined, leyla);
    expect((await t.api('DELETE', `/family/links/${link.id}`, undefined, nigar)).json()).toEqual({ ok: true });
    expect((await t.api('GET', '/family/links', undefined, nigar)).json()).toEqual([]);
    expect((await t.api('GET', '/family', undefined, leyla)).json()[0]).toMatchObject({ id: 'f-u2-1', status: 'pending' });
    expect((await join('TTY-5512', await t.login(DEMO.rashad))).statusCode).toBe(200);
  });

  it('when the owner removes the member, the link disappears for the linked citizen', async () => {
    await join('TTY-7340');
    const rashad = await t.login(DEMO.rashad);
    await t.api('DELETE', '/family/f-u3-1', undefined, rashad);
    expect((await t.api('GET', '/family/links', undefined, nigar)).json()).toEqual([]);
  });
});
