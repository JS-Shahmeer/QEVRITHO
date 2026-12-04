import { describe, expect, it } from 'vitest';
import { checkScope, isUnderPath } from './scope.js';

const scope = {
  allowedOrigins: ['https://shop.example.com', 'http://localhost:4000'],
  excludedPaths: ['/admin', '/account/delete'],
};

describe('checkScope', () => {
  it('allows only listed origins over http(s)', () => {
    expect(checkScope('https://shop.example.com/cart', scope)).toEqual({ allowed: true });
    expect(checkScope('http://localhost:4000/', scope)).toEqual({ allowed: true });
    for (const url of [
      'https://evil.example.net/',
      'http://shop.example.com/', // other scheme = other origin
      'https://shop.example.com.evil.net/',
      'file:///C:/Windows/win.ini',
      'javascript:alert(1)',
      'https://user:pw@shop.example.com/',
      'not a url',
    ]) {
      expect(checkScope(url, scope).allowed, url).toBe(false);
    }
  });

  it('blocks never-visit paths, including disguised spellings', () => {
    for (const url of [
      'https://shop.example.com/admin',
      'https://shop.example.com/admin/',
      'https://shop.example.com/Admin/users',
      'https://shop.example.com/%61dmin',
      'https://shop.example.com//admin',
      'https://shop.example.com/account/delete?confirm=1',
    ]) {
      expect(checkScope(url, scope).allowed, url).toBe(false);
    }
    expect(checkScope('https://shop.example.com/administrator', scope).allowed).toBe(true);
  });

  it('matches paths segment by segment', () => {
    expect(isUnderPath('/admin/x', '/admin')).toBe(true);
    expect(isUnderPath('/adminx', '/admin')).toBe(false);
    expect(isUnderPath('/anything', '/')).toBe(true);
  });
});
