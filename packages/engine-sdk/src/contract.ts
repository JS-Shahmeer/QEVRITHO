import type {
  DetectionReport,
  EngineManifest,
  EngineResult,
  EngineSafetyClass,
  HostKind,
} from '@qevritho/contracts';
import type { z } from 'zod';

/** Where an engine worker runs (TESTING_ENGINE_ARCHITECTURE §2). Milestone 1 has `local` only. */
export interface ExecutionHost {
  kind: HostKind;
  platform: 'win32' | 'darwin' | 'linux';
  /** Machine-local folder for downloaded tools (e.g. `%LOCALAPPDATA%\QEVRITHO\tools`). */
  toolsDir: string;
}

/** The target scope a session must stay inside (from the environment's attested scope). */
export interface ScopePolicy {
  /** Origins (`https://shop.example.com`) the engine may navigate to. */
  allowedOrigins: string[];
  /** Paths on those origins that must never be visited (`/admin` also covers `/admin/…`). */
  excludedPaths: string[];
}

/** One thing an engine can do. `input` is validated before the engine sees it. */
export interface CapabilityDef<I extends z.ZodType = z.ZodType> {
  name: string;
  version: number;
  safety: EngineSafetyClass;
  /** Written for the AI agent: what it does and when to use it. */
  description: string;
  input: I;
}

export interface SessionConfig {
  runId: string;
  /** Run-scoped folder for evidence files. The engine writes nowhere else. */
  artifactsDir: string;
  scope: ScopePolicy;
  /** Engine-specific options (validated by the engine). */
  options?: Record<string, unknown>;
}

/** Something that happened during a session: console output, a failed request, a frame, … */
export interface EngineEvent {
  type: string;
  data: unknown;
}

export interface EngineContext {
  runId: string;
  artifactsDir: string;
  scope: ScopePolicy;
  /** Resolves a `{{secret:NAME}}` reference through the core and main. Never log the value. */
  resolveSecret(ref: string): Promise<string>;
  emit(event: EngineEvent): void;
}

export interface EngineAction {
  capability: string;
  input: unknown;
}

export interface EngineSession {
  readonly id: string;
  /** Runs one action. Never throws for tool failures: they come back as structured results. */
  execute(action: EngineAction, signal: AbortSignal): Promise<EngineResult>;
  close(): Promise<void>;
}

export interface TestEngine {
  readonly manifest: EngineManifest;
  readonly capabilities: readonly CapabilityDef[];
  detect(host: ExecutionHost): Promise<DetectionReport>;
  install?(host: ExecutionHost, signal: AbortSignal): Promise<DetectionReport>;
  openSession(config: SessionConfig, context: EngineContext): Promise<EngineSession>;
}

/** The manifest's capability list, derived from the definitions so the two can't drift. */
export function capabilityManifest(
  capabilities: readonly CapabilityDef[],
): EngineManifest['capabilities'] {
  return capabilities.map(({ name, version, safety, description }) => ({
    name,
    version,
    safety,
    description,
  }));
}
