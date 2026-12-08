import { EVIDENCE_TEXT_LIMIT, type Evidence, type EvidenceDraft } from '@qevritho/contracts';
import { RunsRepository, type Db } from '@qevritho/database';
import {
  ingestEvidence,
  locateEvidence,
  readEvidenceText,
  VIEWABLE_MIME_TYPES,
} from '@qevritho/evidence';
import { defaultRedactor, QevError, type QevLogger, type Redactor } from '@qevritho/shared';
import type { CoreHandlers } from './handler-types.js';
import type { InternalHandlers } from './vault-handlers.js';

export interface EvidenceHandlerOptions {
  db: Db;
  now: () => number;
  logger: QevLogger;
  /** The app's data folder; undefined in tests that keep the database in memory. */
  dataDir: string | undefined;
}

/** Ingests engine output for a run. The orchestrator (work package 13) calls this after each action. */
export interface EvidenceService {
  ingest(
    runId: string,
    artifactsDir: string,
    drafts: readonly EvidenceDraft[],
    redactor?: Redactor,
    link?: { testResultId?: string; stepResultId?: string },
  ): Promise<Evidence[]>;
}

/** Kinds whose content is binary: shown through `qev-evidence://` (images, video) or not at all. */
const BINARY_KINDS = new Set(['screenshot', 'video', 'trace']);

/**
 * Runs (read-only until work package 13) and their evidence (work package 11). Files are only ever
 * found by evidence id through the database, and the evidence store re-checks that every stored
 * path stays inside the project's evidence folder.
 */
export function createEvidenceHandlers(options: EvidenceHandlerOptions): {
  handlers: CoreHandlers;
  internal: Pick<InternalHandlers, 'evidence.locate'>;
  service: EvidenceService;
} {
  const { db, now, logger, dataDir } = options;
  const runs = new RunsRepository(db, now);

  const requireDataDir = (): string => {
    if (dataDir === undefined) throw new QevError('unavailable', 'No data folder is configured.');
    return dataDir;
  };

  const pathOf = async (evidenceId: string) => {
    const location = runs.locateEvidence(evidenceId);
    const path = await locateEvidence(
      requireDataDir(),
      location.projectDataDir,
      location.storagePath,
    );
    if (path === null) {
      logger.warn({ evidenceId }, 'evidence: stored file is missing or outside its folder');
      throw new QevError('not_found', 'Evidence file not found.');
    }
    return { path, location };
  };

  const handlers: CoreHandlers = {
    'runs.list': ({ projectId }) => Promise.resolve(runs.list(projectId)),
    'runs.get': ({ runId }) => Promise.resolve(runs.get(runId)),
    'evidence.list': ({ runId }) => {
      runs.get(runId); // not_found for an unknown run rather than an empty list
      return Promise.resolve(runs.listEvidence(runId));
    },
    'evidence.readText': async ({ evidenceId }) => {
      const { path, location } = await pathOf(evidenceId);
      if (BINARY_KINDS.has(location.kind)) {
        throw new QevError('validation', 'This evidence is not text.');
      }
      const { text, truncated } = await readEvidenceText(path, EVIDENCE_TEXT_LIMIT);
      return { text, truncated, mime: location.mime };
    },
  };

  const internal: Pick<InternalHandlers, 'evidence.locate'> = {
    'evidence.locate': async ({ evidenceId }) => {
      const { path, location } = await pathOf(evidenceId);
      if (!VIEWABLE_MIME_TYPES.has(location.mime)) {
        throw new QevError('not_found', 'This evidence cannot be shown directly.');
      }
      return { path, mime: location.mime, kind: location.kind };
    },
  };

  const service: EvidenceService = {
    ingest: async (runId, artifactsDir, drafts, redactor = defaultRedactor, link = {}) => {
      const { projectDataDir } = runs.projectDataDirOf(runId);
      const stored = await ingestEvidence({
        dataDir: requireDataDir(),
        projectDataDir,
        artifactsDir,
        drafts,
        redactor,
      });
      return runs.recordEvidence(
        runId,
        stored.map((item) => ({ ...item, ...link })),
      );
    },
  };

  return { handlers, internal, service };
}
