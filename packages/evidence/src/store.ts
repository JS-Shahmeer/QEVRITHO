import type { EvidenceDraft, EvidenceKind, RedactionState } from '@qevritho/contracts';
import { QevError, type Redactor } from '@qevritho/shared';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, lstat, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { redactHar } from './har.js';
import { evidenceRoot, resolveInside } from './paths.js';
import { retentionClassFor, type RetentionClass } from './retention.js';

/** Evidence the store has saved, ready to be recorded in the database. */
export interface StoredEvidence {
  kind: EvidenceKind;
  /** Relative to the project data folder, always with `/`: `evidence/ab/ab12….png`. */
  storagePath: string;
  sha256: string;
  sizeBytes: number;
  mime: string;
  redactionState: RedactionState;
  retentionClass: RetentionClass;
  label?: string;
}

export interface IngestOptions {
  /** The app's data folder. */
  dataDir: string;
  /** The project's folder inside `dataDir`, e.g. `projects/<id>`. */
  projectDataDir: string;
  /** The run's temporary folder the engine wrote into. Drafts must point inside it. */
  artifactsDir: string;
  drafts: readonly EvidenceDraft[];
  /** Masks known secrets and token patterns in text evidence. */
  redactor: Redactor;
  /** Delete each source file once stored. Default true. */
  removeSources?: boolean;
}

/** Text evidence larger than this is kept but marked "never exported" instead of being redacted. */
export const MAX_REDACTABLE_TEXT_BYTES = 20 * 1024 * 1024;

const TEXT_KINDS: ReadonlySet<EvidenceKind> = new Set([
  'console_log',
  'network_log',
  'engine_log',
  'dom_snapshot',
  'aria_snapshot',
  'scanner_output',
  'metric',
]);

/** Mime types the store accepts, with the file extension used on disk. */
const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'video/webm': '.webm',
  'video/mp4': '.mp4',
  'application/zip': '.zip',
  'application/json': '.json',
  'application/har+json': '.har',
  'text/plain': '.txt',
  'text/html': '.html.txt',
  'text/yaml': '.yaml',
};

/** Mime types the UI may load directly through `qev-evidence://`. Everything else is read as text. */
export const VIEWABLE_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'video/webm',
  'video/mp4',
]);

function normaliseMime(kind: EvidenceKind, mime: string): string {
  const base = mime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (kind === 'har') return 'application/har+json';
  if (base in EXTENSIONS) return base;
  return TEXT_KINDS.has(kind) ? 'text/plain' : 'application/octet-stream';
}

function sha256Of(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

async function sha256OfFile(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

function storagePathFor(sha: string, mime: string): string {
  return `evidence/${sha.slice(0, 2)}/${sha}${EXTENSIONS[mime] ?? '.bin'}`;
}

/** Resolves a draft's file inside the artifacts folder, refusing traversal and symbolic links. */
async function sourceOf(artifactsDir: string, draft: EvidenceDraft): Promise<string> {
  const source = resolveInside(artifactsDir, draft.localPath);
  if (source === null) {
    throw new QevError('validation', 'Evidence path is outside the run folder.', {
      details: { localPath: draft.localPath },
    });
  }
  const info = await lstat(source).catch(() => undefined);
  if (info === undefined || !info.isFile()) {
    throw new QevError('not_found', 'Evidence file is missing or is not a regular file.', {
      details: { localPath: draft.localPath },
    });
  }
  return source;
}

/** Writes through a temporary file and a rename, so a crash never leaves half a file. */
async function placeContent(
  root: string,
  storagePath: string,
  write: (tmp: string) => Promise<void>,
): Promise<void> {
  const target = resolveInside(dirname(root), storagePath);
  if (target === null) throw new QevError('internal', 'Computed evidence path is unsafe.');
  if (await stat(target).catch(() => undefined)) return; // Same content already stored.
  await mkdir(dirname(target), { recursive: true });
  const tmp = join(root, `.tmp-${randomBytes(8).toString('hex')}`);
  try {
    await write(tmp);
    await rename(tmp, target);
  } finally {
    await rm(tmp, { force: true });
  }
}

/**
 * Moves engine output into the project's content-addressed evidence folder.
 *
 * - Paths must stay inside the run folder; symbolic links are refused.
 * - HAR files lose cookies and credential headers; text evidence is redacted; traces (which hold
 *   raw network data) are kept but marked never-exportable.
 * - Identical content is stored once.
 */
export async function ingestEvidence(options: IngestOptions): Promise<StoredEvidence[]> {
  const root = evidenceRoot(options.dataDir, options.projectDataDir);
  if (root === null) throw new QevError('validation', 'Project data folder is not valid.');
  await mkdir(root, { recursive: true });
  const stored: StoredEvidence[] = [];

  for (const draft of options.drafts) {
    const source = await sourceOf(options.artifactsDir, draft);
    const mime = normaliseMime(draft.kind, draft.mime);
    let redactionState: RedactionState;
    let sha: string;
    let sizeBytes: number;
    let storagePath: string;

    const size = (await stat(source)).size;
    if (draft.kind === 'har' || (TEXT_KINDS.has(draft.kind) && size <= MAX_REDACTABLE_TEXT_BYTES)) {
      const raw = await readFile(source, 'utf8');
      let text: string;
      if (draft.kind === 'har') {
        try {
          text = JSON.stringify(redactHar(JSON.parse(raw) as unknown, options.redactor), null, 1);
        } catch {
          text = options.redactor.redactString(raw);
        }
      } else {
        text = options.redactor.redactString(raw);
      }
      const content = Buffer.from(text, 'utf8');
      sha = sha256Of(content);
      sizeBytes = content.length;
      storagePath = storagePathFor(sha, mime);
      redactionState = 'redacted';
      await placeContent(root, storagePath, (tmp) => writeFile(tmp, content));
    } else {
      sha = await sha256OfFile(source);
      sizeBytes = size;
      storagePath = storagePathFor(sha, mime);
      redactionState =
        draft.kind === 'screenshot' || draft.kind === 'video' ? 'not_needed' : 'raw_never_exported';
      await placeContent(root, storagePath, (tmp) => copyFile(source, tmp));
    }

    stored.push({
      kind: draft.kind,
      storagePath,
      sha256: sha,
      sizeBytes,
      mime,
      redactionState,
      retentionClass: retentionClassFor(draft.kind),
      ...(draft.label === undefined ? {} : { label: draft.label }),
    });
    if (options.removeSources !== false) await rm(source, { force: true });
  }
  return stored;
}

/**
 * The absolute path of a stored evidence file, or null if the stored path is unsafe, escapes the
 * project's evidence folder, or is not a regular file. Callers look evidence up by ID and pass the
 * database's paths here; nothing from a URL reaches the file system.
 */
export async function locateEvidence(
  dataDir: string,
  projectDataDir: string,
  storagePath: string,
): Promise<string | null> {
  const root = evidenceRoot(dataDir, projectDataDir);
  if (root === null || !/^evidence[\\/]/.test(storagePath)) return null;
  const path = resolveInside(dirname(root), storagePath);
  if (path === null || !path.startsWith(root + sep)) return null;
  const info = await lstat(path).catch(() => undefined);
  return info?.isFile() === true ? path : null;
}

/** Reads text evidence for display, cut to `maxBytes`. */
export async function readEvidenceText(
  path: string,
  maxBytes: number,
): Promise<{ text: string; truncated: boolean }> {
  const data = await readFile(path);
  const truncated = data.length > maxBytes;
  return { text: data.subarray(0, maxBytes).toString('utf8'), truncated };
}
