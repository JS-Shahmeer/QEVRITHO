import type { RiskClass } from './common.js';

/** The switches a user sets per environment (stored on its target scope). All off by default. */
export interface SafetyPermissions {
  allowStateChanging: boolean;
  allowSensitive: boolean;
  allowDestructive: boolean;
}

export const STRICT_PERMISSIONS: SafetyPermissions = {
  allowStateChanging: false,
  allowSensitive: false,
  allowDestructive: false,
};

/** What an environment lets the agent do at each risk level. */
export interface EnvironmentPolicy {
  isProduction: boolean;
  /** Highest risk that runs without asking. */
  runWithoutAsking: RiskClass;
  /** Highest risk the user may approve; anything above is blocked. */
  mayAsk: RiskClass;
  /** Payments and checkouts can be approved (false on production until sandbox mode exists). */
  paymentsAllowed: boolean;
}

/**
 * Environment policy (SECURITY_ARCHITECTURE §4.3). Shared by the safety gate and the settings UI so
 * both always describe the same rules.
 *
 * |                   | Production                                         | Other environments     |
 * | ----------------- | -------------------------------------------------- | ---------------------- |
 * | safe              | runs                                               | runs                   |
 * | state-changing    | asks first (runs if "allow state-changing" is on)  | runs                   |
 * | sensitive         | blocked (asks first if "allow sensitive" is on)    | asks (runs if allowed) |
 * | destructive       | blocked (asks first if "allow destructive" is on)  | asks first             |
 * | payment, checkout | always blocked: sandbox mode is not built yet      | asks first             |
 */
export function policyFor(
  isProduction: boolean,
  permissions: SafetyPermissions,
): EnvironmentPolicy {
  if (isProduction) {
    return {
      isProduction,
      runWithoutAsking: permissions.allowStateChanging ? 'state_changing' : 'safe',
      mayAsk: permissions.allowDestructive
        ? 'destructive'
        : permissions.allowSensitive
          ? 'sensitive'
          : 'state_changing',
      paymentsAllowed: false,
    };
  }
  return {
    isProduction,
    runWithoutAsking: permissions.allowSensitive ? 'sensitive' : 'state_changing',
    mayAsk: 'destructive',
    paymentsAllowed: true,
  };
}
