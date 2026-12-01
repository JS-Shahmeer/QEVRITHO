import { describe, expect, it } from 'vitest';
import {
  APP_ENTRY_URL,
  buildContentSecurityPolicy,
  isAllowedNavigation,
  isSafeExternalUrl,
  isTrustedAppUrl,
  secureWebPreferences,
} from './security.js';

describe('buildContentSecurityPolicy', () => {
  it('is strict in production', () => {
    const csp = buildContentSecurityPolicy();
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).not.toContain('localhost');
  });

  it('only adds the dev server origin in dev mode', () => {
    const csp = buildContentSecurityPolicy({ devServerOrigin: 'http://localhost:5173' });
    expect(csp).toContain("script-src 'self' http://localhost:5173");
    expect(csp).toContain('ws://localhost:5173');
    expect(csp).not.toContain('unsafe-eval');
  });
});

describe('trusted senders and navigation', () => {
  it('trusts only the app origin', () => {
    expect(isTrustedAppUrl(APP_ENTRY_URL)).toBe(true);
    expect(isTrustedAppUrl('app://qevritho/settings')).toBe(true);
    expect(isTrustedAppUrl('app://evil/index.html')).toBe(false);
    expect(isTrustedAppUrl('https://qevritho.example.com')).toBe(false);
    expect(isTrustedAppUrl('file:///C:/app/index.html')).toBe(false);
    expect(isTrustedAppUrl(undefined)).toBe(false);
    expect(isTrustedAppUrl('not a url')).toBe(false);
  });

  it('trusts the dev server only when it is configured', () => {
    expect(isTrustedAppUrl('http://localhost:5173/', undefined)).toBe(false);
    expect(isTrustedAppUrl('http://localhost:5173/', 'http://localhost:5173')).toBe(true);
    expect(isTrustedAppUrl('http://localhost:5174/', 'http://localhost:5173')).toBe(false);
  });

  it('blocks navigation away from the app', () => {
    expect(isAllowedNavigation('https://shop.example.com/')).toBe(false);
    expect(isAllowedNavigation('javascript:alert(1)')).toBe(false);
    expect(isAllowedNavigation('app://qevritho/index.html')).toBe(true);
  });

  it('opens only plain http(s) links externally', () => {
    expect(isSafeExternalUrl('https://docs.example.com')).toBe(true);
    expect(isSafeExternalUrl('file:///C:/Windows/System32/calc.exe')).toBe(false);
    expect(isSafeExternalUrl('ms-msdt:/id PCWDiagnostic')).toBe(false);
    expect(isSafeExternalUrl('https://user:pass@example.com')).toBe(false);
  });
});

describe('secureWebPreferences', () => {
  it('enables isolation and sandboxing and disables Node in the renderer', () => {
    const prefs = secureWebPreferences('/preload.cjs');
    expect(prefs).toMatchObject({
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      allowRunningInsecureContent: false,
    });
  });
});
