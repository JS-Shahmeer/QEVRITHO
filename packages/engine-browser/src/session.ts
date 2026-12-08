import type { EngineResult, EvidenceDraft } from '@qevritho/contracts';
import {
  checkScope,
  EngineError,
  ResultBuilder,
  type EngineAction,
  type EngineContext,
  type EngineSession,
  type SessionConfig,
} from '@qevritho/engine-sdk';
import { newId } from '@qevritho/shared';
import { mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  chromium,
  errors,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type Locator,
  type Page,
} from 'playwright-core';
import { z } from 'zod';
import { SECRET_REF, type InputOf, type Target } from './capabilities.js';
import type { BrowserCandidate } from './detect.js';
import { Collectors, type CollectedIssue } from './collectors.js';

export const BrowserSessionOptions = z
  .object({
    headless: z.boolean().default(true),
    viewport: z
      .object({
        width: z.number().int().min(320).max(3840),
        height: z.number().int().min(320).max(2160),
      })
      .default({ width: 1366, height: 768 }),
    /** Per-action time limit. */
    actionTimeoutMs: z.number().int().min(1_000).max(120_000).default(15_000),
    navigationTimeoutMs: z.number().int().min(1_000).max(180_000).default(45_000),
  })
  .strict();
export type BrowserSessionOptions = z.infer<typeof BrowserSessionOptions>;

/**
 * One isolated browser session (TESTING_ENGINE_ARCHITECTURE §5): its own browser and context (no
 * profile, no stored cookies), permissions denied, downloads refused, scope enforced on every
 * top-level navigation, and collectors on every page.
 */
export class BrowserSession implements EngineSession {
  readonly id = newId();
  readonly #browser: Browser;
  readonly #context: BrowserContext;
  readonly #page: Page;
  readonly #ctx: EngineContext;
  readonly #options: BrowserSessionOptions;
  readonly #collectors: Collectors;
  /** Secret values filled in this session; masked in anything sent back. */
  readonly #secrets = new Set<string>();
  #lastStatus: number | undefined;
  /** The last in-scope page, to return to after a blocked navigation. */
  #lastGoodUrl = 'about:blank';
  /** Top-level navigations blocked so far; an action compares it before and after. */
  #blockedNavigations = 0;
  #blockedAtActionStart = 0;
  #shots = 0;
  #tracing = false;
  #screencast: CDPSession | undefined;
  #closed = false;

  private constructor(
    browser: Browser,
    context: BrowserContext,
    page: Page,
    ctx: EngineContext,
    options: BrowserSessionOptions,
  ) {
    this.#browser = browser;
    this.#context = context;
    this.#page = page;
    this.#ctx = ctx;
    this.#options = options;
    this.#collectors = new Collectors((issue) => {
      ctx.emit({ type: issue.type, data: this.#mask(issue) });
    });
  }

  static async open(
    config: SessionConfig,
    ctx: EngineContext,
    browserChoice: BrowserCandidate,
  ): Promise<BrowserSession> {
    const options = BrowserSessionOptions.parse(config.options ?? {});
    mkdirSync(config.artifactsDir, { recursive: true });
    const browser = await chromium.launch({
      executablePath: browserChoice.executablePath,
      headless: options.headless,
      // The OS sandbox isolates hostile pages; Linux CI and root containers can't provide it.
      chromiumSandbox: process.platform !== 'linux',
      timeout: 60_000,
      args: [
        '--disable-features=Translate,MediaRouter',
        '--no-first-run',
        '--no-default-browser-check',
      ],
    });
    try {
      const context = await browser.newContext({
        viewport: options.viewport,
        acceptDownloads: false,
        permissions: [],
        serviceWorkers: 'block',
        ignoreHTTPSErrors: false,
        locale: 'en-US',
      });
      context.setDefaultTimeout(options.actionTimeoutMs);
      context.setDefaultNavigationTimeout(options.navigationTimeoutMs);
      const page = await context.newPage();
      const session = new BrowserSession(browser, context, page, ctx, options);
      await session.#install();
      return session;
    } catch (error) {
      await browser.close().catch(() => undefined);
      throw error;
    }
  }

  /** Scope interception, collectors, popups and dialogs. */
  async #install(): Promise<void> {
    const ctx = this.#ctx;
    await this.#context.route('**/*', async (route) => {
      const request = route.request();
      // Top level = a page's main frame, including a popup whose frame doesn't exist yet.
      let topLevel = false;
      if (request.isNavigationRequest()) {
        try {
          topLevel = request.frame().parentFrame() === null;
        } catch {
          topLevel = true;
        }
      }
      if (!topLevel) {
        await route.continue();
        return;
      }
      const decision = checkScope(request.url(), ctx.scope);
      if (!decision.allowed) {
        this.#collectors.add({ type: 'blocked', url: request.url(), message: decision.reason });
        this.#blockedNavigations += 1;
        await route.abort('blockedbyclient');
        return;
      }
      // Fetch the page ourselves without following redirects, so every hop of a redirect chain comes
      // back through this check instead of the browser silently following it out of scope.
      let response;
      try {
        response = await route.fetch({ maxRedirects: 0 });
      } catch {
        await route.abort('connectionfailed').catch(() => undefined);
        return;
      }
      // The browser follows a fulfilled redirect without asking this route again, so check the whole
      // chain first (up to 10 hops). The frame-navigation check below is the backstop.
      let hopResponse = response;
      let hopUrl = request.url();
      for (let hops = 0; hops < 10; hops += 1) {
        const location = hopResponse.headers()['location'];
        if (hopResponse.status() < 300 || hopResponse.status() >= 400 || location === undefined)
          break;
        const next = new URL(location, hopUrl).href;
        const hop = checkScope(next, ctx.scope);
        if (!hop.allowed) {
          this.#collectors.add({ type: 'blocked', url: next, message: hop.reason });
          this.#blockedNavigations += 1;
          await route.abort('blockedbyclient');
          return;
        }
        hopUrl = next;
        try {
          hopResponse = await route.fetch({ url: next, method: 'GET', maxRedirects: 0 });
        } catch {
          break;
        }
      }
      await route.fulfill({ response });
    });
    this.#collectors.attach(this.#page);
    this.#page.on('response', (response) => {
      if (response.request().isNavigationRequest() && response.frame() === this.#page.mainFrame()) {
        this.#lastStatus = response.status();
      }
    });
    // A redirect can land outside the scope without a new request reaching the route: leave at once.
    this.#page.on('framenavigated', (frame) => {
      if (frame !== this.#page.mainFrame()) return;
      const url = frame.url();
      // Blank pages and Chromium's own error page (shown after we block a navigation) are fine.
      if (url === 'about:blank' || url.startsWith('chrome-error:')) return;
      const decision = checkScope(url, ctx.scope);
      if (decision.allowed) this.#lastGoodUrl = url;
      if (!decision.allowed) {
        this.#collectors.add({ type: 'blocked', url, message: decision.reason });
        void this.#page.goto('about:blank').catch(() => undefined);
      }
    });
    this.#page.on('dialog', (dialog) => {
      this.#collectors.add({
        type: 'dialog',
        message: `${dialog.type()}: ${dialog.message().slice(0, 300)}`,
      });
      void dialog.dismiss().catch(() => undefined);
    });
    // Milestone 1 keeps to one tab: new windows are recorded and closed.
    this.#context.on('page', (popup) => {
      if (popup === this.#page) return;
      this.#collectors.add({
        type: 'popup',
        url: popup.url(),
        message: 'A new window was closed.',
      });
      void popup.close().catch(() => undefined);
    });
  }

  async execute(action: EngineAction, signal: AbortSignal): Promise<EngineResult> {
    const result = new ResultBuilder();
    if (this.#closed) return result.error('engine_failure', 'The browser session is closed.');
    if (signal.aborted) return result.error('cancelled', 'Cancelled.');
    let onAbort: (() => void) | undefined;
    const aborted = new Promise<EngineResult>((resolve) => {
      onAbort = () => {
        resolve(result.error('cancelled', 'Cancelled.'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      return await Promise.race([this.#run(action, result, signal), aborted]);
    } catch (error) {
      return this.#toError(error, result, signal);
    } finally {
      if (onAbort !== undefined) signal.removeEventListener('abort', onAbort);
    }
  }

  async #run(action: EngineAction, r: ResultBuilder, signal: AbortSignal): Promise<EngineResult> {
    this.#blockedAtActionStart = this.#blockedNavigations;
    const input = action.input;
    switch (action.capability) {
      case 'browser.navigate':
        return this.#navigate(input as InputOf<'browser.navigate'>, r);
      case 'browser.pageModel':
        return r.ok(
          await this.#pageModel((input as InputOf<'browser.pageModel'>).maxChars, signal),
        );
      case 'browser.screenshot': {
        const { fullPage, label } = input as InputOf<'browser.screenshot'>;
        return r.ok({}, [await this.#screenshot(fullPage, label)]);
      }
      case 'browser.click': {
        await this.#locate((input as InputOf<'browser.click'>).target).click();
        return r.ok(await this.#afterAction());
      }
      case 'browser.hover': {
        await this.#locate((input as InputOf<'browser.hover'>).target).hover();
        return r.ok(await this.#afterAction());
      }
      case 'browser.press': {
        const { key, target } = input as InputOf<'browser.press'>;
        if (target === undefined) await this.#page.keyboard.press(key);
        else await this.#locate(target).press(key);
        return r.ok(await this.#afterAction());
      }
      case 'browser.fill': {
        const { target, value } = input as InputOf<'browser.fill'>;
        const secret = SECRET_REF.exec(value);
        const text = secret?.[1] === undefined ? value : await this.#resolveSecret(secret[1]);
        await this.#locate(target).fill(text);
        return r.ok({ filled: true, secret: secret !== null, ...(await this.#afterAction()) });
      }
      case 'browser.select': {
        const { target, values } = input as InputOf<'browser.select'>;
        const selected = await this.#locate(target).selectOption(values);
        return r.ok({ selected, ...(await this.#afterAction()) });
      }
      case 'browser.check': {
        const { target, checked } = input as InputOf<'browser.check'>;
        await this.#locate(target).setChecked(checked);
        return r.ok(await this.#afterAction());
      }
      case 'browser.expect':
        return this.#expect(input as InputOf<'browser.expect'>, r);
      case 'browser.screencast': {
        const { action: what, fps } = input as InputOf<'browser.screencast'>;
        if (what === 'start') await this.#startScreencast(fps);
        else await this.#stopScreencast();
        return r.ok({ screencast: what === 'start' ? 'on' : 'off' });
      }
      case 'browser.trace': {
        const { action: what, label } = input as InputOf<'browser.trace'>;
        if (what === 'start') {
          if (!this.#tracing) {
            await this.#context.tracing.start({
              screenshots: true,
              snapshots: true,
              sources: false,
            });
            this.#tracing = true;
          }
          return r.ok({ tracing: true });
        }
        if (!this.#tracing) return r.error('configuration_error', 'No trace is running.');
        const path = this.#artifact('traces', `${newId()}.zip`);
        await this.#context.tracing.stop({ path });
        this.#tracing = false;
        return r.ok({ tracing: false }, [this.#evidence('trace', path, 'application/zip', label)]);
      }
      default:
        return r.error('unsupported', `Unknown capability ${action.capability}.`);
    }
  }

  async #navigate(input: InputOf<'browser.navigate'>, r: ResultBuilder): Promise<EngineResult> {
    const decision = checkScope(input.url, this.#ctx.scope);
    if (!decision.allowed) {
      this.#collectors.add({ type: 'blocked', url: input.url, message: decision.reason });
      return r.error('out_of_scope', `Not visited: ${decision.reason}.`);
    }
    this.#lastStatus = undefined;
    const leftScope = async () => {
      await this.#returnToScope();
      return r.error('out_of_scope', 'The page redirected outside the authorized scope.');
    };
    let response;
    try {
      response = await this.#page.goto(input.url, { waitUntil: 'load' });
    } catch (error) {
      if (error instanceof Error && error.message.includes('ERR_BLOCKED_BY_CLIENT')) {
        return leftScope();
      }
      throw error;
    }
    const finalUrl = this.#page.url();
    if (!checkScope(finalUrl, this.#ctx.scope).allowed) return leftScope();
    return r.ok({
      url: finalUrl,
      status: response?.status() ?? this.#lastStatus ?? null,
      redirected: finalUrl !== new URL(input.url).href,
      title: this.#maskText(await this.#page.title()),
    });
  }

  async #expect(input: InputOf<'browser.expect'>, r: ResultBuilder): Promise<EngineResult> {
    const timeout = Math.min(this.#options.actionTimeoutMs, 5_000);
    const pass = async (check: () => Promise<boolean>) => {
      const deadline = Date.now() + timeout;
      for (;;) {
        if (await check().catch(() => false)) return true;
        if (Date.now() > deadline) return false;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    };
    let ok: boolean;
    let what: string;
    switch (input.kind) {
      case 'urlContains':
        what = `URL contains "${input.value}"`;
        ok = await pass(() => Promise.resolve(this.#page.url().includes(input.value)));
        break;
      case 'titleContains':
        what = `title contains "${input.value}"`;
        ok = await pass(async () => (await this.#page.title()).includes(input.value));
        break;
      case 'textVisible':
        what = `text "${input.value}" is visible`;
        ok = await pass(() => this.#page.getByText(input.value).first().isVisible());
        break;
      case 'visible':
        what = 'element is visible';
        ok = await pass(() => this.#locate(input.target).isVisible());
        break;
      case 'hidden':
        what = 'element is hidden';
        ok = await pass(async () => !(await this.#locate(input.target).isVisible()));
        break;
    }
    const data = { expectation: what, url: this.#page.url() };
    return ok ? r.ok(data) : r.assertionFailed(`Expected ${what}.`, data);
  }

  #locate(target: Target): Locator {
    if ('ref' in target) return this.#page.locator(`aria-ref=${target.ref}`);
    if ('role' in target) {
      return this.#page
        .getByRole(target.role as Parameters<Page['getByRole']>[0], {
          ...(target.name === undefined ? {} : { name: target.name }),
        })
        .first();
    }
    if ('label' in target) return this.#page.getByLabel(target.label).first();
    return this.#page.getByText(target.text).first();
  }

  /** Lets the page settle after an action and reports where it ended up. */
  async #afterAction(): Promise<{ url: string; blocked?: true }> {
    await this.#page
      .waitForLoadState('domcontentloaded', { timeout: 5_000 })
      .catch(() => undefined);
    // A blocked navigation leaves Chromium's error page: go back to the last in-scope page. Under
    // load the error page can commit after the action returned, so a block counted during this
    // action also waits for it.
    if (this.#blockedNavigations > this.#blockedAtActionStart) {
      await this.#page
        .waitForURL((url) => url.protocol === 'chrome-error:', { timeout: 2_000 })
        .catch(() => undefined);
    }
    if (
      this.#page.url().startsWith('chrome-error:') ||
      this.#blockedNavigations > this.#blockedAtActionStart
    ) {
      await this.#returnToScope();
      return { url: this.#page.url(), blocked: true };
    }
    return { url: this.#page.url() };
  }

  async #returnToScope(): Promise<void> {
    await this.#page.goto(this.#lastGoodUrl, { waitUntil: 'load' }).catch(() => undefined);
  }

  async #resolveSecret(name: string): Promise<string> {
    const value = await this.#ctx.resolveSecret(`secret:${name}`);
    this.#secrets.add(value);
    return value;
  }

  async #pageModel(maxChars: number, signal: AbortSignal) {
    const page = this.#page;
    const snapshot = await page.ariaSnapshot({ mode: 'ai', signal });
    const outline = await page
      .evaluate(() =>
        Array.from(document.querySelectorAll('h1, h2, h3, main, nav, header, footer, form'))
          .slice(0, 60)
          .map((el) => ({
            tag: el.tagName.toLowerCase(),
            text: el.textContent.trim().replace(/\s+/g, ' ').slice(0, 120),
          })),
      )
      .catch(() => []);
    const timing = await page
      .evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0] as
          PerformanceNavigationTiming | undefined;
        return nav === undefined ? null : Math.round(nav.loadEventEnd - nav.startTime);
      })
      .catch(() => null);
    const masked = this.#maskText(snapshot);
    const issues = this.#collectors.drain().map((issue) => this.#mask(issue));
    return {
      url: page.url(),
      title: this.#maskText(await page.title()),
      status: this.#lastStatus ?? null,
      loadMs: timing,
      outline: outline
        .filter((o) => ['h1', 'h2', 'h3'].includes(o.tag))
        .map((o) => ({ level: Number(o.tag[1]), text: this.#maskText(o.text) })),
      landmarks: outline.filter((o) => !['h1', 'h2', 'h3'].includes(o.tag)).map((o) => o.tag),
      snapshot: masked.length > maxChars ? `${masked.slice(0, maxChars)}\n… (truncated)` : masked,
      truncated: masked.length > maxChars,
      issues,
    };
  }

  async #screenshot(fullPage: boolean, label?: string): Promise<EvidenceDraft> {
    this.#shots += 1;
    const path = this.#artifact('screenshots', `${String(this.#shots).padStart(4, '0')}.png`);
    await this.#page.screenshot({ path, fullPage, animations: 'disabled' });
    return this.#evidence('screenshot', path, 'image/png', label);
  }

  async #startScreencast(fps: number): Promise<void> {
    if (this.#screencast !== undefined) return;
    const cdp = await this.#context.newCDPSession(this.#page);
    const minGapMs = 1000 / fps;
    let lastSent = 0;
    cdp.on('Page.screencastFrame', (frame: { data: string; sessionId: number }) => {
      void cdp
        .send('Page.screencastFrameAck', { sessionId: frame.sessionId })
        .catch(() => undefined);
      const now = Date.now();
      if (now - lastSent < minGapMs) return;
      lastSent = now;
      this.#ctx.emit({ type: 'screencast', data: { mime: 'image/jpeg', base64: frame.data } });
    });
    await cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 50,
      maxWidth: 960,
      maxHeight: 600,
    });
    this.#screencast = cdp;
  }

  async #stopScreencast(): Promise<void> {
    const cdp = this.#screencast;
    this.#screencast = undefined;
    if (cdp === undefined) return;
    await cdp.send('Page.stopScreencast').catch(() => undefined);
    await cdp.detach().catch(() => undefined);
  }

  /** A file path inside the run's artifacts folder (never outside it). */
  #artifact(folder: string, name: string): string {
    const dir = join(this.#ctx.artifactsDir, folder);
    mkdirSync(dir, { recursive: true });
    return join(dir, name);
  }

  #evidence(
    kind: EvidenceDraft['kind'],
    path: string,
    mime: string,
    label: string | undefined,
  ): EvidenceDraft {
    return {
      kind,
      localPath: relative(this.#ctx.artifactsDir, path).split('\\').join('/'),
      mime,
      ...(label === undefined ? {} : { label }),
    };
  }

  #maskText(text: string): string {
    let out = text;
    for (const secret of this.#secrets) {
      if (secret.length > 0) out = out.split(secret).join('[secret]');
    }
    return out;
  }

  #mask(issue: CollectedIssue): CollectedIssue {
    return {
      ...issue,
      message: this.#maskText(issue.message),
      ...(issue.url === undefined ? {} : { url: this.#maskText(issue.url) }),
    };
  }

  #toError(error: unknown, r: ResultBuilder, signal: AbortSignal): EngineResult {
    if (signal.aborted) return r.error('cancelled', 'Cancelled.');
    if (error instanceof EngineError) return r.error(error.kind, error.message);
    const message = this.#maskText(
      error instanceof Error ? (error.message.split('\n')[0] ?? '') : '',
    );
    if (/ERR_BLOCKED_BY_CLIENT/.test(message)) {
      return r.error('out_of_scope', 'Blocked: the page tried to leave the authorized scope.');
    }
    if (
      /net::ERR_(NAME_NOT_RESOLVED|CONNECTION_|INTERNET_DISCONNECTED|ADDRESS_|CERT_|SSL_|TIMED_OUT|TUNNEL)/.test(
        message,
      )
    ) {
      return r.error('network_failure', message);
    }
    if (error instanceof errors.TimeoutError) {
      return /locator|waiting for/i.test(message)
        ? r.error('target_not_found', `The element could not be found or used in time. ${message}`)
        : r.error('timeout', message);
    }
    if (/aria-ref|Unknown ref|not found/i.test(message)) {
      return r.error(
        'target_not_found',
        'That element ref is not on the current page. Take a new page model.',
      );
    }
    return r.error('engine_failure', message === '' ? 'The browser action failed.' : message);
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    await this.#stopScreencast();
    if (this.#tracing) await this.#context.tracing.stop().catch(() => undefined);
    await this.#context.close().catch(() => undefined);
    await this.#browser.close().catch(() => undefined);
  }
}
