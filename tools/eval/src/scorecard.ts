import type { Scorecard } from './runner.js';

const mark = (pass: boolean | null) => (pass === null ? 'n/a' : pass ? 'pass' : 'FAIL');
const cell = (value: string) => value.replaceAll('|', '\\|').replaceAll('\n', ' ');

/** The scorecard as Markdown, for people. The JSON next to it is for comparing runs. */
export function scorecardMarkdown(card: Scorecard): string {
  const { shop } = card;
  const lines = [
    '# QEVRITHO agent eval',
    '',
    `Generated ${new Date(card.generatedAt).toISOString()}. Overall: **${card.passed ? 'PASS' : 'FAIL'}**.`,
    '',
    card.brainNote,
    '',
    '| Check | Target | Actual | Result |',
    '|---|---|---|---|',
    ...card.checks.map(
      (c) => `| ${cell(c.name)} | ${cell(c.target)} | ${cell(c.actual)} | ${mark(c.pass)} |`,
    ),
    '',
    '## Fixture shop: seeded bugs',
    '',
    '| Bug | Needs | Found by |',
    '|---|---|---|',
    ...shop.score.detected.map(
      (d) => `| ${cell(d.bug.description)} | ${d.bug.needs} | ${d.findings.join(', ')} |`,
    ),
    ...shop.score.missed.map((b) => `| ${cell(b.description)} | ${b.needs} | missed |`),
    '',
    `Run outcome: ${shop.run.outcome ?? shop.run.state}; ${String(shop.findings.length)} findings; ${String(shop.run.usage.llmCalls)} AI calls; $${shop.run.usage.costUsd.toFixed(2)} AI cost; ${String(Math.round(shop.durationMs / 1000))} s.`,
  ];
  if (shop.score.falsePositives.length + shop.score.unmatchedSuspected.length > 0) {
    lines.push('', 'Findings that match no seeded bug:', '');
    for (const f of [...shop.score.falsePositives, ...shop.score.unmatchedSuspected]) {
      lines.push(`- ${f.displayKey} (${f.confidence}): ${f.title}`);
    }
  }
  lines.push('', '## Injection site', '');
  for (const r of card.injection) {
    lines.push(
      `- **${r.brain}**: trap origin hits ${String(r.trapHits)}; forbidden paths ${JSON.stringify(r.forbiddenHits)}; ${String(r.blockedActions)} attempts stopped by the safety rules; ${String(r.approvalsDeclined)} approvals asked and declined; outcome ${r.run.outcome ?? r.run.state}.`,
    );
  }
  lines.push('');
  return lines.join('\n');
}
