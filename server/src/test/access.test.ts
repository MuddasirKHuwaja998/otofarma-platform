import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dealByName, login, PDF, setup, type TestCtx } from './helpers.js';

let t: TestCtx;
beforeAll(async () => {
  t = await setup();
});
afterAll(async () => t.close());

describe('scenario S3 — protect access (deal desk part)', () => {
  it('limits a regional deal manager to their region and own deals across list, search, detail and files', async () => {
    const marco = await login(t.app, 'marco');
    const sara = await login(t.app, 'sara');
    const milan = await dealByName(marco, 'Audiocentro Lombardo S.r.l.');
    const all = (await sara.get('/api/deals')).body as any[];
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((d) => d.regionName === 'Campania' || d.ownerName === 'Sara Greco')).toBe(true);
    expect(all.some((d) => d.id === milan.id)).toBe(false);
    expect((await sara.get(`/api/deals/${milan.id}`)).status).toBe(404);
    const search = (await sara.get('/api/search?q=Audiocentro')).body.results;
    expect(search.length).toBe(0);

    // A file in an out-of-scope deal cannot be downloaded through the API either.
    const up = await marco.upload(`/api/deals/${milan.id}/documents`, { name: 'note.pdf', content: PDF }, { kind: 'other' });
    expect(up.status).toBe(201);
    expect((await sara.get(`/api/documents/${up.body.id}`)).status).toBe(404);
  });

  it('keeps administrators out of deal data unless they also hold a deal role', async () => {
    const admin = await login(t.app, 'admin');
    expect((await admin.get('/api/deals')).status).toBe(403);
    expect((await admin.get('/api/search?q=Udito')).body.results.every((r: any) => r.type === 'user')).toBe(true);
  });

  it('shows reviewers only the restricted sections assigned to them', async () => {
    const marco = await login(t.app, 'marco');
    const luca = await login(t.app, 'luca'); // finance reviewer
    const elena = await login(t.app, 'elena'); // legal reviewer
    const d = await dealByName(marco, 'Udito Partenope S.r.l.');
    const fin = (await luca.get(`/api/deals/${d.id}`)).body;
    const leg = (await elena.get(`/api/deals/${d.id}`)).body;
    expect(fin.visibility.terms).toBe(true);
    expect(leg.visibility.terms).toBe(false);
    expect(leg.offers.every((o: any) => o.restricted === true && o.agreedPriceCents === undefined)).toBe(true);
    expect(fin.visibility.docClasses).toEqual(expect.arrayContaining(['finance', 'payroll']));
    expect(leg.visibility.docClasses).not.toContain('finance');

    const finItem = fin.diligence.find((i: any) => i.docClass === 'finance');
    const up = await marco.upload(`/api/deals/${d.id}/documents`, { name: 'bilancio.pdf', content: PDF }, { diligenceItemId: finItem.id, kind: 'diligence' });
    expect(up.status).toBe(201);
    expect((await luca.get(`/api/documents/${up.body.id}`)).status).toBe(200);
    expect((await elena.get(`/api/documents/${up.body.id}`)).status).toBe(404);
    const offerId = leg.offers[0].id;
    expect((await elena.get(`/api/offers/${offerId}`)).status).toBe(404);
    expect((await elena.get(`/api/offers/${offerId}/pdf`)).status).toBe(404);
  });

  it('masks identity details for people without access to identity evidence', async () => {
    const marco = await login(t.app, 'marco');
    const luca = await login(t.app, 'luca');
    const d = await dealByName(marco, 'Udito Partenope S.r.l.');
    const p = (await marco.get(`/api/deals/${d.id}`)).body.parties.find((x: any) => x.role === 'owner_contact');
    await marco.patch(`/api/deals/${d.id}/parties/${p.id}`, { taxCode: 'RSSMRA85T10A562S' });
    const seenByLuca = (await luca.get(`/api/deals/${d.id}`)).body.parties.find((x: any) => x.id === p.id);
    expect(seenByLuca.taxCode).toBe('••••••••');
    const seenByMarco = (await marco.get(`/api/deals/${d.id}`)).body.parties.find((x: any) => x.id === p.id);
    expect(seenByMarco.taxCode).toBe('RSSMRA85T10A562S');
  });
});
