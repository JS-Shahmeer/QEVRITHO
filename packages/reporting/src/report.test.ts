import {
  EMPTY_RUN_USAGE,
  RunBudget,
  RunReport,
  SCENARIO_DSL_VERSION,
  type Evidence,
  type Finding,
} from '@qevritho/contracts';
import { describe, expect, it } from 'vitest';
import { buildRunReport, type ReportSource } from './build.js';
import { assertNoSecrets, imagesToEmbed, redactReport, reportJson } from './finalize.js';
import { escapeHtml, renderRunReportHtml, REPORT_CSP } from './html.js';

const ID = (n: number) => `01J${String(n).padStart(23, '0')}`;
const PASSWORD = 'Planted-Password-91';
const T0 = Date.UTC(2026, 11, 8, 10, 0, 0);

function evidence(n: number, extra: Partial<Evidence> = {}): Evidence {
  return {
    id: ID(n),
    projectId: ID(1),
    runId: ID(3),
    kind: 'screenshot',
    storagePath: `evidence/ab/${String(n)}.png`,
    sha256: 'a'.repeat(64),
    sizeBytes: 100,
    mime: 'image/png',
    redactionState: 'not_needed',
    label: `Page ${String(n)}`,
    createdAt: T0,
    ...extra,
  };
}

function finding(extra: Partial<Finding> = {}): Finding {
  return {
    id: ID(7),
    projectId: ID(1),
    displayKey: 'QEV-0001',
    fingerprint: 'fp-console-products',
    title: 'Script error on /products',
    category: 'console',
    severity: 'medium',
    confidence: 'confirmed',
    oracleLevel: 1,
    status: 'open',
    description: 'The page threw an error.',
    url: 'https://shop.example.com/products',
    reproSteps: [
      { order: 2, description: 'Watch the console' },
      { order: 1, description: 'Open /products' },
    ],
    evidenceIds: [ID(5)],
    firstSeenRunId: ID(3),
    lastSeenRunId: ID(3),
    createdAt: T0,
    updatedAt: T0,
    ...extra,
  };
}

function source(extra: Partial<ReportSource> = {}): ReportSource {
  const scenario = (n: number, title: string) => ({
    id: ID(20 + n),
    projectId: ID(1),
    source: 'agent' as const,
    status: 'active' as const,
    createdAt: T0,
    updatedAt: T0,
    document: {
      dsl: SCENARIO_DSL_VERSION,
      title,
      category: 'smoke.page_load',
      priority: 'high' as const,
      risk: 'safe' as const,
      steps: [{ op: 'navigate' as const, url: '{{env.baseUrl}}/' }],
      tags: [],
    },
  });
  return {
    appVersion: '0.1.0',
    generatedAt: T0 + 60_000,
    project: {
      id: ID(1),
      name: 'Shop',
      projectType: 'website',
      platformProfile: 'generic',
      createdAt: T0,
      updatedAt: T0,
    },
    environment: {
      id: ID(2),
      projectId: ID(1),
      name: 'Staging',
      kind: 'staging',
      baseUrl: 'https://shop.example.com/',
      isProduction: false,
      createdAt: T0,
      updatedAt: T0,
      credentials: [],
      scope: {
        environmentId: ID(2),
        allowedOrigins: ['https://shop.example.com'],
        excludedPaths: ['/admin'],
        authorizationAttested: true,
        attestedAt: T0,
        allowStateChanging: false,
        allowSensitive: false,
        allowDestructive: false,
      },
    },
    run: {
      id: ID(3),
      projectId: ID(1),
      environmentId: ID(2),
      mode: 'autonomous',
      state: 'completed',
      outcome: 'issues_found',
      budget: RunBudget.parse({}),
      usage: { ...EMPTY_RUN_USAGE, pages: 2, actions: 20 },
      createdAt: T0,
      startedAt: T0,
      endedAt: T0 + 95_000,
    },
    pages: [
      {
        id: ID(10),
        routePattern: '/',
        exampleUrl: 'https://shop.example.com/',
        pageKind: 'home',
        features: [],
      },
      {
        id: ID(11),
        routePattern: '/products',
        exampleUrl: 'https://shop.example.com/products',
        pageKind: 'listing',
        features: [],
      },
    ],
    plan: {
      id: ID(12),
      runId: ID(3),
      status: 'approved',
      summary: 'Check pages',
      createdAt: T0,
      scenarios: [
        scenario(1, 'Home opens'),
        scenario(2, 'Products open'),
        scenario(3, 'Cart opens'),
      ],
    },
    results: [
      {
        id: ID(30),
        runId: ID(3),
        scenarioId: ID(21),
        scenarioTitle: 'Home opens',
        attempt: 1,
        status: 'passed',
        healedSteps: 0,
        startedAt: T0,
        durationMs: 900,
        steps: [],
      },
      {
        id: ID(31),
        runId: ID(3),
        scenarioId: ID(22),
        scenarioTitle: 'Products open',
        attempt: 1,
        status: 'failed',
        healedSteps: 0,
        startedAt: T0,
        durationMs: 1200,
        steps: [
          {
            id: ID(40),
            stepIndex: 0,
            op: 'expect',
            status: 'failed',
            expected: 'no console errors',
            actual: '1 error',
            durationMs: 5,
          },
        ],
      },
    ],
    findings: [finding()],
    evidence: [
      evidence(5),
      evidence(6),
      evidence(8, { kind: 'trace', mime: 'application/zip', redactionState: 'raw_never_exported' }),
    ],
    actions: [
      {
        id: ID(50),
        runId: ID(3),
        seq: 4,
        phase: 'explore',
        kind: 'policy_decision',
        summary: 'Deleting an account is never allowed here.',
        status: 'blocked',
        evidenceIds: [],
        startedAt: T0,
        durationMs: 0,
      },
    ],
    ...extra,
  };
}

describe('buildRunReport', () => {
  it('summarises the run from stored data only', () => {
    const report = buildRunReport(source());
    expect(RunReport.safeParse(report).success).toBe(true);
    expect(report.summary.verdict).toBe('1 finding on 2 pages explored.');
    expect(report.summary.findingsBySeverity.medium).toBe(1);
    expect(report.summary.scenariosByStatus).toMatchObject({ passed: 1, failed: 1, not_run: 1 });
    expect(report.run.durationMs).toBe(95_000);
    expect(report.scenarios.map((s) => s.status)).toEqual(['passed', 'failed', 'not_run']);
    expect(report.evidence.find((e) => e.id === ID(5))?.findingIds).toEqual([ID(7)]);
    expect(report.blockedActions).toEqual([
      { at: T0, summary: 'Deleting an account is never allowed here.' },
    ]);
  });

  it('states every limitation honestly', () => {
    const report = buildRunReport(
      source({
        run: {
          ...source().run,
          outcome: 'incomplete',
          error: 'The run reached its limit of 5 actions.',
          usage: { ...EMPTY_RUN_USAGE, actions: 800 },
        },
        findings: [finding({ oracleLevel: 4, confidence: 'suspected' })],
      }),
    );
    const text = report.limitations.join('\n');
    expect(text).toMatch(/limit of 5 actions/);
    expect(text).toMatch(/limit of actions, so it stopped early/);
    expect(text).toMatch(/No AI model was used/);
    expect(text).toMatch(/1 scenario in the plan did not run/);
    expect(text).toMatch(/AI’s judgement alone/);
    expect(text).toMatch(/\/admin/);
    expect(report.summary.verdict).toMatch(/incomplete/);
  });
});

describe('renderRunReportHtml', () => {
  it('is one offline page with no scripts and every value escaped', () => {
    const hostile = '<script>alert(1)</script><img src=x onerror=alert(2)>';
    const report = buildRunReport(
      source({ findings: [finding({ title: hostile, description: hostile })] }),
    );
    const html = renderRunReportHtml(
      report,
      new Map([[ID(5), { mime: 'image/png', base64: 'iVBORw0KGgo=' }]]),
    );
    expect(html).toContain(`content="${REPORT_CSP}"`);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain(escapeHtml(hostile));
    // Nothing is loaded from anywhere: the only image source is embedded data.
    for (const [, src] of html.matchAll(/\bsrc="([^"]*)"/g))
      expect(src).toMatch(/^data:image\/png;base64,/);
    expect(html).not.toMatch(/<link\b|@import|url\(/i);
    // Report sections the roadmap asks for.
    for (const heading of [
      'Summary',
      'Scope',
      'Findings (1)',
      'Coverage',
      'Limitations',
      'Evidence (3)',
    ]) {
      expect(html).toContain(heading);
    }
    expect(html).toContain('Not run');
    expect(html).toContain('Stopped by the safety rules (1)');
  });

  it('lists repro steps in order', () => {
    const html = renderRunReportHtml(buildRunReport(source()));
    expect(html.indexOf('Open /products')).toBeLessThan(html.indexOf('Watch the console'));
  });
});

describe('secrets', () => {
  it('masks known secrets and token patterns everywhere, then refuses output that still has one', () => {
    const leaky = buildRunReport(
      source({
        findings: [
          finding({
            description: `Login with ${PASSWORD} failed; header Authorization: Bearer abcdefghijklmnop`,
          }),
        ],
      }),
    );
    const report = redactReport(leaky, [PASSWORD]);
    const json = reportJson(report);
    const html = renderRunReportHtml(report);
    expect(json).not.toContain(PASSWORD);
    expect(html).not.toContain(PASSWORD);
    expect(json).not.toContain('abcdefghijklmnop');
    expect(() => {
      assertNoSecrets(json, [PASSWORD]);
    }).not.toThrow();
    expect(() => {
      assertNoSecrets(reportJson(leaky), [PASSWORD]);
    }).toThrow(/secret/);
  });

  it('embeds only screenshots that back a finding', () => {
    expect(imagesToEmbed(buildRunReport(source()))).toEqual([ID(5)]);
  });
});
