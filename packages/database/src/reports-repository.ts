import type { ReportFormat, ReportRecord } from '@qevritho/contracts';
import { newId, QevError } from '@qevritho/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { Db } from './database.js';
import { projects, reports } from './schema.js';

type ReportRow = typeof reports.$inferSelect;

function fileNameOf(path: string): string {
  return path.split(/[\\/]/).at(-1) ?? path;
}

function toRecord(row: ReportRow): ReportRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    // Reports QEVRITHO writes always belong to a run; one whose run was deleted is not listed.
    runId: row.runId ?? '',
    format: row.format as ReportFormat,
    fileName: fileNameOf(row.path),
    createdAt: row.createdAt,
  };
}

/** Generated report files (DATABASE_SCHEMA §2.7). Paths are relative to the project folder. */
export class ReportsRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  /** A new report id, so the caller can name the file before recording it. */
  newId(): string {
    return newId(this.now());
  }

  record(input: {
    id: string;
    projectId: string;
    runId: string;
    format: ReportFormat;
    path: string;
  }): ReportRecord {
    const row = this.db
      .insert(reports)
      .values({ ...input, kind: 'run', createdAt: this.now() })
      .returning()
      .get();
    return toRecord(row);
  }

  list(projectId: string, runId?: string): ReportRecord[] {
    return this.db
      .select()
      .from(reports)
      .where(
        runId === undefined
          ? eq(reports.projectId, projectId)
          : and(eq(reports.projectId, projectId), eq(reports.runId, runId)),
      )
      .orderBy(desc(reports.createdAt), desc(reports.id))
      .all()
      .filter((row) => row.runId !== null)
      .map(toRecord);
  }

  /** The report and its project's folder, for finding the file on disk. */
  locate(reportId: string): { record: ReportRecord; path: string; projectDataDir: string } {
    const row = this.db
      .select({ report: reports, projectDataDir: projects.dataDir })
      .from(reports)
      .innerJoin(projects, eq(projects.id, reports.projectId))
      .where(eq(reports.id, reportId))
      .get();
    if (row === undefined || row.report.runId === null) {
      throw new QevError('not_found', 'Report not found.');
    }
    return {
      record: toRecord(row.report),
      path: row.report.path,
      projectDataDir: row.projectDataDir,
    };
  }
}
