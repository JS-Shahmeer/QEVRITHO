import {
  modelSupportsRole,
  type LLMEvent,
  type LLMProvider,
  type ProviderHealth,
  type ProviderKind,
} from '@qevritho/contracts';
import {
  AnthropicProvider,
  catalogEntry,
  CLAUDE_CATALOG,
  connectionProbe,
  DEFAULT_CLAUDE_MODEL,
  routeRole,
  toModelInfo,
  withUsageRecording,
} from '@qevritho/ai-providers';
import {
  AuditRepository,
  ProvidersRepository,
  SecretsRepository,
  type Db,
} from '@qevritho/database';
import { defaultRedactor, QevError, type QevLogger } from '@qevritho/shared';
import type { CoreHandlers } from './handler-types.js';
import type { InternalHandlers } from './vault-handlers.js';

/** Builds a provider for one use with a key main just decrypted. Replaced in tests. */
export type LlmProviderFactory = (kind: ProviderKind, apiKey: string) => LLMProvider;

/**
 * The real providers. `anthropicBaseUrl` points Claude at a stand-in server; the desktop app only
 * honours it in development builds, for end-to-end tests.
 */
export function realProviderFactory(anthropicBaseUrl?: string): LlmProviderFactory {
  return (kind, apiKey) => {
    if (kind !== 'anthropic') {
      throw new QevError('unavailable', 'Only Claude is supported in this version.');
    }
    return new AnthropicProvider({
      apiKey,
      ...(anthropicBaseUrl === undefined ? {} : { baseUrl: anthropicBaseUrl }),
    });
  };
}

export const defaultProviderFactory: LlmProviderFactory = realProviderFactory();

export interface ProviderHandlerOptions {
  db: Db;
  now: () => number;
  logger: QevLogger;
  createProvider?: LlmProviderFactory;
  /** How long a connection test may take. Default 60 s. */
  testTimeoutMs?: number;
}

/**
 * AI providers (work package 9): configuration, role → model assignments, usage totals and the
 * connection test. The API key reaches this process only for the test itself, from main, and is
 * masked in logs while it is held.
 */
export function createProviderHandlers(options: ProviderHandlerOptions): {
  handlers: CoreHandlers;
  internal: Pick<InternalHandlers, 'providers.secretOf' | 'providers.runTest'>;
} {
  const { db, now, logger, createProvider = defaultProviderFactory } = options;
  const repo = new ProvidersRepository(db, now);
  const vault = new SecretsRepository(db, now);
  const audit = new AuditRepository(db, undefined, now);
  const record = (action: string, targetId: string, details: Record<string, unknown> = {}) => {
    audit.append({ actor: 'user', action, targetType: 'ai_provider', targetId, details });
  };

  const handlers: CoreHandlers = {
    'providers.list': () => Promise.resolve(repo.list()),
    'providers.configure': (input) => {
      const { provider, replacedSecretId } = repo.configure(input);
      if (replacedSecretId !== undefined) {
        try {
          vault.revoke(replacedSecretId);
        } catch (error) {
          if (!(error instanceof QevError && error.kind === 'not_found')) throw error;
        }
      }
      if (provider.kind === 'anthropic')
        repo.assignDefaultIfMissing(provider.id, DEFAULT_CLAUDE_MODEL);
      record('provider.configured', provider.id, {
        kind: provider.kind,
        displayName: provider.displayName,
        keyReplaced: replacedSecretId !== undefined,
      });
      return Promise.resolve(provider);
    },
    'providers.models': ({ providerId }) => {
      const provider = repo.get(providerId);
      return Promise.resolve(provider.kind === 'anthropic' ? CLAUDE_CATALOG.map(toModelInfo) : []);
    },
    'providers.assignments': () => Promise.resolve(repo.assignments()),
    'providers.assignModel': (input) => {
      const known = catalogEntry(input.modelId);
      if (known !== undefined && !modelSupportsRole(known, input.role)) {
        throw new QevError(
          'validation',
          `${known.displayName} can't be used for this role: it lacks a required capability.`,
        );
      }
      repo.assign(input);
      record('provider.model_assigned', input.providerId, {
        role: input.role,
        modelId: input.modelId,
        effort: input.effort ?? null,
      });
      return Promise.resolve({ ok: true as const });
    },
    'providers.usage': () => Promise.resolve(repo.usage()),
  };

  const runTest = async (providerId: string, apiKey: string): Promise<ProviderHealth> => {
    const { kind } = repo.secretOf(providerId);
    const unregister = defaultRedactor.addSecret(apiKey);
    const signal = AbortSignal.timeout(options.testTimeoutMs ?? 60_000);
    try {
      const provider = withUsageRecording(
        createProvider(kind, apiKey),
        providerId,
        (call) => repo.recordCall(call),
        now,
      );
      const health = await provider.test(signal);
      if (!health.ok) return health;
      // One tiny real call proves the key can generate (billing, model access) and shows up in
      // usage, so the user sees recording work before any run.
      const modelId = routeModel(
        repo,
        health.models.map((m) => m.id),
      );
      let failure: Extract<LLMEvent, { type: 'error' }> | undefined;
      for await (const event of provider.generate(connectionProbe(), modelId, signal)) {
        if (event.type === 'error') failure = event;
      }
      if (failure !== undefined) {
        return { ok: false, errorKind: failure.kind, message: failure.message };
      }
      return health;
    } finally {
      unregister();
    }
  };

  const internal: Pick<InternalHandlers, 'providers.secretOf' | 'providers.runTest'> = {
    'providers.secretOf': ({ providerId }) => Promise.resolve(repo.secretOf(providerId)),
    'providers.runTest': async ({ providerId, apiKey }) => {
      const health = await runTest(providerId, apiKey);
      record('provider.tested', providerId, {
        ok: health.ok,
        ...(health.ok ? { models: health.models.length } : { errorKind: health.errorKind }),
      });
      if (!health.ok)
        logger.warn({ providerId, errorKind: health.errorKind }, 'provider test failed');
      return health;
    },
  };

  return { handlers, internal };
}

/** The model the default role uses, if the key can use it; otherwise the recommended one. */
function routeModel(repo: ProvidersRepository, available: readonly string[]): string {
  let modelId = DEFAULT_CLAUDE_MODEL;
  try {
    modelId = routeRole('default', repo.assignments()).modelId;
  } catch {
    // Nothing assigned yet: keep the recommended model.
  }
  return available.includes(modelId) || available.length === 0
    ? modelId
    : (available.find((id) => id === DEFAULT_CLAUDE_MODEL) ?? available[0] ?? modelId);
}
