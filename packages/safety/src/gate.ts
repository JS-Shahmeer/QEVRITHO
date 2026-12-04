import type { PlatformProfile, RiskClass } from '@qevritho/contracts';
import { checkScope, type ScopePolicy } from '@qevritho/engine-sdk';
import type { BudgetMeter } from './budget.js';
import { classifyAction, type ActionDescription } from './classifier.js';
import { decide, policyFor, type SafetyPermissions, type Verdict } from './policy.js';

export interface SafetyGateOptions {
  scope: ScopePolicy;
  isProduction: boolean;
  permissions: SafetyPermissions;
  platformProfile?: PlatformProfile;
  /** When given, an exhausted budget blocks every further action. */
  budget?: BudgetMeter;
}

export interface GateDecision {
  verdict: Verdict;
  risk: RiskClass;
  payment: boolean;
  /** The deciding reason, in plain words. */
  reason: string;
  /** Every signal the classifier found. */
  signals: string[];
  /** Set when the action was stopped by scope or budget rather than by risk. */
  stoppedBy?: 'scope' | 'budget';
}

/**
 * The one check every proposed action goes through before an engine runs it (AI_AGENT_ARCHITECTURE
 * §7): budget, then scope, then risk against the environment's policy. Everything here is code; what
 * the AI says about an action never changes the outcome.
 */
export class SafetyGate {
  readonly #options: SafetyGateOptions;

  constructor(options: SafetyGateOptions) {
    this.#options = options;
  }

  check(action: ActionDescription): GateDecision {
    const exhausted = this.#options.budget?.exhausted();
    if (exhausted !== undefined) {
      return {
        verdict: 'block',
        risk: 'safe',
        payment: false,
        reason: exhausted.message,
        signals: [],
        stoppedBy: 'budget',
      };
    }

    for (const url of this.#urlsOf(action)) {
      const scope = checkScope(url, this.#options.scope);
      if (!scope.allowed) {
        return {
          verdict: 'block',
          risk: 'safe',
          payment: false,
          reason: `Out of scope: ${scope.reason}.`,
          signals: [],
          stoppedBy: 'scope',
        };
      }
    }

    const classification = classifyAction({
      ...action,
      ...(this.#options.platformProfile === undefined
        ? {}
        : { platformProfile: this.#options.platformProfile }),
    });
    const policy = policyFor(this.#options.isProduction, this.#options.permissions);
    const decision = decide(classification, policy);
    return {
      verdict: decision.verdict,
      risk: classification.risk,
      payment: classification.payment,
      reason: decision.reason,
      signals: classification.reasons,
    };
  }

  /** Every absolute address the action would go to: the page it opens, a link, a form, a request. */
  #urlsOf(action: ActionDescription): string[] {
    const raw = [
      action.capability === 'browser.navigate' ? action.url : undefined,
      action.capability === 'browser.click' ? action.element?.href : undefined,
      action.element?.formAction,
      action.request?.url,
    ];
    const urls: string[] = [];
    for (const value of raw) {
      if (value === undefined) continue;
      try {
        urls.push(new URL(value, action.pageUrl).href);
      } catch {
        // Not resolvable: let checkScope reject the raw text.
        urls.push(value);
      }
    }
    return urls;
  }
}
