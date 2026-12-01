import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAllChecks, type WorkspacePackage } from './checks.js';

const WORKSPACE_ROOTS = ['apps', 'packages', 'tools'] as const;

function findRepoRoot(): string {
  return execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
}

function listTrackedFiles(root: string): string[] {
  const output = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' });
  return output.split('\0').filter((file) => file.length > 0);
}

function readManifest(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

function listWorkspacePackages(root: string): WorkspacePackage[] {
  return WORKSPACE_ROOTS.flatMap((workspaceRoot) => {
    const absoluteRoot = join(root, workspaceRoot);
    if (!existsSync(absoluteRoot)) return [];
    return readdirSync(absoluteRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => {
        const absoluteDir = join(absoluteRoot, entry.name);
        return {
          dir: `${workspaceRoot}/${entry.name}`,
          manifest: readManifest(join(absoluteDir, 'package.json')),
          hasReadme: existsSync(join(absoluteDir, 'README.md')),
        };
      });
  });
}

const root = findRepoRoot();
const packages = listWorkspacePackages(root);
const violations = runAllChecks({ packages, trackedFiles: listTrackedFiles(root) });

if (violations.length > 0) {
  for (const v of violations) {
    console.error(`✗ [${v.check}] ${v.subject}: ${v.message}`);
  }
  console.error(`\n${violations.length} repository check violation(s).`);
  process.exitCode = 1;
} else {
  console.log(`✓ Repository checks passed (${packages.length} workspace package(s) checked).`);
}
