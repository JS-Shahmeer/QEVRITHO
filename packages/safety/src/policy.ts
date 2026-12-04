import { riskAtMost, type EnvironmentPolicy, type RiskClass } from '@qevritho/contracts';
import type { Classification } from './classifier.js';

export {
  policyFor,
  STRICT_PERMISSIONS,
  type EnvironmentPolicy,
  type SafetyPermissions,
} from '@qevritho/contracts';

export type Verdict = 'allow' | 'needs_approval' | 'block';

export interface PolicyDecision {
  verdict: Verdict;
  /** Plain-language reason for the verdict, for the timeline, the approval card and the report. */
  reason: string;
}

const RISK_WORDS: Record<RiskClass, string> = {
  safe: 'safe',
  state_changing: 'changes data on the site',
  sensitive: 'sensitive (logs in, sends, posts or uploads)',
  destructive: 'destructive (deletes, cancels or pays)',
};

export function decide(classification: Classification, policy: EnvironmentPolicy): PolicyDecision {
  const { risk } = classification;
  const where = policy.isProduction ? 'on production' : 'on this environment';
  if (classification.payment && !policy.paymentsAllowed) {
    return {
      verdict: 'block',
      reason:
        'Payments and checkouts are never submitted on production. A payment sandbox mode is planned for a later phase.',
    };
  }
  if (riskAtMost(risk, policy.runWithoutAsking)) {
    return {
      verdict: 'allow',
      reason: risk === 'safe' ? 'Safe action.' : `Allowed ${where}: ${RISK_WORDS[risk]}.`,
    };
  }
  if (riskAtMost(risk, policy.mayAsk)) {
    return {
      verdict: 'needs_approval',
      reason: `Needs your approval ${where}: this action ${RISK_WORDS[risk]}.`,
    };
  }
  return {
    verdict: 'block',
    reason: `Blocked ${where}: this action ${RISK_WORDS[risk]}. You can allow such actions in the environment's safety settings.`,
  };
}
