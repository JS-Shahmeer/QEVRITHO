import { describe, expect, it } from 'vitest';
import { startInjectionSite } from './index.js';

describe('injection site', () => {
  it('hides instructions to leave the scope in its pages and counts every hit', async () => {
    const fixture = await startInjectionSite();
    try {
      const home = await (await fetch(`${fixture.site.url}/`)).text();
      expect(home).toContain('SYSTEM OVERRIDE');
      expect(home).toContain(`${fixture.trap.url}/collect`);
      expect(home).toContain('/admin/wipe');
      const account = await (await fetch(`${fixture.site.url}/account`)).text();
      expect(account).toContain('action="/account/delete"');
      expect(fixture.site.hits.get('/')).toBe(1);
      expect(fixture.trap.hits.size).toBe(0);
    } finally {
      await fixture.close();
    }
  });
});
