import { beforeEach, describe, expect, it } from 'vitest';
import { addDays, todayKey } from '../src/lib/dates.js';
import { DEMO, useTestDb } from './db.js';

const t = useTestDb();

let citizen: string;
beforeEach(async () => {
  citizen = await t.login(DEMO.citizen);
});

const base = { name: 'Parasetamol', dose: '500 mg', times: ['20:00', '08:00'], amounts: { '08:00': 1.5, '20:00': 1, '12:00': 3 }, meal: 'after', days: [1, 3, 5] };
const add = (body: object) => t.api('POST', '/medications', body, citizen);

describe('GET /medications', () => {
  it('lists the seeded schedule in the Medication shape', async () => {
    const list = (await t.api('GET', '/medications', undefined, citizen)).json();
    expect(list.map((m: { name: string }) => m.name)).toEqual(['Amoksisillin', 'Vitamin D', 'Metformin', 'İbuprofen']);
    expect(list[2]).toEqual({
      id: 'med-seed-3', name: 'Metformin', dose: '500 mg', times: ['09:00', '21:00'], amounts: { '09:00': 2 }, meal: 'before',
      days: [0, 1, 2, 3, 4, 5, 6], start: addDays(todayKey(), -60), end: null,
    });
    expect(list[0].end).toBe(addDays(todayKey(), 1));
  });

  it('is citizen-only', async () => {
    expect((await t.api('GET', '/medications', undefined, await t.login(DEMO.manager))).statusCode).toBe(403);
  });
});

describe('POST /medications', () => {
  it('stores times sorted, only non-1 amounts for chosen times, start = today in Baku, end null', async () => {
    const res = await add(base);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ name: 'Parasetamol', times: ['08:00', '20:00'], amounts: { '08:00': 1.5 }, meal: 'after', days: [1, 3, 5], start: todayKey(), end: null });
    expect(res.json().id).toMatch(/^med-/);
  });

  it('reads the old { time } format', async () => {
    const res = await add({ name: 'Vitamin C', dose: '1 tablet', time: '09:00', days: [1, 3, 5] });
    expect(res.json()).toMatchObject({ times: ['09:00'], amounts: {}, meal: 'any' });
  });

  it('gives the form\'s own messages for its rules', async () => {
    expect((await add({ ...base, name: ' ' })).json().message).toBe('Dərmanın adını yazın.');
    expect((await add({ ...base, dose: '' })).json().message).toBe('Dozanı yazın.');
    expect((await add({ ...base, days: [] })).json().message).toBe('Ən azı bir gün seçin.');
    expect((await add({ ...base, times: ['08:00', '08:00'] })).json().message).toBe('Eyni saat iki dəfə seçilib. Saatları fərqli edin.');
    expect((await add({ ...base, start: '2026-12-10', end: '2026-12-09' })).json().message).toBe('Bitmə tarixi başlamadan əvvəl ola bilməz.');
  });

  it('rejects broken input with 400', async () => {
    for (const body of [
      { ...base, times: [] },
      { ...base, times: ['1', '2', '3', '4', '5', '6', '7'].map((h) => `0${h}:00`) },
      { ...base, times: ['25:00'] },
      { ...base, amounts: { '08:00': 0.3 } },
      { ...base, days: [7] },
      { ...base, start: '2026-02-30' },
      { ...base, meal: 'never' },
    ]) {
      expect((await add(body)).statusCode).toBe(400);
    }
  });
});

describe('PATCH / DELETE /medications/:id', () => {
  it('extends and restarts a course; the merged result is checked', async () => {
    const today = todayKey();
    expect((await t.api('PATCH', '/medications/med-seed-1', { end: addDays(today, 8) }, citizen)).json()).toMatchObject({ end: addDays(today, 8), name: 'Amoksisillin' });
    expect((await t.api('PATCH', '/medications/med-seed-4', { start: today, end: addDays(today, 6) }, citizen)).json()).toMatchObject({ start: today, end: addDays(today, 6) });
    const bad = await t.api('PATCH', '/medications/med-seed-4', { end: addDays(today, -1) }, citizen);
    expect(bad.json().message).toBe('Bitmə tarixi başlamadan əvvəl ola bilməz.');
  });

  it('other citizens get 404', async () => {
    const res = await t.api('PATCH', '/medications/med-seed-1', { end: null }, await t.login(DEMO.leyla));
    expect([res.statusCode, res.json().message]).toEqual([404, 'Dərman tapılmadı.']);
  });

  it('deleting a medication also deletes its dose log', async () => {
    const before = (await t.api('GET', '/intakes', undefined, citizen)).json();
    expect(before.some((i: { medId: string }) => i.medId === 'med-seed-1')).toBe(true);
    expect((await t.api('DELETE', '/medications/med-seed-1', undefined, citizen)).json()).toEqual({ ok: true });
    const after = (await t.api('GET', '/intakes', undefined, citizen)).json();
    expect(after.some((i: { medId: string }) => i.medId === 'med-seed-1')).toBe(false);
    expect((await t.api('GET', '/medications', undefined, citizen)).json()).toHaveLength(3);
  });
});

describe('intakes', () => {
  it('lists the last days of the dose log (seeded: 6 days, some skipped, two unanswered)', async () => {
    const list = (await t.api('GET', '/intakes', undefined, citizen)).json();
    expect(list.length).toBeGreaterThan(20);
    expect(list[0]).toEqual({ id: expect.any(String), medId: expect.any(String), date: expect.any(String), time: expect.any(String), status: expect.stringMatching(/^(taken|skipped)$/) });
    expect(list.some((i: { status: string }) => i.status === 'skipped')).toBe(true);
    expect(list.every((i: { date: string }) => i.date < todayKey())).toBe(true);
  });

  it('PUT records a dose and a second answer replaces it', async () => {
    const body = { medId: 'med-seed-2', date: todayKey(), time: '13:00', status: 'taken' };
    const first = (await t.api('PUT', '/intakes', body, citizen)).json();
    const second = (await t.api('PUT', '/intakes', { ...body, status: 'skipped' }, citizen)).json();
    expect(second).toMatchObject({ id: first.id, status: 'skipped' });
    const today = (await t.api('GET', '/intakes', undefined, citizen)).json().filter((i: { date: string }) => i.date === todayKey());
    expect(today).toEqual([second]);
  });

  it('rejects someone else\'s medication and bad dates', async () => {
    const foreign = await t.api('PUT', '/intakes', { medId: 'med-seed-2', date: todayKey(), time: '13:00', status: 'taken' }, await t.login(DEMO.leyla));
    expect(foreign.statusCode).toBe(404);
    expect((await t.api('PUT', '/intakes', { medId: 'med-seed-2', date: '13.12.2026', time: '13:00', status: 'taken' }, citizen)).statusCode).toBe(400);
  });
});

describe('notifications', () => {
  it('lists my notifications newest first and marks them all read', async () => {
    const list = (await t.api('GET', '/notifications', undefined, citizen)).json();
    expect(list.map((n: { id: string }) => n.id)).toEqual(['n-seed-1', 'n-seed-2', 'n-seed-3']);
    expect(list[0]).toMatchObject({ userId: 'u-1', type: 'medication', title: 'Dərman vaxtıdır', body: '{name}, {dose}, {meal}. Saat {time}.', params: { name: 'Amoksisillin', time: '14:00' }, read: false });
    expect((await t.api('POST', '/notifications/read', undefined, citizen)).json()).toEqual({ ok: true });
    expect((await t.api('GET', '/notifications', undefined, citizen)).json().every((n: { read: boolean }) => n.read)).toBe(true);
  });

  it('every role has its own list (staff: empty for now); no token → 401', async () => {
    expect((await t.api('GET', '/notifications', undefined, await t.login(DEMO.leyla))).json()).toEqual([]);
    expect((await t.api('GET', '/notifications', undefined, await t.login(DEMO.appDispatcher))).json()).toEqual([]);
    expect((await t.api('GET', '/notifications')).statusCode).toBe(401);
  });
});
