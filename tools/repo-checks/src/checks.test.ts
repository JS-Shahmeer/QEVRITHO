import { describe, expect, it } from 'vitest';
import {
  checkForbiddenFiles,
  checkPackageConventions,
  checkPathLengths,
  runAllChecks,
  type WorkspacePackage,
} from './checks.js';

const goodPackage: WorkspacePackage = {
  dir: 'packages/contracts',
  manifest: {
    name: '@qevritho/contracts',
    private: true,
    scripts: { build: 'tsc', typecheck: 'tsc --noEmit', test: 'vitest run' },
  },
  hasReadme: true,
};

describe('checkPackageConventions', () => {
  it('accepts a package that follows every convention', () => {
    expect(checkPackageConventions(goodPackage)).toEqual([]);
  });

  it('reports a missing or invalid package.json', () => {
    const result = checkPackageConventions({ ...goodPackage, manifest: undefined });
    expect(result).toHaveLength(1);
    expect(result[0]?.message).toContain('package.json');
  });

  it('requires the @qevritho/<folder> name and private flag', () => {
    const result = checkPackageConventions({
      ...goodPackage,
      manifest: { name: 'contracts', scripts: { build: 'x', typecheck: 'x', test: 'x' } },
    });
    expect(result.map((v) => v.message)).toEqual([
      'name must be "@qevritho/contracts"',
      '"private": true is required',
    ]);
  });

  it('requires build, typecheck and test scripts and a README', () => {
    const result = checkPackageConventions({
      dir: 'packages/agent',
      manifest: { name: '@qevritho/agent', private: true, scripts: { build: 'tsc' } },
      hasReadme: false,
    });
    expect(result.map((v) => v.message)).toEqual([
      'missing "typecheck" script',
      'missing "test" script',
      'README.md is required',
    ]);
  });
});

describe('checkPathLengths', () => {
  it('flags only paths longer than the limit', () => {
    const short = 'packages/a/src/index.ts';
    const long = `packages/a/${'x'.repeat(200)}.ts`;
    const result = checkPathLengths([short, long]);
    expect(result).toHaveLength(1);
    expect(result[0]?.subject).toBe(long);
  });

  it('accepts a path exactly at the limit', () => {
    expect(checkPathLengths(['a'.repeat(10)], 10)).toEqual([]);
  });
});

describe('checkForbiddenFiles', () => {
  it('flags env files and key material', () => {
    const files = [
      '.env',
      'apps/desktop/.env.local',
      'certs/server.pem',
      'signing/cert.pfx',
      'a.key',
    ];
    expect(checkForbiddenFiles(files).map((v) => v.subject)).toEqual(files);
  });

  it('allows .env.example and ordinary files', () => {
    expect(checkForbiddenFiles(['.env.example', 'src/environment.ts', 'docs/keys.md'])).toEqual([]);
  });
});

describe('runAllChecks', () => {
  it('combines all checks', () => {
    const result = runAllChecks({
      packages: [goodPackage, { ...goodPackage, hasReadme: false }],
      trackedFiles: ['README.md', '.env'],
    });
    expect(result.map((v) => v.check)).toEqual(['package-conventions', 'forbidden-file']);
  });
});
