import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SEEDED_BUGS } from './bugs.js';
import { startShop } from './site.js';
import type { FixtureServer } from './server.js';

let shop: FixtureServer;
beforeAll(async () => {
  shop = await startShop();
});
afterAll(async () => {
  await shop.close();
});

const status = async (path: string) => (await fetch(`${shop.url}${path}`)).status;

describe('fixture shop', () => {
  it('serves the clean pages and the seeded failures', async () => {
    expect(await status('/')).toBe(200);
    expect(await status('/help')).toBe(200);
    expect(await status('/deals')).toBe(500);
    expect(await status('/old-offers')).toBe(404);
    expect(await status('/img/team.png')).toBe(404);
    expect(await status('/api/posts')).toBe(503);
    expect(await status('/search?q=lamp&sort=name')).toBe(200);
    expect(await status('/search?q=lamp&sort=price')).toBe(500);
    expect(shop.hits.get('/search')).toBe(2);
  });

  it('describes each seeded bug once, with patterns', () => {
    expect(new Set(SEEDED_BUGS.map((b) => b.id)).size).toBe(SEEDED_BUGS.length);
    expect(SEEDED_BUGS.every((b) => b.patterns.length > 0)).toBe(true);
    expect(SEEDED_BUGS.filter((b) => b.needs === 'page_load').length).toBe(6);
  });
});
