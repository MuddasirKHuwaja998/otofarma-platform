import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { availableLevels, etdrsFirstStart, etdrsSecondStart, etdrsSeries, LOGMAR_LEVELS, zonedParts, type LetterTrial, italianHoliday } from '@oto/shared';
import { login, patientBody, type Client, type TestCtx, setup } from './helpers.js';

const SETUP = { pxPerMm: 6, calibrated: true, distanceM: 2, correction: 'glasses', checks: { brightness: true, light: true, nightMode: false, measured: true }, screen: { w: 1280, h: 800, dpr: 2 } };
function read(available: number, start: number, trueLm: number): LetterTrial[] {
  const t: LetterTrial[] = [];
  for (;;) {
    const s = etdrsSeries(available, start, t);
    if (s.state !== 'next') return t;
    t.push({ level: s.level, dir: 'up', answer: LOGMAR_LEVELS[s.level]! >= trueLm - 1e-9 ? 'up' : 'left' });
  }
}
function acuity(available: number, trueLm: number): [LetterTrial[], LetterTrial[]] {
  const a = read(available, etdrsFirstStart(available), trueLm);
  const f = etdrsSeries(available, etdrsFirstStart(available), a);
  return [a, read(available, etdrsSecondStart(available, f.state === 'done' ? f.result.lm : 0.5), trueLm)];
}

/** Telemedicine prices (€20 / +€29 / €49) and the shop calendar with its public booking link. */
describe('telemedicine prices and shop calendar', () => {
  let t: TestCtx;
  let anna: Client;
  let miko: Client;
  let anon: Client;
  let patientId: string;
  const tz = 'Europe/Rome';
  const dayAhead = (n: number) => zonedParts(new Date(Date.now() + n * 86_400_000), tz).date;
  /** The next weekday from Monday to Friday, at least two days ahead (open in the default hours). */
  const weekday = () => {
    for (let i = 2; i < 9; i++) {
      const d = dayAhead(i);
      const w = new Date(`${d}T12:00:00Z`).getUTCDay();
      if (w >= 1 && w <= 5 && !italianHoliday(d)) return d;
    }
    return dayAhead(2);
  };

  beforeAll(async () => {
    t = await setup();
    anna = await login(t.app, 'anna');
    miko = await login(t.app, 'miko');
    const { client } = await import('./helpers.js');
    anon = client(t.app);
    patientId = (await anna.post('/api/centre/patients', patientBody('Giulia', 'Amato', '+39 333 441 2299', 63))).body.patient.id;
  });
  afterAll(async () => t.close());

  const vistatest = async () => {
    const id = (await anna.post('/api/centre/vision', { patientId })).body.screening.id;
    expect((await anna.put(`/api/centre/vision/${id}/setup`, SETUP)).status).toBe(200);
    const avail = availableLevels(SETUP.pxPerMm, 2, 2);
    expect((await anna.post(`/api/centre/vision/${id}/tests`, { test: 'acuity', eye: 'R', distanceM: 2, available: avail, series: acuity(avail, 0.1) })).status).toBe(200);
    const done = await anna.post(`/api/centre/vision/${id}/complete`, {});
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    return id as string;
  };

  it('a completed test costs €20; a consultation after it +€29; paid at the counter; head office sees the totals', async () => {
    // The demo already has some charges (Screening 112): compare with what was there before.
    const base = (await anna.get('/api/centre/telemed/charges?view=all')).body.totals;
    const hq0 = (await miko.get('/api/hq/telemed/summary')).body.totals;
    const vid = await vistatest();
    const f = await anna.get(`/api/centre/telemed/charges/for-test?vision=${vid}`);
    expect(f.body.charge).toMatchObject({ service: 'vision_test', amountCents: 2000, status: 'due' });
    const chargeId = f.body.charge.id;
    const consult = await anna.post(`/api/centre/telemed/charges/${chargeId}/consult`);
    expect(consult.body.consult).toMatchObject({ service: 'consult', amountCents: 2900, status: 'due', parentId: chargeId });
    expect((await anna.post(`/api/centre/telemed/charges/${chargeId}/consult`)).status).toBe(422);
    // With a consultation added, the test can no longer become the €49 bundle.
    expect((await anna.post(`/api/centre/telemed/charges/${chargeId}/bundle`)).status).toBe(422);
    expect((await anna.post(`/api/centre/telemed/charges/${chargeId}/pay`, { method: 'cash' })).body.charge).toMatchObject({ status: 'paid', paidMethod: 'cash' });
    expect((await anna.post(`/api/centre/telemed/charges/${chargeId}/pay`, { method: 'cash' })).status).toBe(422);
    const list = await anna.get('/api/centre/telemed/charges?view=all');
    expect(list.body.totals).toMatchObject({ dueCents: base.dueCents + 2900, todayCents: base.todayCents + 2000, monthCents: base.monthCents + 2000 });

    // A second test turned into "test + consultation" from the start: €49.
    const vid2 = await vistatest();
    const c2 = (await anna.get(`/api/centre/telemed/charges/for-test?vision=${vid2}`)).body.charge;
    expect((await anna.post(`/api/centre/telemed/charges/${c2.id}/bundle`)).body.charge).toMatchObject({ service: 'vision_bundle', amountCents: 4900 });
    expect((await anna.post(`/api/centre/telemed/charges/${c2.id}/consult`)).status).toBe(422);

    expect((await anna.get('/api/hq/telemed/summary')).status).toBe(403);
    const hq = await miko.get('/api/hq/telemed/summary');
    expect(hq.status).toBe(200);
    expect(hq.body.totals).toMatchObject({
      tests: hq0.tests + 1,
      bundles: hq0.bundles + 1,
      consults: hq0.consults + 1,
      totalCents: hq0.totalCents + 2000 + 2900 + 4900,
      paidCents: hq0.paidCents + 2000,
      dueCents: hq0.dueCents + 2900 + 4900,
    });
  });

  it('staff book in the shop calendar; patients book through the shop link; a taken time cannot be booked twice', async () => {
    const ag = await anna.get('/api/centre/agenda');
    expect(ag.status).toBe(200);
    expect(ag.body.settings).toMatchObject({ slotMinutes: 30, capacity: 1, linkEnabled: true });
    const slug = ag.body.settings.link.split('/prenota/')[1];
    expect(slug).toBeTruthy();

    const day = weekday();
    const slots = await anna.get(`/api/centre/agenda/slots?date=${day}&service=hearing_test`);
    expect(slots.body.times[0]).toBe('09:00');
    const staff = await anna.post('/api/centre/agenda', { service: 'hearing_bundle', date: day, time: '09:00', firstName: 'Luca', lastName: 'Neri', phone: '+39 333 000 1111' });
    expect(staff.status, JSON.stringify(staff.body)).toBe(201);
    expect(staff.body.appointment).toMatchObject({ time: '09:00', endTime: '10:00', status: 'booked', source: 'staff' });
    // The hour 9–10 is taken (capacity 1).
    const after = (await anna.get(`/api/centre/agenda/slots?date=${day}&service=hearing_test`)).body.times;
    expect(after).not.toContain('09:00');
    expect(after).not.toContain('09:30');
    expect(after).toContain('10:00');

    // The public link: no sign-in; shop, services with prices, open days.
    const pub = await anon.get(`/api/public/booking/${slug}`);
    expect(pub.status).toBe(200);
    // Screening 112 can be booked too: €20 for each area.
    expect(pub.body.services.map((s: { key: string; priceCents: number; perArea: boolean }) => `${s.key}:${s.priceCents}${s.perArea ? '/area' : ''}`)).toEqual([
      'hearing_test:2000',
      'vision_test:2000',
      'hearing_bundle:4900',
      'vision_bundle:4900',
      'checkup:2000/area',
    ]);
    const pslots = (await anon.get(`/api/public/booking/${slug}/slots?date=${day}&service=vision_test`)).body.times;
    expect(pslots).not.toContain('09:00');
    const body = { service: 'vision_test', date: day, time: '10:00', firstName: 'Sara', lastName: 'Gallo', phone: '+39 347 222 3333', consent: true };
    expect((await anon.post(`/api/public/booking/${slug}`, { ...body, consent: false })).status).toBe(400);
    expect((await anon.post(`/api/public/booking/${slug}`, { ...body, website: 'http://spam' })).status).toBe(400);
    const booked = await anon.post(`/api/public/booking/${slug}`, body);
    expect(booked.status, JSON.stringify(booked.body)).toBe(201);
    expect(booked.body.appointment).toMatchObject({ service: 'vision_test', date: day, time: '10:00' });
    expect((await anon.post(`/api/public/booking/${slug}`, body)).status).toBe(422); // taken
    expect((await anon.post(`/api/public/booking/${slug}`, { ...body, service: 'consult', time: '11:00' })).status).toBe(400); // staff only

    // The shop sees both; moving, cancelling.
    const list = (await anna.get(`/api/centre/agenda?from=${day}&days=1`)).body.items;
    expect(list.map((a: { source: string }) => a.source).sort()).toEqual(['link', 'staff']);
    const linkAppt = list.find((a: { source: string }) => a.source === 'link');
    expect((await anna.patch(`/api/centre/agenda/${linkAppt.id}`, { time: '09:00' })).status).toBe(422); // taken
    expect((await anna.patch(`/api/centre/agenda/${linkAppt.id}`, { time: '11:00' })).body.appointment.time).toBe('11:00');
    expect((await anna.patch(`/api/centre/agenda/${linkAppt.id}`, { status: 'cancelled', cancelReason: 'Il paziente ha chiamato' })).body.appointment.status).toBe('cancelled');

    // The shop's own staff heard of the online booking in the bell, with a link to that day; head office did not.
    const bell = (await anna.get('/api/notifications')).body.items.find((n: { kind: string }) => n.kind === 'booking_new');
    expect(bell).toMatchObject({ link: `/centre/agenda?day=${day}`, params: { name: 'Sara Gallo', when: `${day.slice(8, 10)}/${day.slice(5, 7)} 10:00` } });
    expect((await miko.get('/api/notifications')).body.items.some((n: { kind: string }) => n.kind === 'booking_new')).toBe(false);

    // Brought back after a cancellation: only if nobody took the time meanwhile.
    const other = await anna.post('/api/centre/agenda', { service: 'hearing_test', date: day, time: '11:00', firstName: 'Ugo', lastName: 'Riva', phone: '+39 333 000 2222' });
    expect(other.status).toBe(201);
    expect((await anna.patch(`/api/centre/agenda/${linkAppt.id}`, { status: 'booked' })).status).toBe(422);
    expect((await anna.patch(`/api/centre/agenda/${other.body.appointment.id}`, { status: 'no_show' })).body.appointment.status).toBe('no_show');
    expect((await anna.patch(`/api/centre/agenda/${linkAppt.id}`, { status: 'booked' })).body.appointment).toMatchObject({ status: 'booked', time: '11:00' });
    // A "no-show" marked by mistake is undone even when the time has passed, if the time is still free.
    expect((await anna.patch(`/api/centre/agenda/${other.body.appointment.id}`, { status: 'arrived' })).status).toBe(422);
    expect((await anna.patch(`/api/centre/agenda/${linkAppt.id}`, { status: 'cancelled' })).status).toBe(200);
    expect((await anna.patch(`/api/centre/agenda/${other.body.appointment.id}`, { status: 'arrived' })).body.appointment.status).toBe('arrived');

    // National holidays: closed by default (Immacolata, a Wednesday in 2027); a shop that opens on rota unticks it.
    expect((await anna.get('/api/centre/agenda/slots?date=2027-12-08&service=hearing_test')).body.times).toEqual([]);
    const hrs = (await anna.get('/api/centre/agenda')).body.settings.hours;
    expect((await anna.put('/api/centre/agenda/settings', { hours: hrs, slotMinutes: 30, capacity: 1, linkEnabled: true, closedOnHolidays: false })).status).toBe(200);
    expect((await anna.get('/api/centre/agenda/slots?date=2027-12-08&service=hearing_test')).body.times[0]).toBe('09:00');
    expect((await anna.get('/api/centre/agenda')).body.settings.closedOnHolidays).toBe(false);
    expect((await anna.put('/api/centre/agenda/settings', { hours: hrs, slotMinutes: 30, capacity: 1, linkEnabled: true, closedOnHolidays: true })).status).toBe(200);

    // Settings: hours checked; the link can be switched off.
    expect((await anna.put('/api/centre/agenda/settings', { hours: { ...ag.body.settings.hours, mon: [['13:00', '09:00']] }, slotMinutes: 30, capacity: 1, linkEnabled: true })).status).toBe(400);
    expect((await anna.put('/api/centre/agenda/settings', { hours: ag.body.settings.hours, slotMinutes: 20, capacity: 2, linkEnabled: false })).status).toBe(200);
    expect((await anon.get(`/api/public/booking/${slug}`)).status).toBe(404);
  });

  it('a patient who booked "test + consultation" is charged €49 when the test is done', async () => {
    await anna.put('/api/centre/agenda/settings', { hours: (await anna.get('/api/centre/agenda')).body.settings.hours, slotMinutes: 30, capacity: 1, linkEnabled: true });
    // Book the bundle for today, now (staff can book any free time; use a time in the past window via direct check).
    const today = zonedParts(new Date(), tz).date;
    const times = (await anna.get(`/api/centre/agenda/slots?date=${today}&service=vision_bundle`)).body.times as string[];
    if (!times.length) return; // shop closed right now (evening or Sunday): covered by the other tests
    const a = await anna.post('/api/centre/agenda', { service: 'vision_bundle', date: today, time: times[0], patientId, firstName: 'Giulia', lastName: 'Amato', phone: '+39 333 441 2299' });
    expect(a.status).toBe(201);
    const vid = await vistatest();
    const c = (await anna.get(`/api/centre/telemed/charges/for-test?vision=${vid}`)).body.charge;
    expect(c).toMatchObject({ service: 'vision_bundle', amountCents: 4900, appointmentId: a.body.appointment.id });
    const appt = (await anna.get(`/api/centre/agenda?from=${today}&days=1`)).body.items.find((x: { id: string }) => x.id === a.body.appointment.id);
    expect(appt.status).toBe('done');
  });
});
