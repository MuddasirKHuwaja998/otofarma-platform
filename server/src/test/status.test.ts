import { unzipSync, strFromU8 } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildXlsx, columnName, excelSerial } from '../lib/xlsx.js';
import { client, login, setup, type Client, type TestCtx } from './helpers.js';

let t: TestCtx;
let marco: Client; // deal manager, whole network
let sara: Client; // deal manager, Campania only
let giulia: Client; // HQ approver: may complete and reopen
let anon: Client;

beforeAll(async () => {
  t = await setup();
  marco = await login(t.app, 'marco');
  sara = await login(t.app, 'sara');
  giulia = await login(t.app, 'giulia');
  anon = client(t.app);
});
afterAll(async () => t.close());

const tomorrow = () => new Date(Date.now() + 86400_000).toISOString();
const today = () => new Date().toISOString().slice(0, 10);

async function newDeal(name: string, extra: Record<string, unknown> = {}) {
  const r = await marco.post('/api/deals', {
    name,
    businessType: 'pharmacy',
    town: 'Caserta',
    province: 'CE',
    leadSource: 'Registrazione',
    nextActionText: 'Chiamare il titolare',
    nextActionDue: tomorrow(),
    ownerContact: { name: 'Titolare', phone: '+39 0823 555 0100' },
    ...extra,
  });
  expect(r.status).toBe(201);
  return r.body.deal as { id: string; lockVersion: number; status: string };
}
async function view(c: Client, id: string) {
  return (await c.get(`/api/deals/${id}`)).body;
}
const move = (c: Client, id: string, lockVersion: number, status: string, extra: Record<string, unknown> = {}) => c.post(`/api/deals/${id}/status`, { lockVersion, status, ...extra });

describe('Miko’s negotiation statuses', () => {
  it('starts every new deal as a new registration and gives older deals the status of their stage', async () => {
    const d = await newDeal('Farmacia Reggia');
    expect(d.status).toBe('new');
    const list = (await marco.get('/api/deals')).body as { name: string; stage: string; status: string }[];
    expect(list.find((x) => x.name === 'Udito Partenope S.r.l.')).toMatchObject({ stage: 'offer', status: 'financial_review' });
    expect(list.find((x) => x.name === 'Ottica del Corso')).toMatchObject({ stage: 'signed', status: 'agreement_approved' });
    expect(list.find((x) => x.name === 'Centro Udito Salerno')).toMatchObject({ stage: 'on_hold', status: 'suspended' });
    expect(list.find((x) => x.name === 'Hearing Point Bari')).toMatchObject({ stage: 'closed_lost', status: 'closed' });
  });

  it('moves freely between working statuses, forward and back, with the history and the owner told', async () => {
    const d = await newDeal('Farmacia Vanvitelli');
    let r = await move(giulia, d.id, d.lockVersion, 'mandate_completed');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: 'mandate_completed', stage: 'prospect' });
    r = await move(giulia, d.id, r.body.lockVersion, 'contacted', { note: 'Il titolare vuole riparlarne' });
    expect(r.body.status).toBe('contacted');
    const v = await view(marco, d.id);
    const log = v.activities.filter((a: { data?: { msg?: string } }) => a.data?.msg?.startsWith('statusChanged'));
    expect(log[0].data).toMatchObject({ msg: 'statusChangedNote', params: { prev: 'mandate_completed', next: 'contacted', note: 'Il titolare vuole riparlarne' } });
    const notes = (await marco.get('/api/notifications')).body.items as { kind: string; params: { deal: string; dealStatus: string } }[];
    expect(notes.some((n) => n.kind === 'status_changed' && n.params.deal === 'Farmacia Vanvitelli' && n.params.dealStatus === 'contacted')).toBe(true);
    // A stale lock version is refused, so two people never overwrite each other.
    expect((await move(marco, d.id, d.lockVersion, 'negotiation')).status).toBe(409);
  });

  it('suspends with a reason, review owner and date, and resumes to the status it had', async () => {
    const d = await newDeal('Farmacia Tifatina');
    let r = await move(marco, d.id, d.lockVersion, 'negotiation');
    expect((await move(marco, d.id, r.body.lockVersion, 'suspended')).status).toBe(400);
    const meta = (await marco.get('/api/meta')).body;
    const saraId = meta.people.find((p: { name: string }) => p.name === 'Sara Greco').id;
    r = await move(marco, d.id, r.body.lockVersion, 'suspended', { reason: 'Il titolare è in ferie', reviewOwnerId: saraId, reviewOn: today() });
    expect(r.body).toMatchObject({ stage: 'on_hold', status: 'suspended', priorStatus: 'negotiation', priorStage: 'prospect' });
    expect((await move(marco, d.id, r.body.lockVersion, 'negotiation')).status).toBe(400); // a note is needed to reopen
    r = await move(marco, d.id, r.body.lockVersion, 'negotiation', { note: 'Il titolare è rientrato' });
    expect(r.body).toMatchObject({ stage: 'prospect', status: 'negotiation', priorStatus: null, holdReason: null });
  });

  it('closes with a reason; only HQ reopens a closed deal', async () => {
    const d = await newDeal('Farmacia Casertavecchia');
    let r = await move(marco, d.id, d.lockVersion, 'closed', { reason: 'Non interessato', decidedOn: today() });
    expect(r.body).toMatchObject({ stage: 'closed_lost', status: 'closed' });
    expect((await move(marco, d.id, r.body.lockVersion, 'evaluation', { note: 'Ci ha richiamato' })).status).toBe(403);
    r = await move(giulia, d.id, r.body.lockVersion, 'evaluation', { note: 'Ci ha richiamato' });
    expect(r.body).toMatchObject({ stage: 'prospect', status: 'evaluation' });
  });

  it('completes an affiliation or acquisition only by an authorised closer, and can be reopened by HQ', async () => {
    const d = await newDeal('Farmacia San Leucio');
    let r = await move(marco, d.id, d.lockVersion, 'agreement_approved');
    expect((await move(marco, d.id, r.body.lockVersion, 'affiliation_completed', { decidedOn: today() })).status).toBe(403);
    expect((await move(giulia, d.id, r.body.lockVersion, 'affiliation_completed')).status).toBe(400); // the date is needed
    r = await move(giulia, d.id, r.body.lockVersion, 'affiliation_completed', { decidedOn: today(), note: 'Firmato il contratto di affiliazione' });
    expect(r.body).toMatchObject({ stage: 'closed_won', status: 'affiliation_completed', priorStatus: 'agreement_approved' });
    const v = await view(giulia, d.id);
    expect(v.permissions).toMatchObject({ edit: false, changeStatus: false, reopen: true });
    expect((await marco.patch(`/api/deals/${d.id}`, { lockVersion: r.body.lockVersion, name: 'Altro nome' })).status).toBe(422);
    r = await move(giulia, d.id, r.body.lockVersion, 'agreement_approved', { note: 'Completata per errore' });
    expect(r.body).toMatchObject({ stage: 'prospect', status: 'agreement_approved' });
  });

  it('keeps the old pause, close and reopen buttons in step with the status', async () => {
    const d = await newDeal('Farmacia Capua');
    let r = await move(marco, d.id, d.lockVersion, 'mandate_sent');
    const meta = (await marco.get('/api/meta')).body;
    const me = meta.people.find((p: { name: string }) => p.name === 'Marco Romano').id;
    r = await marco.post(`/api/deals/${d.id}/hold`, { lockVersion: r.body.lockVersion, reason: 'In attesa dei documenti', reviewOwnerId: me, reviewOn: today() });
    expect(r.body.status).toBe('suspended');
    r = await marco.post(`/api/deals/${d.id}/reopen`, { lockVersion: r.body.lockVersion, note: 'Documenti arrivati' });
    expect(r.body.status).toBe('mandate_sent');
    r = await marco.post(`/api/deals/${d.id}/lose`, { lockVersion: r.body.lockVersion, reason: 'Ha scelto un concorrente', decidedOn: today() });
    expect(r.body).toMatchObject({ status: 'closed', priorStatus: 'mandate_sent' });
  });
});

describe('finding registrations', () => {
  it('filters by status, city, province, available space and registration date', async () => {
    await anon.post('/api/public/form', { shop: { name: 'Parafarmacia Aversa', businessType: 'parapharmacy' }, location: { town: 'Aversa', province: 'CE' }, space: { availability: 'entire', premisesAreaM2: 90 }, elapsedMs: 9000 });
    await anon.post('/api/public/form', { shop: { name: 'Ottica Marcianise', businessType: 'optical' }, location: { town: 'Marcianise', province: 'CE' }, space: { availability: 'none' }, elapsedMs: 9000 });
    const names = async (query: string) => ((await marco.get(`/api/deals?${query}`)).body as { name: string }[]).map((d) => d.name);
    expect(await names('space=any&province=CE')).toEqual(['Parafarmacia Aversa']);
    expect(await names('town=marcian')).toEqual(['Ottica Marcianise']);
    expect(await names('businessType=parapharmacy')).toContain('Parafarmacia Aversa');
    expect(await names(`status=new&createdFrom=${today()}&createdTo=${today()}&province=CE`)).toEqual(expect.arrayContaining(['Parafarmacia Aversa', 'Ottica Marcianise']));
    expect(await names('createdTo=2000-01-01')).toEqual([]);
    const list = (await marco.get('/api/deals?q=Parafarmacia%20Aversa')).body[0];
    expect(list).toMatchObject({ spaceAvailability: 'entire', spaceAreaM2: 90, province: 'CE', status: 'new' });
  });

  it('exports what the person may see as an Excel workbook, with real dates, or as CSV', async () => {
    const res = await marco.get('/api/deals/export?format=xlsx&province=CE&space=entire');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="trattative-otofarma-\d{4}-\d{2}-\d{2}\.xlsx"/);
    const files = unzipSync(new Uint8Array(res.raw));
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain('Data registrazione');
    expect(sheet).toContain('Parafarmacia Aversa');
    expect(sheet).toContain('Sì, l’intero locale');
    expect(sheet).not.toContain('Ottica Marcianise');
    expect(sheet).toMatch(/<c r="B2" s="2"><v>\d{5}\.\d+<\/v><\/c>/); // the registration date is a real date
    expect(sheet).toContain('<autoFilter ref="A1:AC2"/>');

    const csv = await marco.get('/api/deals/export?format=csv&lang=en&q=Parafarmacia%20Aversa');
    expect(csv.headers['content-type']).toContain('text/csv');
    const text = csv.raw.toString('utf8');
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const [header, row] = text.slice(1).split('\r\n');
    expect(header!.split(';').slice(0, 4)).toEqual(['Reference', 'Registration date', 'Status', 'Company']);
    expect(row).toContain('New registration received;Parafarmacia Aversa;Parapharmacy');
  });

  it('keeps a regional manager’s export to their own region', async () => {
    const res = await sara.get('/api/deals/export?format=csv');
    expect(res.status).toBe(200);
    expect(res.raw.toString('utf8')).toContain('Centro Acustico Vesuvio');
    expect(res.raw.toString('utf8')).not.toContain('Acustica Adriatica'); // Puglia
  });
});

describe('the Excel writer', () => {
  it('names columns, converts dates in the company time zone and escapes text', () => {
    expect([columnName(0), columnName(25), columnName(26), columnName(28)]).toEqual(['A', 'Z', 'AA', 'AC']);
    // 1 January 2027 at 00:30 in Rome is 31 December 2026 at 23:30 UTC.
    expect(excelSerial(new Date('2026-12-31T23:30:00Z'), 'Europe/Rome')).toBeCloseTo(46388 + 0.5 / 24, 6);
    const book = unzipSync(buildXlsx({ sheetName: 'A/B', columns: [{ header: 'Testo' }], rows: [['=1+1 <b>&</b>\u0007']], timeZone: 'Europe/Rome' }));
    const sheet = strFromU8(book['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain('<t xml:space="preserve">=1+1 &lt;b&gt;&amp;&lt;/b&gt;</t>');
    expect(strFromU8(book['xl/workbook.xml']!)).toContain('name="A B"');
  });
});
