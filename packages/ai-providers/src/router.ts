import {
  modelSupportsRole,
  type AgentRole,
  type Effort,
  type ModelAssignment,
  type ModelInfo,
} from '@qevritho/contracts';

export interface RouteResult {
  providerId: string;
  modelId: string;
  effort?: Effort;
  /** The role whose assignment was used: the role itself, or `default` as fallback. */
  via: AgentRole;
}

export class NoModelAssignedError extends Error {
  constructor(readonly role: AgentRole) {
    super(`No AI model is assigned to the "${role}" role, and no default model is set.`);
    this.name = 'NoModelAssignedError';
  }
}

/**
 * Maps an agent role to a provider and model (ADR-007). A role without its own assignment uses the
 * `default` one. Known models must support the role's required capabilities.
 */
export function routeRole(
  role: AgentRole,
  assignments: readonly ModelAssignment[],
  knownModels: readonly ModelInfo[] = [],
): RouteResult {
  const own = assignments.find((a) => a.role === role);
  const chosen = own ?? assignments.find((a) => a.role === 'default');
  if (chosen === undefined) throw new NoModelAssignedError(role);
  const model = knownModels.find((m) => m.id === chosen.modelId);
  if (model !== undefined && !modelSupportsRole(model, role)) {
    throw new Error(`${model.displayName} can't be used for the "${role}" role.`);
  }
  return {
    providerId: chosen.providerId,
    modelId: chosen.modelId,
    ...(chosen.effort === undefined ? {} : { effort: chosen.effort }),
    via: own === undefined ? 'default' : role,
  };
}
