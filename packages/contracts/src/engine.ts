import { z } from 'zod';
import { EvidenceKind } from './finding.js';

/**
 * Testing engine contract types (TESTING_ENGINE_ARCHITECTURE §3).
 * The runtime interfaces (TestEngine, EngineSession) live in `@qevritho/engine-sdk`; this file holds
 * the data shapes that cross process boundaries and are stored in the database.
 */

export const EngineSafetyClass = z.enum(['passive', 'interactive', 'active', 'destructive']);
export type EngineSafetyClass = z.infer<typeof EngineSafetyClass>;

/** Capability name such as `browser.click`: `<engine-area>.<verb>` in lower camel case. */
export const CapabilityName = z.string().regex(/^[a-z][a-z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/);

export const HostKind = z.enum(['local', 'remote-macos', 'ci', 'device-farm']);
export type HostKind = z.infer<typeof HostKind>;

export const EngineManifest = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  version: z.string().regex(/^\d+\.\d+\.\d+/),
  displayName: z.string().min(1),
  capabilities: z
    .array(
      z.object({
        name: CapabilityName,
        version: z.number().int().positive(),
        safety: EngineSafetyClass,
        description: z.string().min(1).max(500),
      }),
    )
    .min(1),
  requirements: z.object({
    os: z.array(z.enum(['win32', 'darwin', 'linux'])).optional(),
    binaries: z
      .array(z.object({ name: z.string().min(1), optional: z.boolean().default(false) }))
      .default([]),
    network: z.enum(['none', 'target', 'internet']),
    hosts: z.array(HostKind).default(['local']),
  }),
  licence: z.object({
    spdx: z.string().min(1),
    distribution: z.enum(['bundled', 'download', 'user-installed']),
  }),
});
export type EngineManifest = z.infer<typeof EngineManifest>;

/** Rule 5 of the spec: every failure is classified. `assertion_failed` means the APPLICATION misbehaved. */
export const EngineErrorKind = z.enum([
  'engine_failure',
  'network_failure',
  'configuration_error',
  'authentication_error',
  'timeout',
  'cancelled',
  'unsupported',
  'out_of_scope',
  'target_not_found',
]);
export type EngineErrorKind = z.infer<typeof EngineErrorKind>;

export const EvidenceDraft = z.object({
  kind: EvidenceKind,
  /** Path inside the run's artifacts directory, written by the worker. */
  localPath: z.string().min(1),
  mime: z.string().min(1),
  label: z.string().max(200).optional(),
});
export type EvidenceDraft = z.infer<typeof EvidenceDraft>;

export const Timings = z.object({
  startedAt: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
});

export const EngineResult = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('ok'),
    data: z.unknown(),
    evidence: z.array(EvidenceDraft),
    timings: Timings,
  }),
  z.object({
    status: z.literal('assertion_failed'),
    data: z.unknown(),
    message: z.string(),
    evidence: z.array(EvidenceDraft),
    timings: Timings,
  }),
  z.object({
    status: z.literal('error'),
    kind: EngineErrorKind,
    message: z.string(),
    retryable: z.boolean(),
    evidence: z.array(EvidenceDraft),
    timings: Timings.optional(),
  }),
]);
export type EngineResult = z.infer<typeof EngineResult>;

export const DetectionReport = z.object({
  engineId: z.string(),
  status: z.enum(['ok', 'missing', 'outdated', 'unsupported', 'error']),
  version: z.string().optional(),
  path: z.string().optional(),
  /** Human-readable remediation shown on the Diagnostics page. */
  remediation: z.string().optional(),
  details: z.record(z.string(), z.unknown()).default({}),
});
export type DetectionReport = z.infer<typeof DetectionReport>;
