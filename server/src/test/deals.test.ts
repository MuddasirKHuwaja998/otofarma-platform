import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runReminderSweep } from '../jobs/reminders.js';
import { dealByName, login, PDF, setup, type Client, type TestCtx } from './helpers.js';

let t: TestCtx;
let marco: Client;
let giulia: Client;

beforeAll(async () => {
  t = await setup();
  marco = await login(t.app, 'marco');
  giulia = await login(t.app, 'giulia');
});
afterAll(async () => t.close());

const tomorrow = () => new Date(Date.now() + 86400_000).toISOString();

async function detail(c: Client, id: string) {
  const r = await c.get(`/api/deals/${id}`);
  expect(r.status).toBe(200);
  return r.body;
}

/** Walks a fresh deal from prospect to the offer stage using only the API, as a user would. */
async function dealAtOfferStage(name: string) {
  const created = await marco.post('/api/deals', {
    name,
    businessType: 'hearing_care',
    town: 'Avellino',
    leadSource: 'Referral',
    nextActionText: 'Call the owner',
    nextActionDue: tomorrow(),
    ownerContact: { name: 'Owner Person', phone: '+39 0825 555 0100' },
    sites: [{ label: 'Avellino Centro', addressLine: `Corso Europa ${Math.floor(Math.random() * 900) + 10}`, city: 'Avellino' }],
  });
  expect(created.status).toBe(201);
  const id = created.body.deal.id as string;
  let d = await detail(marco, id);
  let r = await marco.post(`/api/deals/${id}/advance`, { lockVersion: d.deal.lockVersion });
  expect(r.status).toBe(200);
  d = await detail(marco, id);
  expect(d.gates.unmet.map((u: any) => u.code)).toEqual(expect.arrayContaining(['decision_maker', 'deal_model', 'rationale', 'site_visit', 'next_meeting', 'checklist']));
  await marco.post(`/api/deals/${id}/parties`, { role: 'decision_maker', kind: 'person', name: 'Owner Person' });
  await marco.post(`/api/deals/${id}/parties`, { role: 'selling_entity', kind: 'company', name: `${name} S.r.l.`, vatNumber: '12345678903' });
  d = await detail(marco, id);
  r = await marco.patch(`/api/deals/${id}`, {
    lockVersion: d.deal.lockVersion,
    dealModel: 'share_purchase',
    rationale: 'Good location',
    siteVisitOn: new Date().toISOString().slice(0, 10),
    nextMeetingAt: tomorrow(),
  });
  expect(r.status).toBe(200);
  const meta = await marco.get('/api/meta');
  const tpl = meta.body.checklistTemplates.find((x: any) => x.dealModel === 'share_purchase');
  r = await marco.post(`/api/deals/${id}/checklist`, { lockVersion: r.body.lockVersion, templateId: tpl.id });
  expect(r.status).toBe(200);
  r = await marco.post(`/api/deals/${id}/advance`, { lockVersion: r.body.lockVersion });
  expect(r.status).toBe(200);
  expect(r.body.stage).toBe('due_diligence');
  // Accept every offer-blocking item as the HQ approver (finance/legal reviewers could do the same for their items).
  d = await detail(giulia, id);
  for (const item of d.diligence.filter((i: any) => i.requiredFor === 'offer')) {
    const res = await giulia.patch(`/api/deals/${id}/diligence/${item.id}`, { lockVersion: item.lockVersion, status: 'accepted' });
    expect(res.status).toBe(200);
  }
  d = await detail(marco, id);
  r = await marco.post(`/api/deals/${id}/advance`, { lockVersion: d.deal.lockVersion });
  expect(r.status).toBe(200);
  expect(r.body.stage).toBe('offer');
  // Reaching the offer moves Miko's status forward to "financial agreement under evaluation".
  expect(r.body.status).toBe('financial_review');
  return { id, siteIds: (await detail(marco, id)).sites.map((s: any) => s.id) as string[] };
}

const offerBody = (siteIds: string[], fixed: number) => ({
  kind: 'offer',
  title: 'Offer for 100% of the shares',
  validUntil: new Date(Date.now() + 20 * 86400_000).toISOString().slice(0, 10),
  acquisitionType: 'share',
  percentAcquired: 100,
  fixedConsiderationCents: fixed,
  debtAssumedCents: 1_000_000,
  debtTreatment: 'included',
  siteIds,
  obligations: [{ type: 'rent', payer: 'Otofarma', payee: 'Landlord S.r.l.', basis: 'fixed', amountCents: 150_000, frequency: 'monthly' }],
  payments: [{ kind: 'deposit', amountCents: 500_000, dueOn: '2027-01-15' }],
});

describe('scenario S1 — approve an offer', () => {
  it('blocks self-approval, versions any change, and only issues the latest approved version', async () => {
    const { id, siteIds } = await dealAtOfferStage('Centro Udito Irpinia');
    const v1 = await marco.post(`/api/deals/${id}/offers`, offerBody(siteIds, 5_000_000));
    expect(v1.status).toBe(201);
    expect(v1.body.agreedPriceCents).toBe(5_000_000); // €50,000 including €10,000 of assumed debt (S7)

    const submitted = await marco.post(`/api/offers/${v1.body.id}/submit`, { lockVersion: v1.body.lockVersion });
    expect(submitted.status).toBe(200);
    expect(submitted.body.designatedApproverId).toBeTruthy();

    // The negotiator cannot approve their own submission.
    const self = await marco.post(`/api/offers/${v1.body.id}/decide`, { lockVersion: submitted.body.lockVersion, decision: 'approve' });
    expect(self.status).toBe(403);

    const inbox = await giulia.get('/api/approvals');
    expect(inbox.body.some((a: any) => a.subjectId === v1.body.id)).toBe(true);
    const approved = await giulia.post(`/api/offers/${v1.body.id}/decide`, { lockVersion: submitted.body.lockVersion, decision: 'approve', comment: 'Within mandate' });
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe('approved');

    // Approved terms are frozen: editing means a new revision.
    const edit = await marco.put(`/api/offers/${v1.body.id}`, { ...offerBody(siteIds, 5_500_000), lockVersion: approved.body.lockVersion });
    expect(edit.status).toBe(422);
    const v2 = await marco.post(`/api/offers/${v1.body.id}/revise`, { changeSummary: 'Price increased after negotiation' });
    expect(v2.status).toBe(201);
    expect(v2.body.versionNo).toBe(2);
    const v2Edited = await marco.put(`/api/offers/${v2.body.id}`, { ...offerBody(siteIds, 5_500_000), lockVersion: v2.body.lockVersion });
    expect(v2Edited.status).toBe(200);

    // Version 1 can no longer be issued, and version 2 cannot be issued until approved.
    const v1Now = await giulia.get(`/api/offers/${v1.body.id}`);
    expect(v1Now.status).toBe(200); // still available to authorised HQ users
    expect(v1Now.body.version.status).toBe('superseded');
    expect((await marco.post(`/api/offers/${v1.body.id}/issue`, { lockVersion: v1Now.body.version.lockVersion, recipients: ['Seller'] })).status).toBe(422);
    expect((await marco.post(`/api/offers/${v2.body.id}/issue`, { lockVersion: v2Edited.body.lockVersion, recipients: ['Seller'] })).status).toBe(422);

    const v2Sub = await marco.post(`/api/offers/${v2.body.id}/submit`, { lockVersion: v2Edited.body.lockVersion });
    const view = await giulia.get(`/api/offers/${v2.body.id}`);
    expect(view.body.diff.some((x: any) => x.field === 'agreedPrice' && x.material)).toBe(true);
    expect(view.body.permissions.decide).toBe(true);
    const v2Ok = await giulia.post(`/api/offers/${v2.body.id}/decide`, { lockVersion: v2Sub.body.lockVersion, decision: 'approve' });
    expect(v2Ok.status).toBe(200);
    const issued = await marco.post(`/api/offers/${v2.body.id}/issue`, { lockVersion: v2Ok.body.lockVersion, recipients: ['Owner Person', 'Seller lawyer'] });
    expect(issued.status).toBe(200);
    expect(issued.body.status).toBe('issued');
    const pdf = await marco.get(`/api/offers/${v2.body.id}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.raw.subarray(0, 4).toString()).toBe('%PDF');

    // With the offer issued the deal can move to the final agreement stage.
    const d = await detail(marco, id);
    expect(d.gates.unmet).toEqual([]);
    expect((await marco.post(`/api/deals/${id}/advance`, { lockVersion: d.deal.lockVersion })).body.stage).toBe('final_agreement');
  });

  it('refuses a submission when the designated approver is the submitter', async () => {
    const admin = await login(t.app, 'admin');
    const users = (await admin.get('/api/admin/users')).body;
    const g = users.find((u: any) => u.name === 'Giulia Ferrara');
    expect((await admin.post(`/api/admin/users/${g.id}/assignments`, { role: 'deal_manager', scopeKind: 'all' })).status).toBe(200);
    const giulia2 = await login(t.app, 'giulia');
    const { id, siteIds } = await dealAtOfferStage('Centro Udito Sannio');
    const v = await giulia2.post(`/api/deals/${id}/offers`, offerBody(siteIds, 4_000_000));
    expect(v.status).toBe(201);
    const sub = await giulia2.post(`/api/offers/${v.body.id}/submit`, { lockVersion: v.body.lockVersion });
    expect(sub.status).toBe(422);
    expect(sub.body.error.message).toMatch(/cannot approve your own/);
  });
});

describe('stage gates, hold, loss and reopening', () => {
  it('blocks skipping stages and lists what is missing', async () => {
    const d = await dealByName(marco, 'Farmacia San Marco — servizio udito');
    const skip = await marco.post(`/api/deals/${d.id}/advance`, { lockVersion: d.lockVersion, target: 'offer' });
    expect(skip.status).toBe(422);
    const normal = await marco.post(`/api/deals/${d.id}/advance`, { lockVersion: d.lockVersion });
    expect(normal.status).toBe(422);
    expect(normal.body.error.details.unmet.map((u: any) => u.code)).toContain('checklist');
  });

  it('blocks a prospect with a pending duplicate until HQ reviews it', async () => {
    const dup = await dealByName(marco, 'Udito Partenope');
    const sara = await login(t.app, 'sara');
    const view = await detail(sara, dup.id);
    expect(view.gates.unmet.map((u: any) => u.code)).toContain('duplicate_review');
    expect(view.duplicateOf.name).toBe('Udito Partenope S.r.l.');
    const review = await giulia.post(`/api/deals/${dup.id}/duplicate-review`, { lockVersion: view.deal.lockVersion, decision: 'confirmed', note: 'Same company already in pipeline' });
    expect(review.status).toBe(200);
    expect(review.body.stage).toBe('closed_lost');
  });

  it('flags a new deal with the same VAT number as a possible duplicate', async () => {
    const res = await marco.post('/api/deals', {
      name: 'Audio Partenope Nuova',
      businessType: 'hearing_care',
      town: 'Pozzuoli',
      vatNumber: 'IT 01234567897',
      leadSource: 'Inbound',
      nextActionText: 'Check',
      nextActionDue: tomorrow(),
      ownerContact: { name: 'X Y', email: 'x@example.test' },
    });
    expect(res.status).toBe(201);
    expect(res.body.duplicates.length).toBeGreaterThan(0);
    expect(res.body.deal.duplicateReview).toBe('pending');
  });

  it('takes the region from the province when none is chosen, within the creator scope', async () => {
    const res = await marco.post('/api/deals', {
      name: 'Udito Irpinia',
      businessType: 'hearing_care',
      town: 'Avellino',
      province: 'av',
      nextActionText: 'Call',
      nextActionDue: tomorrow(),
      ownerContact: { name: 'X Y', phone: '+39 0825 000000' },
    });
    expect(res.status).toBe(201);
    const meta = (await marco.get('/api/meta')).body;
    const campania = meta.regions.find((r: { name: string }) => r.name === 'Campania');
    expect(res.body.deal.regionId).toBe(campania.id);
    expect(res.body.deal.province).toBe('AV');

    // Sara covers Campania only: a Milan province is not inferred into a region she cannot see.
    const sara = await login(t.app, 'sara');
    const milan = await sara.post('/api/deals', {
      name: 'Udito Navigli',
      businessType: 'hearing_care',
      town: 'Milano',
      province: 'MI',
      nextActionText: 'Call',
      nextActionDue: tomorrow(),
      ownerContact: { name: 'X Y', phone: '+39 02 000000' },
    });
    expect(milan.status).toBe(201);
    expect(milan.body.deal.regionId).toBeNull();
  });

  it('records only the fields that changed, with a message code the web app can translate', async () => {
    const d = await dealByName(marco, 'Farmacia San Marco — servizio udito');
    const before = await detail(marco, d.id);
    const res = await marco.patch(`/api/deals/${d.id}`, {
      lockVersion: before.deal.lockVersion,
      name: before.deal.name,
      town: before.deal.town,
      referrer: 'Pharmacy association, Rome',
    });
    expect(res.status).toBe(200);
    const after = await detail(marco, d.id);
    const entry = after.activities.find((a: { data?: { msg?: string } }) => a.data?.msg === 'updated');
    expect(entry.data.params.fields).toBe('referrer');
  });

  it('rejects an invalid Partita IVA', async () => {
    const res = await marco.post('/api/deals', {
      name: 'Bad VAT',
      businessType: 'optical',
      town: 'Lecce',
      vatNumber: '01234567890',
      nextActionText: 'Check',
      nextActionDue: tomorrow(),
      ownerContact: { name: 'X Y' },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.vatNumber).toBeTruthy();
  });

  it('holds with a reason and reopens to the recorded prior stage; loss is reopened by HQ only', async () => {
    const d = await dealByName(marco, 'Acustica Adriatica');
    const people = (await marco.get('/api/meta')).body.people;
    const held = await marco.post(`/api/deals/${d.id}/hold`, { lockVersion: d.lockVersion, reason: 'Seller travelling', reviewOwnerId: people[0].id, reviewOn: '2027-02-01' });
    expect(held.status).toBe(200);
    expect(held.body.stage).toBe('on_hold');
    const lost = await marco.post(`/api/deals/${d.id}/lose`, { lockVersion: held.body.lockVersion, reason: 'Price gap too large', decidedOn: '2026-12-01' });
    expect(lost.body.stage).toBe('closed_lost');
    expect(lost.body.priorStage).toBe('due_diligence');
    expect((await marco.post(`/api/deals/${d.id}/reopen`, { lockVersion: lost.body.lockVersion, note: 'Try again' })).status).toBe(403);
    const reopened = await giulia.post(`/api/deals/${d.id}/reopen`, { lockVersion: lost.body.lockVersion, note: 'Seller came back' });
    expect(reopened.status).toBe(200);
    expect(reopened.body.stage).toBe('due_diligence');
    const view = await detail(marco, d.id);
    expect(view.activities.some((a: any) => a.body.startsWith('Reopened'))).toBe(true);
  });

  it('runs an advance only once per idempotency key', async () => {
    const created = await marco.post('/api/deals', {
      name: 'Idempotent Optics',
      businessType: 'optical',
      town: 'Matera',
      leadSource: 'Inbound',
      nextActionText: 'Call',
      nextActionDue: tomorrow(),
      ownerContact: { name: 'A B', phone: '+39 0835 555 0101' },
      sites: [{ label: 'Matera', addressLine: 'Via Ridola 9', city: 'Matera' }],
    });
    const id = created.body.deal.id;
    const headers = { 'idempotency-key': 'advance-once-123' };
    const first = await marco.post(`/api/deals/${id}/advance`, { lockVersion: created.body.deal.lockVersion }, headers);
    const second = await marco.post(`/api/deals/${id}/advance`, { lockVersion: created.body.deal.lockVersion }, headers);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.lockVersion).toBe(first.body.lockVersion);
    const view = await detail(marco, id);
    expect(view.deal.stage).toBe('qualified');
    expect(view.activities.filter((a: any) => a.kind === 'stage_change').length).toBe(1);
  });
});

describe('diligence, documents and waivers', () => {
  it('versions uploads, rejects disallowed or infected files, and audits downloads', async () => {
    const d = await dealByName(marco, 'Udito Partenope S.r.l.');
    const view = await detail(marco, d.id);
    const item = view.diligence.find((i: any) => i.requiredFor === 'closing' && i.docClass === 'general');
    const up1 = await marco.upload(`/api/deals/${d.id}/documents`, { name: 'floor-plan.pdf', content: PDF }, { diligenceItemId: item.id, kind: 'diligence' });
    expect(up1.status).toBe(201);
    const up2 = await marco.upload(`/api/deals/${d.id}/documents`, { name: 'floor-plan-v2.pdf', content: PDF }, { diligenceItemId: item.id, kind: 'diligence' });
    expect(up2.body.version).toBe(2);
    expect(up2.body.supersedesId).toBe(up1.body.id);
    const exe = await marco.upload(`/api/deals/${d.id}/documents`, { name: 'tool.exe', content: Buffer.from('MZ...') });
    expect(exe.status).toBe(400);
    const fake = await marco.upload(`/api/deals/${d.id}/documents`, { name: 'fake.pdf', content: Buffer.from('not really a pdf') });
    expect(fake.status).toBe(400);
    const eicar = Buffer.concat([PDF, Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*')]);
    const infected = await marco.upload(`/api/deals/${d.id}/documents`, { name: 'virus.pdf', content: eicar });
    expect(infected.status).toBe(422);
    const dl = await marco.get(`/api/documents/${up2.body.id}`);
    expect(dl.status).toBe(200);
    expect(String(dl.headers['content-disposition'])).toContain('attachment');
  });

  it('allows a waiver only when the deal policy permits it, with a reason', async () => {
    const d = await dealByName(marco, 'Udito Partenope S.r.l.');
    const view = await detail(giulia, d.id);
    const waivable = view.diligence.find((i: any) => i.waivable && i.status === 'requested');
    const strict = view.diligence.find((i: any) => !i.waivable && i.status === 'requested');
    expect((await marco.post(`/api/deals/${d.id}/diligence/${waivable.id}/waive`, { lockVersion: waivable.lockVersion, reason: 'Not needed here' })).status).toBe(403);
    const ok = await giulia.post(`/api/deals/${d.id}/diligence/${waivable.id}/waive`, { lockVersion: waivable.lockVersion, reason: 'Covered by the seller warranty' });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('waived');
    const no = await giulia.post(`/api/deals/${d.id}/diligence/${strict.id}/waive`, { lockVersion: strict.lockVersion, reason: 'Trying anyway' });
    expect(no.status).toBe(422);
  });
});

describe('recording the signing', () => {
  it('requires the executed agreement and every authorised signatory', async () => {
    const d = await dealByName(marco, 'Audiocentro Lombardo S.r.l.');
    let view = await detail(marco, d.id);
    const v = view.offers.find((o: any) => o.kind === 'final_agreement');
    const signatory = view.parties.find((p: any) => p.role === 'authorised_signatory');
    const body = (lockVersion: number, signatories: any[]) => ({ lockVersion, offerVersionId: v.id, signedOn: '2026-12-01', signatories, conditions: [{ description: 'Antitrust filing not required — confirm', ownerId: view.deal.ownerId, mandatory: true }] });

    const noDoc = await marco.post(`/api/deals/${d.id}/sign`, body(view.deal.lockVersion, [{ partyId: signatory.id, name: signatory.name, capacity: 'Managing director', side: 'seller', signedOn: '2026-12-01' }]));
    expect(noDoc.status).toBe(422);
    expect(noDoc.body.error.details.unmet.map((u: any) => u.code)).toEqual(expect.arrayContaining(['signed_document', 'otofarma_signatory']));

    const up = await marco.upload(`/api/deals/${d.id}/documents`, { name: 'spa-signed.pdf', content: PDF }, { kind: 'signed_agreement', offerVersionId: v.id });
    expect(up.status).toBe(201);
    view = await detail(marco, d.id);
    const ok = await marco.post(
      `/api/deals/${d.id}/sign`,
      body(view.deal.lockVersion, [
        { partyId: signatory.id, name: signatory.name, capacity: 'Managing director', side: 'seller', signedOn: '2026-12-01' },
        { name: 'Alessandro Conti', capacity: 'Chief Executive', side: 'otofarma', signedOn: '2026-12-01' },
      ]),
    );
    expect(ok.status).toBe(200);
    expect(ok.body.stage).toBe('signed');
    expect(ok.body.status).toBe('agreement_approved');
    view = await detail(marco, d.id);
    expect(view.conditions.length).toBe(1);
    expect(view.gates.unmet.map((u: any) => u.code)).toContain('conditions');
  });
});

describe('reminders', () => {
  it('sends each reminder once, however often the sweep runs', async () => {
    const first = await runReminderSweep(t.handle.db, 'Europe/Rome');
    expect(first).toBeGreaterThan(0);
    const before = (await marco.get('/api/notifications')).body.items.length;
    await runReminderSweep(t.handle.db, 'Europe/Rome');
    const after = (await marco.get('/api/notifications')).body.items.length;
    expect(after).toBe(before);
  });
});
