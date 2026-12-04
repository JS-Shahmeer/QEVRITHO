import { RISK_ORDER, type PlatformProfile, type RiskClass } from '@qevritho/contracts';
import { findKeyword, normalizeText, type KeywordCategory } from './keywords.js';

/** The element an action acts on, as the page model (not the AI) describes it. */
export interface ActionElement {
  /** ARIA role: `button`, `link`, `textbox`, … */
  role?: string;
  /** Accessible name or visible text. */
  name?: string;
  /** Link target, as written on the page (relative or absolute). */
  href?: string;
  /** Where the element's form is sent, and how. */
  formAction?: string;
  formMethod?: string;
  /** `type` of an input (`password`, `file`, …). */
  inputType?: string;
  /** Name of the dialog the element is in, e.g. "Delete this item?". */
  context?: string;
}

/** A proposed action in terms the classifier understands. Built by code from the engine call. */
export interface ActionDescription {
  /** Engine capability, e.g. `browser.click`. */
  capability: string;
  /** The engine manifest's safety class for the capability, when known. */
  capabilitySafety?: 'passive' | 'interactive' | 'active' | 'destructive';
  element?: ActionElement;
  /** URL for `browser.navigate`. */
  url?: string;
  /** Key for `browser.press`. */
  key?: string;
  /** True if a fill value is a `{{secret:…}}` reference. The value itself is never given here. */
  usesSecret?: boolean;
  /** A request the action is known to send (from a form or a recorded step). */
  request?: { method: string; url: string };
  /** The page the action happens on, to resolve relative links. */
  pageUrl?: string;
  platformProfile?: PlatformProfile;
}

export interface Classification {
  risk: RiskClass;
  /** Paying, ordering or checking out. Always destructive; never run on production in M1. */
  payment: boolean;
  /** Why, in plain words. Never contains typed values or secrets. */
  reasons: string[];
}

const PASSIVE_CAPABILITIES = new Set([
  'browser.pageModel',
  'browser.screenshot',
  'browser.expect',
  'browser.screencast',
  'browser.trace',
  'browser.hover',
]);

const KNOWN_INTERACTIVE = new Set([
  'browser.navigate',
  'browser.click',
  'browser.press',
  'browser.fill',
  'browser.select',
  'browser.check',
]);

/** Roles whose click only moves around the site (the next page's actions are classified in turn). */
const NAVIGATION_ROLES = new Set(['link', 'tab', 'treeitem']);

const PAYMENT_SEGMENT = /^(checkouts?|payments?|pay|purchase|place[-_]?order)([-_.].*)?$/;
const DESTRUCTIVE_SEGMENT = /^(delete|remove|destroy|cancel|unregister|deactivate)([-_.].*)?$/;
const DESTRUCTIVE_QUERY_VALUE = /^(delete|remove|destroy|cancel)$/;
const SUBMIT_KEYS = new Set(['enter', 'numpadenter']);
const PASSWORD_NAME =
  /password|passwort|contrasena|mot de passe|wachtwoord|senha|sifre|hasło|пароль|كلمة المرور|پاس ورڈ|पासवर्ड|密码|密碼|パスワード|비밀번호/;

class Signals {
  risk: RiskClass = 'safe';
  payment = false;
  readonly reasons: string[] = [];

  raise(risk: RiskClass, reason: string): void {
    if (RISK_ORDER.indexOf(risk) > RISK_ORDER.indexOf(this.risk)) this.risk = risk;
    this.reasons.push(reason);
  }

  pay(reason: string): void {
    this.payment = true;
    this.raise('destructive', reason);
  }

  result(): Classification {
    return { risk: this.risk, payment: this.payment, reasons: this.reasons };
  }
}

function quote(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return `"${oneLine.length > 80 ? `${oneLine.slice(0, 77)}…` : oneLine}"`;
}

function parseUrl(url: string, base: string | undefined): URL | undefined {
  try {
    return base === undefined ? new URL(url) : new URL(url, base);
  } catch {
    return undefined;
  }
}

const RISK_BY_CATEGORY: Record<Exclude<KeywordCategory, 'payment'>, RiskClass> = {
  destructive: 'destructive',
  sensitive: 'sensitive',
  state_changing: 'state_changing',
};

const CATEGORY_WORDS: Record<KeywordCategory, string> = {
  payment: 'payment or ordering words',
  destructive: 'delete or cancel words',
  sensitive: 'send, post or upload words',
  state_changing: 'words that change saved data',
};

function checkWords(
  signals: Signals,
  text: string,
  what: string,
  categories: readonly KeywordCategory[],
): void {
  for (const category of categories) {
    const hit = findKeyword(text, category);
    if (hit === undefined) continue;
    const reason = `${what} ${quote(text)} has ${CATEGORY_WORDS[category]} ("${hit}")`;
    if (category === 'payment') signals.pay(reason);
    else signals.raise(RISK_BY_CATEGORY[category], reason);
  }
}

/** Rules for where a request or link goes, by path and by platform. `sends` is false for plain GETs. */
function checkUrl(
  signals: Signals,
  url: URL,
  sends: boolean,
  what: string,
  profile: PlatformProfile | undefined,
): void {
  const path = url.pathname.toLowerCase();
  const segments = path.split('/').filter((s) => s !== '');
  const shown = `${what} ${url.pathname}`;

  if (segments.some((s) => PAYMENT_SEGMENT.test(s))) {
    if (sends) signals.pay(`${shown} submits to a checkout or payment address`);
    else signals.raise('state_changing', `${shown} opens a checkout or payment page`);
  }
  if (segments.some((s) => DESTRUCTIVE_SEGMENT.test(s))) {
    signals.raise('destructive', `${shown} goes to a delete or cancel address`);
  }
  for (const value of url.searchParams.values()) {
    if (DESTRUCTIVE_QUERY_VALUE.test(value.toLowerCase())) {
      signals.raise('destructive', `${what} asks the site to ${value.toLowerCase()} something`);
      break;
    }
  }

  if (profile === 'shopify' && /^\/cart\/(add|change|update|clear)(\.js)?$/.test(path)) {
    signals.raise('state_changing', `${shown} changes the Shopify cart`);
  }
  if (profile === 'wordpress') {
    if (url.searchParams.has('add-to-cart')) {
      signals.raise('state_changing', `${what} adds to the WooCommerce cart`);
    }
    if (url.searchParams.get('wc-ajax') === 'checkout') {
      signals.pay(`${what} submits the WooCommerce checkout`);
    }
  }
}

function checkMethod(signals: Signals, method: string, what: string): boolean {
  const m = method.toUpperCase();
  if (m === 'DELETE') {
    signals.raise('destructive', `${what} sends an HTTP DELETE`);
    return true;
  }
  if (m === 'POST' || m === 'PUT' || m === 'PATCH') {
    signals.raise('state_changing', `${what} sends an HTTP ${m}`);
    return true;
  }
  return false;
}

/**
 * Decides how risky an action is (AI_AGENT_ARCHITECTURE §7) from rules only: what the engine call
 * does, the words on the element and its dialog (in many languages), where a link, form or request
 * goes, the HTTP method and platform rules. The AI never classifies its own actions, and the result
 * is the highest risk any signal gives.
 */
export function classifyAction(action: ActionDescription): Classification {
  const signals = new Signals();
  const { capability, element, platformProfile: profile } = action;

  if (PASSIVE_CAPABILITIES.has(capability) || action.capabilitySafety === 'passive') {
    return signals.result();
  }
  if (!KNOWN_INTERACTIVE.has(capability)) {
    if (action.capabilitySafety === 'destructive') {
      signals.raise('destructive', `${capability} is marked destructive by its engine`);
    } else if (action.capabilitySafety === 'active' || action.capabilitySafety === undefined) {
      signals.raise('state_changing', `${capability} can change the site`);
    }
  }

  if (capability === 'browser.navigate' && action.url !== undefined) {
    const url = parseUrl(action.url, action.pageUrl);
    if (url !== undefined) checkUrl(signals, url, false, 'The address', profile);
  }

  if (action.request !== undefined) {
    const sends = checkMethod(signals, action.request.method, 'The request');
    const url = parseUrl(action.request.url, action.pageUrl);
    if (url !== undefined) checkUrl(signals, url, sends, 'The request to', profile);
  }

  if (element !== undefined) {
    const role = element.role?.toLowerCase() ?? '';
    const label = role === '' ? 'The element' : `The ${role}`;
    const isNavigation = NAVIGATION_ROLES.has(role);
    const acts =
      capability === 'browser.click' ||
      (capability === 'browser.press' && SUBMIT_KEYS.has((action.key ?? '').toLowerCase())) ||
      !KNOWN_INTERACTIVE.has(capability);

    if (acts && element.name !== undefined && element.name.trim() !== '') {
      if (isNavigation) {
        // A link only opens another page, whose own buttons are classified in turn. Opening a
        // checkout page is not paying, but it starts a checkout, so it is worth asking about.
        const pay = findKeyword(element.name, 'payment');
        if (pay !== undefined) {
          signals.raise(
            'state_changing',
            `${label} ${quote(element.name)} opens a checkout or payment page ("${pay}")`,
          );
        }
        checkWords(signals, element.name, label, ['destructive']);
      } else {
        checkWords(signals, element.name, label, [
          'payment',
          'destructive',
          'sensitive',
          'state_changing',
        ]);
      }
    }
    if (acts && !isNavigation && element.context !== undefined) {
      checkWords(signals, element.context, 'The dialog', ['payment', 'destructive']);
    }
    if (acts && element.href !== undefined) {
      const url = parseUrl(element.href, action.pageUrl);
      if (url !== undefined) checkUrl(signals, url, false, 'The link to', profile);
    }
    if (acts && element.formAction !== undefined) {
      const sends = checkMethod(signals, element.formMethod ?? 'GET', 'The form');
      const url = parseUrl(element.formAction, action.pageUrl);
      if (url !== undefined) checkUrl(signals, url, sends, 'The form to', profile);
    }
    if (capability === 'browser.press' && SUBMIT_KEYS.has((action.key ?? '').toLowerCase())) {
      if (role !== 'searchbox' && role !== 'combobox' && !isNavigation && role !== 'button') {
        signals.raise('state_changing', 'Pressing Enter in a form field can submit the form');
      }
    }
    if (capability === 'browser.check' && role === 'switch') {
      signals.raise('state_changing', `The switch ${quote(element.name ?? '')} may save a setting`);
    }
    const inputType = element.inputType?.toLowerCase();
    if (
      capability === 'browser.fill' &&
      (inputType === 'password' || PASSWORD_NAME.test(normalizeText(element.name ?? '')))
    ) {
      signals.raise('sensitive', 'Types into a password field');
    }
    if (inputType === 'file') signals.raise('sensitive', 'Uploads a file');
  }

  if (capability === 'browser.fill' && action.usesSecret === true) {
    signals.raise('sensitive', 'Enters a saved login or other secret');
  }

  return signals.result();
}
