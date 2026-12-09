import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { client, login, setup, type Client, type TestCtx } from './helpers.js';

let t: TestCtx;
let marco: Client;

// Smallest valid files of each kind the server accepts, plus one it must refuse.
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fe0dc8a8e70000000049454e44ae426082', 'hex');
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

beforeAll(async () => {
  t = await setup();
  marco = await login(t.app, 'marco');
});
afterAll(async () => t.close());

describe('profile photos', () => {
  it('ships Miko with his photo and lists him first among the demo accounts', async () => {
    const anon = client(t.app);
    const res = await anon.get('/api/auth/session');
    const first = res.body.demoAccounts[0];
    expect(first.name).toBe('Miko');
    expect(first.roles).toEqual(['hq_admin', 'hq_approver', 'hq_clinical', 'hq_contracts', 'hq_finance']);
    expect(first.avatarUrl).toMatch(/^\/api\/users\/[0-9a-f-]{36}\/avatar\?v=\d+$/);
    // One card per person, even with two roles.
    expect(res.body.demoAccounts.filter((a: { name: string }) => a.name === 'Miko')).toHaveLength(1);
    const photo = await anon.get(first.avatarUrl);
    expect(photo.status).toBe(200);
    expect(photo.headers['content-type']).toBe('image/jpeg');
    expect(photo.headers['cache-control']).toContain('immutable');
  });

  it('lets people set and remove their own photo, and checks what is uploaded', async () => {
    const ok = await marco.upload('/api/me/avatar', { name: 'me.jpg', content: JPEG }, {}, 'PUT');
    expect(ok.status).toBe(200);
    const session = await marco.get('/api/auth/session');
    expect(session.body.user.avatarUrl).toBe(ok.body.avatarUrl);
    const meta = await marco.get('/api/meta');
    expect(meta.body.people.find((p: { name: string }) => p.name === 'Marco Romano').avatarUrl).toBe(ok.body.avatarUrl);

    const png = await marco.upload('/api/me/avatar', { name: 'me.png', content: PNG }, {}, 'PUT');
    expect(png.status).toBe(200);
    expect(png.body.avatarUrl).not.toBe(ok.body.avatarUrl);
    const served = await marco.get(png.body.avatarUrl);
    expect(served.headers['content-type']).toBe('image/png');

    // An SVG (which can carry script) is refused even when named .jpg.
    const svg = await marco.upload('/api/me/avatar', { name: 'evil.jpg', content: SVG }, {}, 'PUT');
    expect(svg.status).toBe(400);
    const big = await marco.upload('/api/me/avatar', { name: 'big.jpg', content: Buffer.concat([JPEG, Buffer.alloc(600 * 1024)]) }, {}, 'PUT');
    expect(big.status).toBe(400);

    const removed = await marco.del('/api/me/avatar');
    expect(removed.status).toBe(200);
    expect((await marco.get('/api/auth/session')).body.user.avatarUrl).toBeNull();
  });

  it('keeps photos private outside demo mode and lets only administrators take one down', async () => {
    const people = (await marco.get('/api/meta')).body.people as { id: string; name: string }[];
    const miko = people.find((p) => p.name === 'Miko')!;

    // The same database served with demo mode off: photos need a signed-in person.
    const strict = await buildApp(t.handle.db, { ...t.config, DEMO_MODE: false });
    await strict.ready();
    try {
      // Miko's photo is public because he has a client-form link; a colleague without one stays private.
      const giulia = people.find((p) => p.name === 'Giulia Ferrara')!;
      expect((await client(strict).get(`/api/users/${giulia.id}/avatar`)).status).toBe(401);
    } finally {
      await strict.close();
    }

    expect((await marco.del(`/api/admin/users/${miko.id}/avatar`)).status).toBe(403);
    const admin = await login(t.app, 'admin');
    expect((await admin.del(`/api/admin/users/${miko.id}/avatar`)).status).toBe(200);
    expect((await marco.get(`/api/users/${miko.id}/avatar`)).status).toBe(404);
  });
});
