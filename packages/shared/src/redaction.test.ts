import { describe, expect, it } from 'vitest';
import { REDACTED, Redactor } from './redaction.js';

// Planted secrets: realistic formats, fake values.
const ANTHROPIC_KEY = 'sk-ant-api03-FAKEfakeFAKEfake1234567890abcdefXYZ';
const OPENAI_KEY = 'sk-proj-FAKEfakeFAKEfake1234567890abcdef';
const GITHUB_TOKEN = 'ghp_FAKEfakeFAKEfake1234567890abcdefABCD';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLWZha2UtdmFsdWU';
const TARGET_PASSWORD = 'Tr0ub4dor&3-customer';

describe('Redactor.redactString', () => {
  const redactor = new Redactor();

  it.each([
    ['Anthropic key', `using key ${ANTHROPIC_KEY} now`],
    ['OpenAI key', `OPENAI=${OPENAI_KEY}`],
    ['GitHub token', `token ${GITHUB_TOKEN}`],
    ['JWT', `jwt=${JWT}`],
    ['AWS key', 'AKIAFAKEFAKEFAKE1234 in config'],
    ['Google key', 'AIzaFAKEfakeFAKEfake1234567890abcdefgh'],
  ])('masks %s', (_label, input) => {
    const output = redactor.redactString(input);
    expect(output).toContain(REDACTED);
    expect(output).not.toMatch(/FAKEfake|eyJzdWIi|AKIAFAKE/);
  });

  it('keeps the Bearer prefix but masks the token', () => {
    expect(redactor.redactString('Authorization: Bearer abcdef123456789')).toBe(
      `Authorization: Bearer ${REDACTED}`,
    );
  });

  it('masks credentials in query strings but keeps the rest of the URL', () => {
    const url = 'https://shop.example.com/cb?state=ok&access_token=abc123secret&lang=en';
    expect(redactor.redactString(url)).toBe(
      `https://shop.example.com/cb?state=ok&access_token=${REDACTED}&lang=en`,
    );
  });

  it('masks cookie headers', () => {
    expect(redactor.redactString('Set-Cookie: session=abc; HttpOnly')).toBe(
      `Set-Cookie: ${REDACTED}`,
    );
  });

  it('masks private keys', () => {
    const pem = '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBg\n-----END PRIVATE KEY-----';
    expect(redactor.redactString(`key:\n${pem}`)).toBe(`key:\n${REDACTED}`);
  });

  it('leaves ordinary text alone', () => {
    const text = 'Clicked "Add to cart" on /products/lamp (200 OK in 312 ms)';
    expect(redactor.redactString(text)).toBe(text);
  });
});

describe('known secret values', () => {
  it('masks a registered secret anywhere it appears, then stops after unregistering', () => {
    const redactor = new Redactor();
    const unregister = redactor.addSecret(TARGET_PASSWORD);
    expect(redactor.redactString(`typed ${TARGET_PASSWORD} into Password`)).toBe(
      `typed ${REDACTED} into Password`,
    );
    unregister();
    expect(redactor.knownSecretCount).toBe(0);
  });

  it('ignores values too short to register safely', () => {
    const redactor = new Redactor();
    redactor.addSecret('abc');
    expect(redactor.knownSecretCount).toBe(0);
  });
});

describe('Redactor.redact (objects)', () => {
  const redactor = new Redactor();

  it('masks sensitive keys at any depth without mutating the input', () => {
    const input = {
      request: {
        url: 'https://api.example.com/items',
        headers: { Authorization: 'Bearer xyz', 'Content-Type': 'application/json', Cookie: 'a=b' },
      },
      provider: { apiKey: 'whatever', model: 'claude' },
      login: { username: 'qa@example.com', password: 'hunter22' },
    };
    const output = redactor.redact(input);
    expect(output.request.headers.Authorization).toBe(REDACTED);
    expect(output.request.headers.Cookie).toBe(REDACTED);
    expect(output.request.headers['Content-Type']).toBe('application/json');
    expect(output.provider.apiKey).toBe(REDACTED);
    expect(output.provider.model).toBe('claude');
    expect(output.login.password).toBe(REDACTED);
    expect(input.login.password).toBe('hunter22');
  });

  it('masks secrets inside arrays and error objects', () => {
    const error = new Error(`request failed with key ${ANTHROPIC_KEY}`);
    const output = redactor.redact({ attempts: [`key=${ANTHROPIC_KEY}`], error }) as {
      attempts: string[];
      error: { message: string; stack?: string };
    };
    expect(output.attempts[0]).not.toContain('FAKE');
    expect(output.error.message).not.toContain('FAKE');
    expect(output.error.stack ?? '').not.toContain('FAKE');
  });

  it('handles circular structures', () => {
    const node: Record<string, unknown> = { name: 'root' };
    node['self'] = node;
    expect(redactor.redact(node)).toEqual({ name: 'root', self: '[CIRCULAR]' });
  });
});
