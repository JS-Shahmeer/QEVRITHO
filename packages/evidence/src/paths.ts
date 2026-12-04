import { isAbsolute, relative, resolve, sep } from 'node:path';

/**
 * True for a plain relative path: not absolute, no drive letter or UNC prefix, no `..` segment, no
 * NUL byte. Accepts `/` and `\` as separators because engines on Windows write either.
 */
export function isSafeRelativePath(path: string): boolean {
  if (path.length === 0 || path.length > 1024 || path.includes('\0')) return false;
  if (isAbsolute(path) || /^[a-zA-Z]:/.test(path) || path.startsWith('\\\\')) return false;
  if (path.startsWith('/') || path.startsWith('\\')) return false;
  return !path.split(/[\\/]/).some((segment) => segment === '..');
}

/**
 * Resolves `relativePath` under `root`, or returns null if it is unsafe or would land outside the
 * root (or on the root itself).
 */
export function resolveInside(root: string, relativePath: string): string | null {
  if (!isSafeRelativePath(relativePath)) return null;
  const base = resolve(root);
  const candidate = resolve(base, relativePath.split(/[\\/]/).join(sep));
  const rel = relative(base, candidate);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) {
    return null;
  }
  return candidate;
}

/** `<dataDir>/<projectDataDir>/evidence`, or null if the project folder is not a safe relative path. */
export function evidenceRoot(dataDir: string, projectDataDir: string): string | null {
  const projectDir = resolveInside(dataDir, projectDataDir);
  return projectDir === null ? null : resolve(projectDir, 'evidence');
}
