export interface Violation {
  check: 'package-conventions' | 'path-length' | 'forbidden-file';
  subject: string;
  message: string;
}

export interface WorkspacePackage {
  /** Repo-relative directory, using forward slashes, e.g. `packages/contracts`. */
  dir: string;
  /** Parsed package.json, or `undefined` if it is missing or unreadable. */
  manifest: unknown;
  hasReadme: boolean;
}

export const MAX_REPO_PATH_LENGTH = 150;
export const REQUIRED_SCRIPTS = ['build', 'typecheck', 'test'] as const;

const FORBIDDEN_FILE_PATTERNS: readonly RegExp[] = [
  /(^|\/)\.env(\.[^/]*)?$/,
  /\.pem$/i,
  /\.key$/i,
  /\.pfx$/i,
  /\.p12$/i,
];
const ALLOWED_FORBIDDEN_EXCEPTIONS: readonly RegExp[] = [/(^|\/)\.env\.example$/];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function folderName(dir: string): string {
  const parts = dir.split('/');
  return parts[parts.length - 1] ?? dir;
}

export function checkPackageConventions(pkg: WorkspacePackage): Violation[] {
  const violation = (message: string): Violation => ({
    check: 'package-conventions',
    subject: pkg.dir,
    message,
  });

  if (!isRecord(pkg.manifest)) {
    return [violation('package.json is missing or is not a JSON object')];
  }

  const violations: Violation[] = [];
  const expectedName = `@qevritho/${folderName(pkg.dir)}`;
  if (pkg.manifest['name'] !== expectedName) {
    violations.push(violation(`name must be "${expectedName}"`));
  }
  if (pkg.manifest['private'] !== true) {
    violations.push(violation('"private": true is required'));
  }
  const scripts = pkg.manifest['scripts'];
  for (const script of REQUIRED_SCRIPTS) {
    if (!isRecord(scripts) || typeof scripts[script] !== 'string') {
      violations.push(violation(`missing "${script}" script`));
    }
  }
  if (!pkg.hasReadme) {
    violations.push(violation('README.md is required'));
  }
  return violations;
}

export function checkPathLengths(
  files: readonly string[],
  maxLength = MAX_REPO_PATH_LENGTH,
): Violation[] {
  return files
    .filter((file) => file.length > maxLength)
    .map((file) => ({
      check: 'path-length' as const,
      subject: file,
      message: `path is ${file.length} characters; the limit is ${maxLength} (Windows MAX_PATH guard)`,
    }));
}

export function checkForbiddenFiles(files: readonly string[]): Violation[] {
  return files
    .filter((file) => FORBIDDEN_FILE_PATTERNS.some((pattern) => pattern.test(file)))
    .filter((file) => !ALLOWED_FORBIDDEN_EXCEPTIONS.some((pattern) => pattern.test(file)))
    .map((file) => ({
      check: 'forbidden-file' as const,
      subject: file,
      message: 'secret-like files must never be committed',
    }));
}

export function runAllChecks(input: {
  packages: readonly WorkspacePackage[];
  trackedFiles: readonly string[];
}): Violation[] {
  return [
    ...input.packages.flatMap(checkPackageConventions),
    ...checkPathLengths(input.trackedFiles),
    ...checkForbiddenFiles(input.trackedFiles),
  ];
}
