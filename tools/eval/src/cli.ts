#!/usr/bin/env node
import { createLogger } from '@qevritho/shared';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runEval } from './runner.js';
import { scorecardMarkdown } from './scorecard.js';

/**
 * `pnpm eval`: runs the agent against the fixture sites and writes `eval-results/<time>/`.
 * Set ANTHROPIC_API_KEY to test with Claude (it costs a little); without it, rules only.
 * Exits 1 when a check fails.
 */
const logger = createLogger({ name: 'eval', level: process.env['QEV_LOG_LEVEL'] ?? 'warn' });
const apiKey = process.env['ANTHROPIC_API_KEY'];
const model = process.env['QEV_EVAL_MODEL'];

const card = await runEval({
  logger,
  ...(apiKey === undefined || apiKey === '' ? {} : { apiKey }),
  ...(model === undefined || model === '' ? {} : { model }),
});
const dir = resolve(
  process.env['QEV_EVAL_OUT'] ?? 'eval-results',
  new Date(card.generatedAt).toISOString().replaceAll(':', '-'),
);
mkdirSync(dir, { recursive: true });
const markdown = scorecardMarkdown(card);
writeFileSync(join(dir, 'scorecard.md'), markdown);
writeFileSync(join(dir, 'scorecard.json'), `${JSON.stringify(card, null, 2)}\n`);
process.stdout.write(`${markdown}\nWritten to ${dir}\n`);
process.exitCode = card.passed ? 0 : 1;
