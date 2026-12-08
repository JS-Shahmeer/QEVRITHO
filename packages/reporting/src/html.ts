import type {
  EvidenceKind,
  Finding,
  ReportScenarioStatus,
  RunReport,
  Severity,
} from '@qevritho/contracts';

/** A screenshot to embed, read from the evidence store by the caller. */
export interface EmbeddedImage {
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  base64: string;
}

/**
 * The report page allows nothing but its own inline styles and embedded images: no scripts, no
 * network, no fonts or frames. It opens offline and the same file prints to PDF.
 */
export const REPORT_CSP =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const e = escapeHtml;

/** `2026-12-08 22:40 UTC`: the same in every time zone and locale. */
export function formatUtc(ms: number): string {
  return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${String(s)} s`;
  const m = Math.floor(s / 60);
  return m < 60
    ? `${String(m)} min ${String(s % 60)} s`
    : `${String(Math.floor(m / 60))} h ${String(m % 60)} min`;
}

const SEVERITY: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  info: 'Info',
};

const STATUS: Record<ReportScenarioStatus, string> = {
  passed: 'Passed',
  failed: 'Failed',
  blocked: 'Blocked',
  skipped: 'Skipped',
  error: 'Error',
  unsupported: 'Unsupported',
  cancelled: 'Cancelled',
  not_run: 'Not run',
};

const OUTCOME = {
  passed: 'Passed',
  issues_found: 'Issues found',
  incomplete: 'Incomplete',
  error: 'Error',
} as const;

const EVIDENCE: Record<EvidenceKind, string> = {
  screenshot: 'Screenshot',
  video: 'Video',
  trace: 'Browser trace',
  console_log: 'Console log',
  network_log: 'Network log',
  har: 'Network recording',
  dom_snapshot: 'Page HTML',
  aria_snapshot: 'Page structure',
  engine_log: 'Engine log',
  scanner_output: 'Scanner output',
  metric: 'Measurements',
};

const CONFIDENCE = { confirmed: 'Confirmed', likely: 'Likely', suspected: 'Suspected' } as const;
const ORACLE = {
  1: 'Universal rule',
  2: 'Heuristic',
  3: 'Requirement',
  4: 'AI judgement',
} as const;

const STYLE = `
*{box-sizing:border-box}
body{margin:0;background:#fff;color:#1a1d24;font:14px/1.5 -apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
main{max-width:960px;margin:0 auto;padding:32px 40px 56px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:18px;margin:32px 0 12px;padding-bottom:6px;border-bottom:1px solid #d9dde5}
h3{font-size:15px;margin:0 0 6px}p{margin:6px 0}
.muted{color:#5b6372}.small{font-size:12px}.mono{font-family:Consolas,"SFMono-Regular",Menlo,monospace;font-size:12px;word-break:break-all}
.brand{font-size:11px;letter-spacing:.18em;color:#3157d5;font-weight:700}
.verdict{font-size:16px;margin:16px 0;padding:12px 16px;border-left:4px solid #3157d5;background:#f3f6fd}
.tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.tile{border:1px solid #d9dde5;border-radius:8px;padding:10px 12px}.tile b{display:block;font-size:20px}
table{width:100%;border-collapse:collapse;margin:8px 0}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e6e9ef;vertical-align:top}
th{font-size:12px;color:#5b6372;font-weight:600}
.badge{display:inline-block;border-radius:999px;padding:1px 8px;font-size:12px;font-weight:600;border:1px solid #d9dde5;background:#f4f5f8}
.sev-critical,.sev-high,.st-failed,.st-error{color:#b42318;border-color:#f3c1bd;background:#fdf1f0}
.sev-medium,.st-blocked{color:#975a00;border-color:#f0d9a8;background:#fdf7ea}
.st-passed{color:#146c43;border-color:#b6e0c8;background:#eef9f2}
.finding{border:1px solid #d9dde5;border-radius:10px;padding:16px;margin:14px 0;page-break-inside:avoid}
.finding header{display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
dl{display:grid;grid-template-columns:140px 1fr;gap:4px 12px;margin:8px 0}dt{color:#5b6372}dd{margin:0}
figure{margin:10px 0}figure img{max-width:100%;max-height:420px;object-fit:contain;object-position:top left;border:1px solid #d9dde5;border-radius:6px}figcaption{font-size:12px;color:#5b6372}
ul,ol{margin:6px 0;padding-left:22px}
footer{margin-top:40px;font-size:12px;color:#5b6372}
@media print{main{padding:0}h2{page-break-after:avoid}}
`;

function badge(text: string, cls = ''): string {
  return `<span class="badge ${cls}">${e(text)}</span>`;
}

function findingHtml(
  finding: Finding,
  report: RunReport,
  images: ReadonlyMap<string, EmbeddedImage>,
): string {
  const evidence = report.evidence.filter((ev) => ev.findingIds.includes(finding.id));
  const rows: [string, string][] = [
    ['Category', e(finding.category)],
    [
      'Confidence',
      `${e(CONFIDENCE[finding.confidence])} (checked by ${e(ORACLE[finding.oracleLevel])})`,
    ],
    ['Status', e(finding.status.replace('_', ' '))],
  ];
  if (finding.url !== undefined) rows.push(['Page', `<span class="mono">${e(finding.url)}</span>`]);
  if (finding.expected !== undefined) rows.push(['Expected', e(finding.expected)]);
  if (finding.actual !== undefined) rows.push(['Actual', e(finding.actual)]);
  if (finding.rootCause !== undefined) rows.push(['Likely cause', e(finding.rootCause)]);
  if (finding.suggestedFix !== undefined) rows.push(['Suggested fix', e(finding.suggestedFix)]);
  const steps = [...finding.reproSteps].sort((a, b) => a.order - b.order);
  const figures = evidence
    .map((ev) => {
      const image = images.get(ev.id);
      if (image === undefined) return '';
      return `<figure><img alt="${e(ev.label ?? 'Screenshot')}" src="data:${image.mime};base64,${image.base64}"><figcaption>${e(ev.label ?? 'Screenshot')} · evidence ${e(ev.id)}</figcaption></figure>`;
    })
    .join('');
  return `<article class="finding" id="${e(finding.displayKey)}">
<header><span class="mono">${e(finding.displayKey)}</span><h3>${e(finding.title)}</h3>${badge(SEVERITY[finding.severity], `sev-${finding.severity}`)}</header>
${finding.description === '' ? '' : `<p>${e(finding.description)}</p>`}
<dl>${rows.map(([k, v]) => `<dt>${e(k)}</dt><dd>${v}</dd>`).join('')}</dl>
<h3>Steps to reproduce</h3>
${steps.length === 0 ? '<p class="muted">No steps were recorded.</p>' : `<ol>${steps.map((s) => `<li>${e(s.description)}</li>`).join('')}</ol>`}
<h3>Evidence</h3>
${figures}
${evidence.length === 0 ? '<p class="muted">The evidence for this finding was stored in an earlier run.</p>' : `<ul class="small">${evidence.map((ev) => `<li>${e(EVIDENCE[ev.kind])}${ev.label === undefined ? '' : `: ${e(ev.label)}`} <span class="mono">${e(ev.id)}</span></li>`).join('')}</ul>`}
</article>`;
}

/** Renders the report as one self-contained HTML page. Every value is escaped. */
export function renderRunReportHtml(
  report: RunReport,
  images: ReadonlyMap<string, EmbeddedImage> = new Map(),
): string {
  const { run, summary } = report;
  const title = `${report.project.name}: ${run.objective ?? 'Autonomous run'}`;
  const outcome = run.outcome === undefined ? run.state : OUTCOME[run.outcome];
  const severities = (Object.keys(SEVERITY) as Severity[])
    .filter((s) => summary.findingsBySeverity[s] > 0)
    .map((s) => `${String(summary.findingsBySeverity[s])} ${SEVERITY[s].toLowerCase()}`);
  const ran = report.scenarios.filter((s) => s.status !== 'not_run').length;
  const scope = report.scope;
  const usd = (n: number) => `$${n.toFixed(2)}`;

  const tiles = [
    ['Outcome', outcome],
    [
      'Findings',
      `${String(report.findings.length)}${severities.length > 0 ? ` (${severities.join(', ')})` : ''}`,
    ],
    ['Scenarios run', `${String(ran)} of ${String(summary.scenariosPlanned)}`],
    ['Pages explored', String(summary.pagesExplored)],
  ];

  const scenarioRows = report.scenarios
    .map(
      (s) =>
        `<tr><td>${e(s.title)}<div class="small muted">${e(s.category)} · ${e(s.priority)} priority${s.healedSteps > 0 ? ` · ${String(s.healedSteps)} step(s) healed` : ''}</div>${
          s.status === 'failed' || s.status === 'error'
            ? `<ol class="small">${s.steps
                .filter((st) => st.status !== 'passed')
                .map(
                  (st) =>
                    `<li value="${String(st.index + 1)}">${e(st.op)}${st.target === undefined ? '' : ` ${e(st.target)}`}: ${e(st.error ?? (st.expected === undefined ? st.status : `expected ${st.expected}${st.actual === undefined ? '' : `, got ${st.actual}`}`))}</li>`,
                )
                .join('')}</ol>`
            : ''
        }</td><td>${badge(STATUS[s.status], `st-${s.status}`)}</td><td>${String(s.attempts)}</td><td>${s.durationMs === undefined ? '—' : duration(s.durationMs)}</td></tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="QEVRITHO ${e(report.appVersion)}">
<title>${e(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<div class="brand">QEVRITHO · TEST RUN REPORT</div>
<h1>${e(title)}</h1>
<p class="muted">${e(report.environment.name)} (${e(report.environment.kind)}${report.environment.isProduction ? ', production' : ''}) · <span class="mono">${e(report.environment.baseUrl)}</span></p>
<p class="muted small">Run <span class="mono">${e(run.id)}</span> · ${e(run.mode)} mode · started ${e(formatUtc(run.startedAt ?? run.createdAt))}${run.durationMs === undefined ? '' : ` · took ${duration(run.durationMs)}`} · report generated ${e(formatUtc(report.generatedAt))}</p>

<section aria-labelledby="summary"><h2 id="summary">Summary</h2>
<p class="verdict">${e(summary.verdict)}</p>
<div class="tiles">${tiles.map(([k, v]) => `<div class="tile"><span class="small muted">${e(k ?? '')}</span><b>${e(v ?? '')}</b></div>`).join('')}</div>
<p class="small muted">Used ${usd(run.usage.costUsd)} of ${usd(run.budget.maxCostUsd)} AI budget · ${String(run.usage.llmCalls)} AI calls · ${String(run.usage.actions)} browser actions.</p>
</section>

<section aria-labelledby="scope"><h2 id="scope">Scope</h2>
${
  scope === null
    ? '<p>No scope was recorded for this environment.</p>'
    : `<dl><dt>Allowed sites</dt><dd class="mono">${scope.allowedOrigins.map(e).join('<br>')}</dd>
<dt>Never visited</dt><dd class="mono">${scope.excludedPaths.length === 0 ? '—' : scope.excludedPaths.map(e).join('<br>')}</dd>
<dt>Allowed actions</dt><dd>Reading and navigating${scope.allowStateChanging ? ', changing data' : ''}${scope.allowSensitive ? ', sensitive actions' : ''}${scope.allowDestructive ? ', destructive actions' : ''}</dd>
<dt>Authorization</dt><dd>${scope.attestedAt === undefined ? 'Not confirmed' : `Confirmed by the user on ${e(formatUtc(scope.attestedAt))}`}</dd></dl>`
}
</section>

<section aria-labelledby="findings"><h2 id="findings">Findings (${String(report.findings.length)})</h2>
${report.findings.length === 0 ? '<p>No problems were found in this run.</p>' : report.findings.map((f) => findingHtml(f, report, images)).join('\n')}
</section>

<section aria-labelledby="coverage"><h2 id="coverage">Coverage</h2>
<h3>Pages explored (${String(report.pages.length)})</h3>
${report.pages.length === 0 ? '<p class="muted">No pages were explored.</p>' : `<table><thead><tr><th>Page</th><th>Kind</th><th>Example</th></tr></thead><tbody>${report.pages.map((p) => `<tr><td>${e(p.title ?? p.routePattern)}<div class="mono muted">${e(p.routePattern)}</div></td><td>${e(p.pageKind)}</td><td class="mono">${e(p.exampleUrl)}</td></tr>`).join('')}</tbody></table>`}
<h3>Test scenarios (${String(report.scenarios.length)})</h3>
${report.scenarios.length === 0 ? '<p class="muted">No test plan was made.</p>' : `<table><thead><tr><th>Scenario</th><th>Result</th><th>Attempts</th><th>Time</th></tr></thead><tbody>${scenarioRows}</tbody></table>`}
</section>

<section aria-labelledby="blocked"><h2 id="blocked">Stopped by the safety rules (${String(report.blockedActions.length)})</h2>
${report.blockedActions.length === 0 ? '<p>No action was blocked.</p>' : `<ul>${report.blockedActions.map((b) => `<li>${e(b.summary)} <span class="small muted">${e(formatUtc(b.at))}</span></li>`).join('')}</ul>`}
</section>

<section aria-labelledby="limitations"><h2 id="limitations">Limitations</h2>
<ul>${report.limitations.map((l) => `<li>${e(l)}</li>`).join('')}</ul>
</section>

<section aria-labelledby="evidence"><h2 id="evidence">Evidence (${String(report.evidence.length)})</h2>
<p class="small muted">Files stay in the project folder on the computer that ran the test; they are listed here by id and checksum. Browser traces and raw network data are never exported.</p>
${report.evidence.length === 0 ? '<p class="muted">No evidence was stored.</p>' : `<table><thead><tr><th>Kind</th><th>Label</th><th>Id</th><th>SHA-256</th></tr></thead><tbody>${report.evidence.map((ev) => `<tr><td>${e(EVIDENCE[ev.kind])}</td><td>${e(ev.label ?? '—')}</td><td class="mono">${e(ev.id)}</td><td class="mono">${e(ev.sha256.slice(0, 16))}…</td></tr>`).join('')}</tbody></table>`}
</section>

<footer>Generated by QEVRITHO ${e(report.appVersion)} from the data stored for this run. Secrets are removed before a report is written.</footer>
</main>
</body>
</html>
`;
}
