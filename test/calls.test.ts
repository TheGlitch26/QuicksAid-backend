import { beforeEach, describe, expect, it } from 'vitest';
import type { BusMessage } from '../src/realtime/bus.js';
import { DEMO, useTestDb } from './db.js';

const t = useTestDb();

const TURAL = { identifier: 'DSP-0132', password: 'demo1234', role: 'dispatcher', desk: 'app' } as const; // d-7, no calls
const HERE = { label: 'Nərimanov, Atatürk prospekti 20', lat: 40.3656, lng: 49.8598 };
const SOS = { symptomId: 'chest', provider: 'government', service: 'ambulance', hospitalId: null, doctor: null, note: '', voice: null, shareMedical: true, location: HERE, forOther: null };

let nigar: string;
let fərida: string; // d-1, app desk
let orxan: string; // d-2, phone desk
let manager: string;
let events: BusMessage[];
beforeEach(async () => {
  [nigar, fərida, orxan, manager] = await Promise.all([t.login(DEMO.citizen), t.login(DEMO.appDispatcher), t.login(DEMO.phoneDispatcher), t.login(DEMO.manager)]);
  events = [];
  t.app.ctx.events.subscribe((message) => events.push(message));
});

const get = async (path: string, token: string) => (await t.api('GET', path, undefined, token)).json();
const patch = (id: string, body: unknown, token = fərida) => t.api('PATCH', `/calls/${id}`, body, token);
const notes = (token: string) => get('/notifications', token);
const sos = async (body: object = {}, token = nigar) => {
  const res = await t.api('POST', '/calls', { ...SOS, ...body }, token);
  expect(res.statusCode).toBe(200);
  return res.json();
};

describe('lists', () => {
  it('a dispatcher sees their own calls and their desk’s waiting ones; the manager sees all', async () => {
    const ids = (list: Array<{ id: string }>) => list.map((call) => call.id).sort();
    expect(ids(await get('/calls', fərida))).toEqual(['sos-301', 'sos-352', 'sos-391', 'sos-402', 'sos-409', 'sos-415', 'sos-416', 'sos-417', 'sos-418', 'sos-398'].sort());
    expect(ids(await get('/calls', orxan))).toEqual(['ph-0398', 'ph-0410', 'ph-0415']);
    expect(await get('/calls', manager)).toHaveLength(17);
    expect((await t.api('GET', '/calls', undefined, nigar)).statusCode).toBe(403);
  });

  it('the citizen gets their own history, never the internal notes', async () => {
    await t.api('POST', '/calls/sos-352/notes', { text: 'Daxili qeyd' }, manager);
    const mine = await get('/calls/mine', nigar);
    expect(mine.map((call: { id: string }) => call.id)).toEqual(['sos-352', 'sos-301']);
    expect(mine[0]).toMatchObject({ status: 'closed', outcome: 'done', notes: [] });
    expect(mine[0]).not.toHaveProperty('rating');
  });

  it('crews on a call are busy for staff (activeCall)', async () => {
    const units = await get('/ambulances', fərida);
    const byId = Object.fromEntries(units.map((unit: { id: string }) => [unit.id, unit]));
    expect(byId['TTY-03'].activeCall).toEqual({ id: 'sos-416', protocol: expect.any(String), status: 'on-way' });
    expect(byId['TTY-23'].activeCall).toMatchObject({ id: 'ph-0410', status: 'transporting' });
    expect(byId['TTY-07'].activeCall).toBeNull(); // sos-417 is only accepted
  });
});

describe('citizen SOS', () => {
  it('creates a pending call with triage, the nearest free crew, the medical card and a notification', async () => {
    const call = await sos({ note: 'Huşunu itirdi' });
    expect(call).toMatchObject({
      source: 'app', status: 'pending', protocol: '260070418', userId: 'u-1', dispatcherId: null, name: 'Nigar Həsənova', phone: '+994 50 555 12 34',
      symptom: 'Sinə ağrısı', redFlag: true, suggestedRedFlag: true, levelConfirmed: false, triageFlags: ['symptom', 'huşunu itir'],
      condition: 'Miqren', location: HERE.label, lat: HERE.lat, lng: HERE.lng, provider: 'government', service: 'ambulance',
      hospitalId: null, notes: [], forOther: null, // government: the dispatcher picks the hospital later
      summary: 'Ambulans: Sinə ağrısı.', reason: 'Sinə ağrısı + Miqren · nümunə triaj qaydası',
    });
    expect(call.id).toMatch(/^sos-/);
    expect(call.photo).toMatch(/^data:image/);
    expect(call.medical).toMatchObject({ blood: 'A(II) Rh+', allergies: 'Penisillin', records: [expect.objectContaining({ title: 'Miqren müayinəsi' }), expect.objectContaining({ title: 'Qan analizi' })] });
    expect(call.events).toEqual([expect.objectContaining({ type: 'created', actor: 'Nigar Həsənova', text: 'Çağırış göndərildi: {service}', params: { service: 'Ambulans' } })]);
    expect(call.messages).toEqual([expect.objectContaining({ from: 'user', text: 'Huşunu itirdi' })]);
    // Not a busy crew (TTY-21/22/23 are on calls), and an ETA from its distance.
    expect(['TTY-02', 'TTY-07', 'TTY-24']).toContain(call.ambulanceId);
    expect(call.eta).toBeGreaterThanOrEqual(3);
    expect((await notes(nigar))[0]).toMatchObject({ type: 'sos', title: 'Çağırış göndərildi', body: '{service}.', params: { service: 'Ambulans' } });
    expect(events.some((m) => m.channel === 'calls' && m.type === 'call.upserted')).toBe(true);
    expect((await get('/calls', fərida)).some((item: { id: string }) => item.id === call.id)).toBe(true);
    expect((await get('/calls', orxan)).some((item: { id: string }) => item.id === call.id)).toBe(false);
  });

  it('without medical sharing: no card, "Paylaşılmır"; a plain type is Sadə', async () => {
    const call = await sos({ symptomId: 'burn', shareMedical: false, location: null });
    expect(call).toMatchObject({ medical: null, condition: 'Paylaşılmır', redFlag: false, suggestedRedFlag: false, triageFlags: [], location: 'Məkan paylaşılmır', lat: null, eta: null });
  });

  it('medical conditions no longer raise the level; a danger word in the note does', async () => {
    // Nigar's card has "Miqren"; under the old rules a risk condition added a point.
    expect(await sos({ symptomId: 'pressure' })).toMatchObject({ redFlag: false, reason: 'Arterial təzyiq + Miqren · nümunə triaj qaydası' });
    expect(await sos({ symptomId: 'pressure', note: 'Cavab vermir' })).toMatchObject({ redFlag: true, triageFlags: ['cavab vermir'] });
  });

  it('a red type follows the manager\'s catalogue', async () => {
    await t.api('PATCH', '/reasons/burn', { redFlag: true }, manager);
    expect(await sos({ symptomId: 'burn' })).toMatchObject({ redFlag: true, triageFlags: ['symptom'] });
  });

  it('private: the chosen clinic stays, else the nearest active one; a government hospitalId is ignored', async () => {
    expect((await sos({ provider: 'private', hospitalId: 'private-4' })).hospitalId).toBe('private-4');
    expect((await sos({ provider: 'private' })).hospitalId).toMatch(/^private-/);
    expect((await sos({ provider: 'private', hospitalId: 'gov-1' })).hospitalId).toMatch(/^private-/);
    expect((await sos({ hospitalId: 'gov-1' })).hospitalId).toBeNull();
    const clinic = await sos({ provider: 'private', hospitalId: 'private-4' });
    expect((await notes(nigar))[0]).toMatchObject({ body: '{service}, {hospital}.', params: { service: expect.any(String), hospital: 'German Hospital' } });
    expect(clinic.provider).toBe('private');
  });

  it('a non-urgent service with a serious complaint comes in red and warns the dispatcher', async () => {
    const doctor = { patientType: 'child', specialty: 'pediatrician' };
    const mild = await sos({ provider: 'private', service: 'doctor', doctor, symptomId: 'fever' });
    expect(mild).toMatchObject({ redFlag: false, service: 'doctor', doctor, summary: 'Evə həkim çağırışı: Temperatur. İstənilən həkim: Pediatr (uşaq üçün).' });
    expect(mild.ambulanceId).toMatch(/^HK-/);
    const serious = await sos({ provider: 'private', service: 'doctor', doctor, symptomId: 'chest' });
    expect(serious.redFlag).toBe(true);
    expect(serious.summary).toContain('Şikayət təcili ola bilər: ambulans göndərməyi nəzərdən keçirin.');
  });

  it('for someone else: their name and age, the citizen as caller, no medical data or photo', async () => {
    const call = await sos({ forOther: { name: '', age: '70', gender: 'male', relation: 'neighbor', addressNote: '  3-cü giriş, 5-ci mərtəbə ' } });
    expect(call).toMatchObject({ name: 'Naməlum şəxs', age: 70, gender: 'male', forOther: { relation: 'neighbor', addressNote: '3-cü giriş, 5-ci mərtəbə' }, callerName: 'Nigar Həsənova', callerPhone: '+994 50 555 12 34', medical: null, photo: null, condition: 'Paylaşılmır' });
  });

  it('cancel: only the owner, only before the crew arrives', async () => {
    const call = await sos();
    expect((await t.api('POST', `/calls/${call.id}/cancel`, undefined, await t.login(DEMO.leyla))).statusCode).toBe(404);
    const res = await t.api('POST', `/calls/${call.id}/cancel`, undefined, nigar);
    expect(res.json()).toMatchObject({ status: 'closed', cancelled: true, outcome: null, eta: null });
    expect(res.json().events.at(-1)).toMatchObject({ type: 'cancelled', actor: 'Nigar Həsənova', text: 'İstifadəçi çağırışı ləğv etdi' });
    expect((await notes(nigar))[0]).toMatchObject({ title: 'Çağırış ləğv edildi', body: 'Yenidən kömək lazım olsa, SOS göndərin.' });
    const again = await t.api('POST', `/calls/${call.id}/cancel`, undefined, nigar);
    expect([again.statusCode, again.json().message]).toEqual([409, 'Bu mərhələdə çağırışı ləğv etmək olmur.']);
  });

  it('chat: empty is refused, a dispatcher message notifies the citizen', async () => {
    const call = await sos();
    expect((await t.api('POST', `/calls/${call.id}/messages`, { text: '  ' }, nigar)).json().message).toBe('Mesaj boşdur.');
    await t.api('POST', `/calls/${call.id}/messages`, { text: 'Qapı açıqdır' }, nigar);
    const res = await t.api('POST', `/calls/${call.id}/messages`, { text: 'Ekipaj yoldadır' }, fərida);
    expect(res.json().messages.map((m: { from: string; text: string }) => [m.from, m.text])).toEqual([['user', 'Qapı açıqdır'], ['dispatcher', 'Ekipaj yoldadır']]);
    expect((await notes(nigar))[0]).toMatchObject({ type: 'message', title: 'Dispetçerdən mesaj', body: 'Ekipaj yoldadır' });
    expect((await t.api('POST', '/calls/ph-0415/messages', { text: 'x' }, nigar)).statusCode).toBe(404);
  });

  it('the address note is optional and cut to 300 characters', async () => {
    const empty = await sos({ forOther: { relation: 'passerby', addressNote: '   ' } });
    expect(empty.forOther).toEqual({ relation: 'passerby', addressNote: null });
    const long = await sos({ forOther: { relation: 'other', addressNote: 'a'.repeat(400) } });
    expect(long.forOther.addressNote).toHaveLength(300);
  });

  it('rating is gone', async () => {
    expect((await t.api('POST', '/calls/sos-301/rating', { stars: 3 }, nigar)).statusCode).toBe(404);
  });
});

describe('dispatcher steps', () => {
  it('accept: an app dispatcher takes a waiting call; the second one gets 409', async () => {
    const res = await t.api('POST', '/calls/sos-418/accept', undefined, fərida);
    expect(res.json()).toMatchObject({ status: 'accepted', dispatcherId: 'd-1', dispatcherName: 'Fəridə Dadaşova' });
    expect(res.json().events.at(-1)).toMatchObject({ type: 'accepted', text: 'Dispetçer qəbul etdi: {name}', params: { name: 'Fəridə Dadaşova' } });
    const late = await t.api('POST', '/calls/sos-418/accept', undefined, await t.login(TURAL));
    expect([late.statusCode, late.json().message]).toEqual([409, 'Bu çağırışı artıq başqa dispetçer qəbul edib.']);
    expect((await t.api('POST', '/calls/sos-418/accept', undefined, manager)).json().message).toBe('Çağırışı yalnız dispetçer qəbul edir.');
  });

  it('two dispatchers accepting at once: exactly one wins', async () => {
    const tural = await t.login(TURAL);
    const results = await Promise.all([t.api('POST', '/calls/sos-418/accept', undefined, fərida), t.api('POST', '/calls/sos-418/accept', undefined, tural)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  });

  it('the whole way: on-way → arrived → hosp-request → hosp-selected → transporting → closed, with citizen notifications', async () => {
    const call = await sos();
    const step = async (body: object) => {
      const res = await patch(call.id, body);
      expect(res.statusCode, res.body).toBe(200);
      return res.json();
    };
    // "Send the crew" on a waiting call: accepted first, level confirmed.
    let now = await step({ status: 'on-way' });
    expect(now).toMatchObject({ status: 'on-way', dispatcherId: 'd-1', levelConfirmed: true });
    expect(now.events.map((e: { type: string }) => e.type)).toEqual(['created', 'level', 'accepted', 'on-way']);
    expect(now.events[1]).toMatchObject({ text: 'Dərəcə təsdiqləndi: {level}', params: { level: 'Qırmızı' } });
    expect((await get('/ambulances', fərida)).find((u: { id: string }) => u.id === call.ambulanceId).activeCall).toMatchObject({ id: call.id });
    now = await step({ status: 'arrived' });
    expect(now.eta).toBeNull();
    await step({ status: 'hosp-request' });
    const noHospital = await patch(call.id, { status: 'hosp-selected' });
    expect([noHospital.statusCode, noHospital.json().message]).toEqual([400, 'Xəstəxananı seçin.']);
    now = await step({ status: 'hosp-selected', hospitalId: 'gov-2' });
    expect(now.hospitalId).toBe('gov-2');
    expect(now.events.at(-1)).toMatchObject({ type: 'hosp-selected', params: expect.objectContaining({ hospital: 'Şəhər Xəstəxanası №1' }) });
    await step({ status: 'transporting' });
    const noReason = await patch(call.id, { status: 'closed', outcome: 'hospitalized' });
    expect(noReason.json().message).toBe('Əl ilə bağlamanın səbəbini yazın.');
    now = await step({ status: 'closed', outcome: 'hospitalized', manualReason: 'Həkim ratsiya ilə bildirdi' });
    expect(now).toMatchObject({ status: 'closed', outcome: 'hospitalized', manualClose: { reason: 'Həkim ratsiya ilə bildirdi', by: 'Fəridə Dadaşova' } });
    expect(now.events.slice(-2).map((e: { type: string; text: string }) => [e.type, e.text])).toEqual([
      ['closed', 'Xəstə xəstəxanaya təhvil verildi'],
      ['update', 'Dispetçer əl ilə bağladı. Səbəb: {reason}'],
    ]);
    const titles = (await notes(nigar)).map((n: { title: string }) => n.title);
    expect(titles.slice(0, 7)).toEqual(['Xəstəxanaya təhvil verildi', 'Xəstəxanaya aparılır', 'Xəstəxana seçildi', 'Hospitalizasiya icazəsi istənib', 'Yerə çatdı', 'Yoldadır', 'Qəbul edildi']);
    const done = await patch(call.id, { status: 'on-way' });
    expect([done.statusCode, done.json().message]).toEqual([409, 'Bu addıma indi keçmək olmur.']);
  });

  it('refusing hospitalisation sends the call back to "arrived"', async () => {
    const res = await patch('sos-414', { status: 'arrived' }, await t.login({ identifier: 'DSP-0131', password: 'demo1234', role: 'dispatcher', desk: 'app' }));
    expect(res.json()).toMatchObject({ status: 'arrived' });
    expect(res.json().events.at(-1)).toMatchObject({ type: 'hosp-denied', text: 'Hospitalizasiya icazəsi verilmədi: yerində yardım' });
  });

  it('rules: invalid step, no crew, someone else’s call, bad outcome', async () => {
    expect((await patch('sos-417', { status: 'arrived' })).json().message).toBe('Bu addıma indi keçmək olmur.');
    const other = await patch('ph-0415', { status: 'on-way' });
    expect([other.statusCode, other.json().message]).toEqual([403, 'Bu çağırış başqa dispetçerə aiddir.']);
    expect((await patch('sos-417', { status: 'closed', outcome: 'lost' })).json().message).toBe('Nəticə yanlışdır.');
    await t.db.call.update({ where: { id: 'sos-415' }, data: { ambulanceId: null } });
    const noCrew = await patch('sos-415', { status: 'on-way' });
    expect([noCrew.statusCode, noCrew.json().message]).toEqual([409, 'Əvvəl ekipaj təyin edin.']);
  });

  it('refusals: who refused is required; "refused" before the crew, "doctor-refused" with it', async () => {
    expect((await patch('sos-417', { status: 'closed', outcome: 'doctor-refused', refusal: { byName: 'Oğlu' } })).json().message).toBe('Həkimə imtina yalnız ekipaj yerində olanda qeyd olunur.');
    expect((await patch('sos-417', { status: 'closed', outcome: 'refused', refusal: { byName: ' ' } })).json().message).toBe('Çağırışı ləğv edən şəxsi yazın.');
    const res = await patch('sos-417', { status: 'closed', outcome: 'refused', refusal: { byName: 'Oğlu, Kamran', byPhone: '+994 50 111 22 33' } });
    expect(res.json()).toMatchObject({ status: 'closed', outcome: 'refused', manualClose: null, refusal: { byName: 'Oğlu, Kamran', dispatcher: 'Fəridə Dadaşova' } });
    expect(res.json().events.at(-1)).toMatchObject({ text: 'Xəstə imtina etdi. İmtina edən: {by}', params: expect.objectContaining({ by: 'Oğlu, Kamran' }) });
    const onScene = await patch('ph-0410', { status: 'closed', outcome: 'refused', refusal: { byName: 'X' } }, orxan);
    expect(onScene.json().message).toBe('Ekipaj yerindədir: «Həkimə imtina» seçin.');
  });

  it('level: confirm, or change with a reason', async () => {
    const noReason = await patch('sos-417', { redFlag: false, levelReason: '  ' });
    expect([noReason.statusCode, noReason.json().message]).toEqual([400, 'Dərəcəni dəyişmək üçün səbəb yazın.']);
    const changed = (await patch('sos-417', { redFlag: false, levelReason: 'Huşu yerindədir' })).json();
    expect(changed).toMatchObject({ redFlag: false, suggestedRedFlag: true, levelConfirmed: true });
    expect(changed.events.at(-1)).toMatchObject({
      type: 'level', text: 'Dərəcə dəyişdirildi: {from} → {to}. Səbəb: {reason}', params: { from: 'Qırmızı', to: 'Sadə', reason: 'Huşu yerindədir' },
    });
    // The same level again is no change (no reason needed, no event).
    expect((await patch('sos-417', { redFlag: false })).json().events).toHaveLength(changed.events.length);
    const confirmed = (await patch('sos-415', { confirmLevel: true })).json();
    expect(confirmed).toMatchObject({ redFlag: true, levelConfirmed: true });
    expect(confirmed.events.at(-1)).toMatchObject({ type: 'level', text: 'Dərəcə təsdiqləndi: {level}', params: { level: 'Qırmızı' } });
    expect((await patch('sos-415', { confirmLevel: true })).json().events).toHaveLength(confirmed.events.length);
  });

  it('place, details, crew, provider and waiting list', async () => {
    const far = await patch('sos-417', { location: { lat: 41.5, lng: 49.8 } });
    expect([far.statusCode, far.json().message]).toEqual([400, 'Ünvan xidmət ərazisindən kənardadır.']);
    let call = (await patch('sos-417', { location: { address: { districtId: 'nasimi', street: 'Nizami küçəsi', building: '45' } } })).json();
    expect(call.location).toBe('Nəsimi rayonu, Nizami küçəsi, bina 45');
    expect(call.events.at(-1)).toMatchObject({ type: 'update', text: 'Ünvan dəyişdirildi: {address}' });
    call = (await patch('sos-417', { details: { name: 'Aysel Məmmədova', age: 43, callerName: 'Qızı' } })).json();
    expect(call).toMatchObject({ age: 43, callerName: 'Qızı' });
    expect(call.events.at(-1).params).toEqual({ fields: 'age, callerName' });
    call = (await patch('sos-417', { ambulanceId: 'TTY-24', waitCrew: true })).json();
    expect(call).toMatchObject({ ambulanceId: 'TTY-24', waitingCrew: { by: 'Fəridə Dadaşova' } });
    expect(call.events.slice(-2).map((e: { type: string }) => e.type)).toEqual(['update', 'assigned']);
    expect((await patch('sos-417', { ambulanceId: 'TTY-99' })).statusCode).toBe(404);
    call = (await patch('sos-417', { provider: 'private' })).json();
    expect(call).toMatchObject({ provider: 'private', service: 'ambulance' });
    call = (await patch('sos-418', { provider: 'government' }, manager)).json();
    expect(call).toMatchObject({ provider: 'government', service: 'ambulance', doctor: null });
    call = (await patch('sos-417', { status: 'on-way' })).json();
    expect(call.waitingCrew).toBeNull();
  });

  it('notes: staff only, the citizen never sees them', async () => {
    expect((await t.api('POST', '/calls/sos-352/notes', { text: 'x' }, nigar)).json().message).toBe('İcazə yoxdur.');
    expect((await t.api('POST', '/calls/sos-417/notes', { text: ' ' }, fərida)).json().message).toBe('Qeyd boşdur.');
    const res = await t.api('POST', '/calls/sos-417/notes', { text: 'Ailəsi ilə əlaqə saxlanıldı' }, manager);
    expect(res.json().notes).toEqual([expect.objectContaining({ by: 'Səadət Kərimli', role: 'manager', text: 'Ailəsi ilə əlaqə saxlanıldı' })]);
  });

  it('transfer: manager only, to a dispatcher', async () => {
    expect((await t.api('POST', '/calls/ph-0415/transfer', { to: 'd-11' }, orxan)).json().message).toBe('Bu bölmə yalnız müdir üçündür.');
    expect((await t.api('POST', '/calls/ph-0415/transfer', { to: 'mgr-1' }, manager)).json().message).toBe('Çağırış və ya dispetçer tapılmadı.');
    const res = await t.api('POST', '/calls/ph-0415/transfer', { to: 'd-11' }, manager);
    expect(res.json()).toMatchObject({ dispatcherId: 'd-11', dispatcherName: 'Ramil Cəfərov' });
    expect(res.json().events.at(-1)).toMatchObject({ type: 'transfer', params: { from: 'Orxan Quliyev', to: 'Ramil Cəfərov' } });
  });

  it('a desk change waits until the dispatcher’s last call is closed', async () => {
    const tural = await t.login(TURAL);
    await t.api('POST', '/calls/sos-418/accept', undefined, tural);
    await t.db.user.update({ where: { id: 'd-7' }, data: { pendingDesk: 'phone' } });
    await patch('sos-418', { status: 'closed', outcome: 'done', manualReason: 'Həkim yerində yardım etdi' }, tural);
    expect(await t.db.user.findUnique({ where: { id: 'd-7' }, select: { desk: true, pendingDesk: true } })).toEqual({ desk: 'phone', pendingDesk: null });
    expect(events.some((m) => m.channel === 'staff' && m.type === 'staff.updated')).toBe(true);
  });
});

describe('phone desk', () => {
  const SHEET = {
    address: { districtId: 'nasimi', street: 'Nizami küçəsi', building: '45', block: '', floor: '2', apt: '12', landmark: ' aptek ' },
    symptomId: 'pressure',
    note: 'Təzyiq 190',
    patient: { fin: '3kd72pa', name: 'Tamara', surname: 'Orlova', patronymic: 'İvanovna', age: 84, gender: 'female', birthDate: '06.02.1942' },
    caller: { phone: '0501112233', extraPhone: '', name: 'Qızı' },
    provider: 'government',
  };

  it('creates an accepted call for the phone dispatcher, geocoded and triaged', async () => {
    const res = await t.api('POST', '/calls/phone', SHEET, orxan);
    expect(res.statusCode, res.body).toBe(200);
    const call = res.json();
    expect(call).toMatchObject({
      source: 'phone', status: 'accepted', userId: null, dispatcherId: 'd-2', dispatcherName: 'Orxan Quliyev', name: 'Orlova Tamara İvanovna', age: 84, gender: 'female',
      fin: '3KD72PA', birthDate: '06.02.1942', phone: '+994 50 111 22 33', callerPhone: '+994 50 111 22 33', callerName: 'Qızı', condition: 'Telefonla', messages: [], medical: null, photo: null,
      location: 'Nəsimi rayonu, Nizami küçəsi, bina 45, mərtəbə 2, mənzil 12', redFlag: false, hospitalId: null, // pressure is Sadə; a phone call has no medical card
    });
    expect(call.address).toEqual({ districtId: 'nasimi', street: 'Nizami küçəsi', building: '45', block: '', floor: '2', apt: '12', landmark: 'aptek' });
    expect(call.lat).toBeCloseTo(40.37, 1);
    expect(call.events).toEqual([expect.objectContaining({ type: 'created', actor: 'Orxan Quliyev', text: 'Zəng qəbul edildi, çağırış yaradıldı' })]);
    expect(call.id).toMatch(/^ph-/);
  });

  it('checks the desk, the reason, the caller and the address', async () => {
    expect((await t.api('POST', '/calls/phone', SHEET, fərida)).json().message).toBe('Zəng vərəqəsini yalnız zəng dispetçeri yaradır.');
    expect((await t.api('POST', '/calls/phone', SHEET, manager)).json().message).toBe('Zəng vərəqəsini yalnız zəng dispetçeri yaradır.');
    expect((await t.api('POST', '/calls/phone', { ...SHEET, symptomId: 'nope' }, orxan)).json().message).toBe('Çağırışın səbəbini seçin.');
    expect((await t.api('POST', '/calls/phone', { ...SHEET, caller: { phone: ' ' } }, orxan)).json().message).toBe('Çağıran şəxsin nömrəsini yazın.');
    expect((await t.api('POST', '/calls/phone', { ...SHEET, address: { districtId: 'nasimi', street: '' } }, orxan)).json().message).toBe('Ünvanı yazın: rayon və küçə.');
    const unnamed = (await t.api('POST', '/calls/phone', { ...SHEET, patient: {} }, orxan)).json();
    expect(unnamed.name).toBe('Naməlum xəstə');
  });

  it('registry lookup by FIN', async () => {
    expect((await t.api('POST', '/registry/lookup', { fin: '12' }, orxan)).json().message).toBe('FİN 7 simvol olmalıdır.');
    const missing = await t.api('POST', '/registry/lookup', { fin: 'ZZZZZZZ' }, orxan);
    expect([missing.statusCode, missing.json().message]).toEqual([404, 'Bu FİN ilə şəxs tapılmadı (demo). Məlumatı əl ilə yazın.']);
    expect((await t.api('POST', '/registry/lookup', { fin: '3kd72pa' }, orxan)).json()).toEqual({
      fin: '3KD72PA', name: 'Tamara', surname: 'Orlova', patronymic: 'İvanovna', birthDate: '06.02.1942', age: expect.any(Number), gender: 'female', address: 'Xətai rayonu, Nobel prospekti 15',
    });
    expect((await t.api('POST', '/registry/lookup', { fin: '3KD72PA' }, nigar)).statusCode).toBe(403);
  });
});

describe('family', () => {
  it('emergency contacts see the SOS on their link and get a notification on every status change', async () => {
    const leyla = await t.login(DEMO.leyla);
    // Nigar joins Leyla's invite, Leyla accepts: Nigar is now Leyla's emergency contact.
    const link = (await t.api('POST', '/family/links', { code: 'TTY-5512' }, nigar)).json();
    await t.api('POST', '/family/f-u2-1/accept', undefined, leyla);

    const call = await sos({}, leyla);
    const links = await get('/family/links', nigar);
    expect(links.find((item: { id: string }) => item.id === link.id).call).toMatchObject({
      id: call.id, symptom: 'Sinə ağrısı', status: 'pending', hospital: null, hospitalPoint: null,
      patient: { lat: HERE.lat, lng: HERE.lng, label: HERE.label }, events: [{ type: 'created', at: expect.any(String) }],
    });
    expect(links[0].call.medical).toBeUndefined();
    expect((await notes(nigar))[0]).toMatchObject({ type: 'family', title: '{name}: {status}', body: 'SOS göndərdi: {symptom}.', params: expect.objectContaining({ name: 'Leyla Həsənova', status: 'SOS' }) });

    await patch(call.id, { status: 'on-way' });
    const update = events.filter((m) => m.channel === 'family' && m.type === 'link.updated').at(-1)!;
    expect(update.userIds).toEqual(['u-1']);
    expect((update.link as { call: { status: string } }).call.status).toBe('on-way');
    expect((await notes(nigar))[0]).toMatchObject({ body: 'Ekipaj {unit}.', params: expect.objectContaining({ status: 'Yoldadır' }) });

    // The contact answers; the owner is told.
    const reply = await t.api('POST', `/calls/${call.id}/family-replies`, { reply: 'Yoldayam' }, nigar);
    expect(reply.statusCode, reply.body).toBe(200);
    expect(reply.json()).toMatchObject({ familyReplies: [{ memberId: 'f-u2-1', name: 'Nigar Həsənova', reply: 'Yoldayam' }], medical: null, messages: [] });
    expect((await notes(leyla))[0]).toMatchObject({ type: 'family', title: '{name}: {reply}', params: { name: 'Nigar Həsənova', reply: 'Yoldayam' } });
  });

  it('the owner can answer for an accepted member (the demo card); bad replies are refused', async () => {
    const call = await sos();
    expect((await t.api('POST', `/calls/${call.id}/family-replies`, { memberId: 'f-1', reply: 'Salam' }, nigar)).json().message).toBe('Cavab göndərilmədi.');
    expect((await t.api('POST', `/calls/${call.id}/family-replies`, { memberId: 'f-2', reply: 'Yoldayam' }, nigar)).json().message).toBe('Cavab göndərilmədi.');
    await t.api('POST', `/calls/${call.id}/family-replies`, { memberId: 'f-1', reply: 'Zəng edirəm' }, nigar);
    const res = await t.api('POST', `/calls/${call.id}/family-replies`, { memberId: 'f-1', reply: 'Yoldayam' }, nigar);
    expect(res.json().familyReplies).toEqual([{ memberId: 'f-1', name: 'Samir Həsənov', reply: 'Yoldayam', at: expect.any(String) }]);
  });

  it('a call for someone else does not reach the family', async () => {
    const leyla = await t.login(DEMO.leyla);
    await t.api('POST', '/family/links', { code: 'TTY-5512' }, nigar);
    await t.api('POST', '/family/f-u2-1/accept', undefined, leyla);
    await sos({ forOther: { name: 'Qonşu', relation: 'neighbor' } }, leyla);
    expect((await get('/family/links', nigar))[0].call).toBeNull();
  });
});
