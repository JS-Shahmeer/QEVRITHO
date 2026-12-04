import { ProjectCreateInput } from '@qevritho/contracts';
import { ProjectsRepository, RunsRepository, type Db } from '@qevritho/database';
import { Redactor, type QevLogger } from '@qevritho/shared';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { describeAction, elementsFromSnapshot } from '@qevritho/safety';
import type { EvidenceService } from './evidence-handlers.js';
import type { SafetyService } from './safety-handlers.js';

/**
 * Development builds only: creates a "Sample evidence" project with one finished run whose
 * evidence went through the real ingest path (redaction included). It lets the evidence viewer be
 * seen and tested before runs exist (work package 13). The packaged app never calls this.
 */
export const SAMPLE_PROJECT_NAME = 'Sample evidence';
/** The sample run that waits for an approval, raised by the real safety rules. */
export const SAMPLE_APPROVAL_OBJECTIVE = 'Remove the T-shirt from the cart';
/** Planted in the sample files; the ingest must mask or drop every one of them. */
export const SAMPLE_SECRETS = {
  bearer: 'sampleBearerToken0123456789abcdef',
  session: 'sampleSessionCookie0123456789',
  password: 'sample-password-Qx7!',
} as const;

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** A small picture of a web page with an error banner, as a real PNG. */
export function samplePng(width = 480, height = 270): Buffer {
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x += 1) {
      let rgb: [number, number, number] = [245, 246, 248]; // page
      if (y < 36)
        rgb = [30, 41, 59]; // header
      else if (y > 70 && y < 100 && x > 24 && x < width - 24)
        rgb = [254, 226, 226]; // error banner
      else if (y > 120 && y < 132 && x > 24 && x < width * 0.7)
        rgb = [203, 213, 225]; // text line
      else if (y > 144 && y < 156 && x > 24 && x < width * 0.55) rgb = [203, 213, 225];
      else if (y > 190 && y < 226 && x > 24 && x < 150) rgb = [79, 70, 229]; // button
      row.set(rgb, 1 + x * 3);
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.concat(rows))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function sampleHar(): unknown {
  return {
    log: {
      version: '1.2',
      creator: { name: 'QEVRITHO sample', version: '1' },
      entries: [
        {
          startedDateTime: '2026-12-04T10:00:00.000Z',
          time: 412,
          request: {
            method: 'POST',
            url: 'https://shop.example.test/api/cart?currency=USD',
            headers: [
              { name: 'Content-Type', value: 'application/json' },
              { name: 'Authorization', value: `Bearer ${SAMPLE_SECRETS.bearer}` },
              { name: 'Cookie', value: `session=${SAMPLE_SECRETS.session}` },
            ],
            cookies: [{ name: 'session', value: SAMPLE_SECRETS.session }],
            postData: {
              mimeType: 'application/json',
              text: JSON.stringify({ sku: 'TSHIRT-M', quantity: 1 }),
            },
          },
          response: {
            status: 500,
            statusText: 'Internal Server Error',
            headers: [
              { name: 'Content-Type', value: 'application/json' },
              { name: 'Set-Cookie', value: `session=${SAMPLE_SECRETS.session}; HttpOnly` },
            ],
            cookies: [{ name: 'session', value: SAMPLE_SECRETS.session }],
            content: { mimeType: 'application/json', text: '{"error":"cart service unavailable"}' },
          },
        },
      ],
    },
  };
}

export async function seedSampleEvidence(options: {
  db: Db;
  now: () => number;
  logger: QevLogger;
  evidence: EvidenceService;
  safety: SafetyService;
}): Promise<void> {
  const projects = new ProjectsRepository(options.db, options.now);
  if (projects.list().some((p) => p.name === SAMPLE_PROJECT_NAME)) return;
  const runs = new RunsRepository(options.db, options.now);
  const { project, environment } = projects.create(
    ProjectCreateInput.parse({
      name: SAMPLE_PROJECT_NAME,
      description: 'Created by a development build to show how evidence looks.',
      environment: { name: 'Staging', kind: 'staging', baseUrl: 'https://shop.example.test' },
    }),
  );
  projects.attestScope({
    environmentId: environment.id,
    allowedOrigins: [environment.baseUrl],
    excludedPaths: [],
    confirmAuthorized: true,
  });
  const run = runs.create({
    projectId: project.id,
    environmentId: environment.id,
    mode: 'autonomous',
    trigger: 'user',
    objective: 'Add a T-shirt to the cart',
  });

  const dir = mkdtempSync(join(tmpdir(), 'qev-sample-evidence-'));
  try {
    writeFileSync(join(dir, 'cart.png'), samplePng());
    writeFileSync(
      join(dir, 'console.txt'),
      [
        '[error] POST https://shop.example.test/api/cart 500 (Internal Server Error)',
        `[debug] retrying with Authorization: Bearer ${SAMPLE_SECRETS.bearer}`,
        `[debug] signed in as qa-user with ${SAMPLE_SECRETS.password}`,
        '[warning] Cart badge did not update after "Add to cart"',
      ].join('\n'),
    );
    writeFileSync(join(dir, 'network.har'), JSON.stringify(sampleHar()));
    // The test login's password is a known secret during a run, so it is masked by value.
    const redactor = new Redactor();
    redactor.addSecret(SAMPLE_SECRETS.password);
    await options.evidence.ingest(
      run.id,
      dir,
      [
        {
          kind: 'screenshot',
          localPath: 'cart.png',
          mime: 'image/png',
          label: 'Cart after adding',
        },
        { kind: 'console_log', localPath: 'console.txt', mime: 'text/plain', label: 'Console' },
        { kind: 'har', localPath: 'network.har', mime: 'application/json', label: 'Network' },
      ],
      redactor,
    );
    runs.finish(run.id, 'issues_found');
    seedSampleApproval(options.safety, runs, project.id, environment.id);
    options.logger.info({ projectId: project.id, runId: run.id }, 'sample evidence created');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** A run paused on "Remove from cart": the safety gate decides, exactly as a real run would. */
function seedSampleApproval(
  safety: SafetyService,
  runs: RunsRepository,
  projectId: string,
  environmentId: string,
): void {
  const run = runs.create(
    {
      projectId,
      environmentId,
      mode: 'autonomous',
      trigger: 'user',
      objective: SAMPLE_APPROVAL_OBJECTIVE,
    },
    'awaiting_approval',
  );
  const pageUrl = 'https://shop.example.test/cart';
  const elements = elementsFromSnapshot(
    [
      '- main [ref=e1]:',
      '  - heading "Your cart" [level=1] [ref=e2]',
      '  - button "Remove from cart" [ref=e3]',
    ].join('\n'),
  );
  const decision = safety
    .gateFor(projectId, environmentId)
    .check(describeAction('browser.click', { target: { ref: 'e3' } }, { url: pageUrl, elements }));
  if (decision.verdict !== 'needs_approval') return;
  safety.requestApproval({
    runId: run.id,
    kind: 'action',
    risk: decision.risk,
    summary: 'Click the button "Remove from cart"',
    reasons: [decision.reason, ...decision.signals],
  });
}
