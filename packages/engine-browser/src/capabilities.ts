import type { CapabilityDef } from '@qevritho/engine-sdk';
import { z } from 'zod';

/**
 * How an action names an element: an element ref from the latest page model (`e12`, or `f3e12` once
 * the page has navigated or the element is in a frame), or a semantic
 * description (role and accessible name, label, or visible text) that scenarios use.
 */
export const Target = z.union([
  z.object({ ref: z.string().regex(/^(f\d{1,6})?e\d{1,6}$/) }).strict(),
  z.object({ role: z.string().min(1).max(40), name: z.string().max(200).optional() }).strict(),
  z.object({ label: z.string().min(1).max(200) }).strict(),
  z.object({ text: z.string().min(1).max(200) }).strict(),
]);
export type Target = z.infer<typeof Target>;

/** A whole value of `{{secret:NAME}}` is resolved inside the worker and never echoed. */
export const SECRET_REF = /^\{\{secret:([A-Za-z0-9_.-]{1,100})\}\}$/;

const def = <N extends string, I extends z.ZodType>(
  c: CapabilityDef<I> & { name: N },
): CapabilityDef<I> & { name: N } => c;

export const BROWSER_CAPABILITIES = [
  def({
    name: 'browser.navigate',
    version: 1,
    safety: 'interactive',
    description:
      'Open a URL in the current tab. Only URLs inside the authorized scope are allowed; returns the final URL, HTTP status and title.',
    input: z.object({ url: z.string().min(1).max(2048) }).strict(),
  }),
  def({
    name: 'browser.pageModel',
    version: 1,
    safety: 'passive',
    description:
      'Describe the current page: URL, title, status, headings, an accessibility snapshot with element refs (e1, e2, …) to use in other actions, and console and network errors since the last action.',
    input: z
      .object({ maxChars: z.number().int().min(1_000).max(200_000).default(40_000) })
      .strict(),
  }),
  def({
    name: 'browser.screenshot',
    version: 1,
    safety: 'passive',
    description: 'Save a screenshot of the viewport, or of the full page, as evidence.',
    input: z
      .object({ fullPage: z.boolean().default(false), label: z.string().max(200).optional() })
      .strict(),
  }),
  def({
    name: 'browser.click',
    version: 1,
    safety: 'interactive',
    description: 'Click an element.',
    input: z.object({ target: Target }).strict(),
  }),
  def({
    name: 'browser.hover',
    version: 1,
    safety: 'interactive',
    description: 'Move the mouse over an element (menus, tooltips).',
    input: z.object({ target: Target }).strict(),
  }),
  def({
    name: 'browser.press',
    version: 1,
    safety: 'interactive',
    description: 'Press a key (e.g. Enter, Escape, Tab), on an element or on the page.',
    input: z.object({ key: z.string().min(1).max(40), target: Target.optional() }).strict(),
  }),
  def({
    name: 'browser.fill',
    version: 1,
    safety: 'interactive',
    description:
      'Type a value into a text field. Use {{secret:NAME}} for passwords and other secrets; the value is filled without ever being shown.',
    input: z.object({ target: Target, value: z.string().max(10_000) }).strict(),
  }),
  def({
    name: 'browser.select',
    version: 1,
    safety: 'interactive',
    description: 'Choose one or more options in a select box, by value or label.',
    input: z
      .object({ target: Target, values: z.array(z.string().max(500)).min(1).max(50) })
      .strict(),
  }),
  def({
    name: 'browser.check',
    version: 1,
    safety: 'interactive',
    description: 'Tick or untick a checkbox or radio button.',
    input: z.object({ target: Target, checked: z.boolean().default(true) }).strict(),
  }),
  def({
    name: 'browser.expect',
    version: 1,
    safety: 'passive',
    description:
      'Check something about the page. A failed check is reported as an application failure, not an engine error.',
    input: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('urlContains'), value: z.string().min(1) }).strict(),
      z.object({ kind: z.literal('titleContains'), value: z.string().min(1) }).strict(),
      z.object({ kind: z.literal('textVisible'), value: z.string().min(1) }).strict(),
      z.object({ kind: z.literal('visible'), target: Target }).strict(),
      z.object({ kind: z.literal('hidden'), target: Target }).strict(),
    ]),
  }),
  def({
    name: 'browser.screencast',
    version: 1,
    safety: 'passive',
    description: 'Start or stop streaming low-rate JPEG frames of the page to the app.',
    input: z
      .object({
        action: z.enum(['start', 'stop']),
        fps: z.number().int().min(1).max(10).default(2),
      })
      .strict(),
  }),
  def({
    name: 'browser.trace',
    version: 1,
    safety: 'passive',
    description: 'Start or stop a Playwright trace; stopping saves the trace file as evidence.',
    input: z
      .object({ action: z.enum(['start', 'stop']), label: z.string().max(200).optional() })
      .strict(),
  }),
] as const;

export type BrowserCapabilityName = (typeof BROWSER_CAPABILITIES)[number]['name'];
export type InputOf<N extends BrowserCapabilityName> = z.output<
  Extract<(typeof BROWSER_CAPABILITIES)[number], { name: N }>['input']
>;
