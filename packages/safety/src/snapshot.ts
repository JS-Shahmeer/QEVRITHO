import type { ActionDescription, ActionElement } from './classifier.js';

/** An element from a page model snapshot, with what the classifier needs to know about it. */
export interface SnapshotElement extends ActionElement {
  ref: string;
  role: string;
}

const LINE = /^(\s*)- ([a-zA-Z]+)(?: "((?:[^"\\]|\\.)*)")?(.*)$/;
const REF = /\[ref=((?:f\d+)?e\d+)\]/;
const URL_LINE = /^(\s*)- \/url: (.+)$/;
const DIALOG_ROLES = new Set(['dialog', 'alertdialog']);

function unquote(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string;
  } catch {
    return raw;
  }
}

/**
 * Reads the elements out of a browser page model snapshot (Playwright's ARIA snapshot):
 * `- button "Place order" [ref=e6]`, with a link's `- /url: …` line and the name of the dialog an
 * element is in. The snapshot comes from the engine, never from the AI.
 */
export function elementsFromSnapshot(snapshot: string): Map<string, SnapshotElement> {
  const elements = new Map<string, SnapshotElement>();
  const stack: { indent: number; element?: SnapshotElement; dialog?: string }[] = [];

  for (const line of snapshot.split('\n')) {
    const url = URL_LINE.exec(line);
    if (url !== null) {
      const indent = url[1]?.length ?? 0;
      const owner = [...stack].reverse().find((s) => s.indent < indent && s.element !== undefined);
      if (owner?.element !== undefined && owner.element.href === undefined) {
        owner.element.href = (url[2] ?? '').trim();
      }
      continue;
    }
    const match = LINE.exec(line);
    if (match === null) continue;
    const indent = match[1]?.length ?? 0;
    const role = (match[2] ?? '').toLowerCase();
    const name = match[3] === undefined ? undefined : unquote(match[3]);
    while (stack.length > 0 && (stack.at(-1)?.indent ?? 0) >= indent) stack.pop();

    const context = [...stack].reverse().find((s) => s.dialog !== undefined)?.dialog;
    const ref = REF.exec(match[4] ?? '')?.[1];
    let element: SnapshotElement | undefined;
    if (ref !== undefined) {
      element = {
        ref,
        role,
        ...(name === undefined ? {} : { name }),
        ...(context === undefined ? {} : { context }),
      };
      elements.set(ref, element);
    }
    stack.push({
      indent,
      ...(element === undefined ? {} : { element }),
      ...(DIALOG_ROLES.has(role) ? { dialog: name ?? '' } : {}),
    });
  }
  return elements;
}

const SECRET_REF = /^\{\{secret:[A-Za-z0-9_.-]{1,100}\}\}$/;

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/**
 * Turns an engine call (`{ capability, input }`) into what the classifier needs, looking element refs
 * up in the latest page model. An element named by role and name, label or text is taken as written.
 * Typed values are never copied: only whether they are a secret reference.
 */
export function describeAction(
  capability: string,
  input: unknown,
  page: { url?: string; elements?: ReadonlyMap<string, SnapshotElement> } = {},
): ActionDescription {
  const fields = record(input);
  const target = record(fields['target']);
  let element: ActionElement | undefined;
  const ref = str(target['ref']);
  if (ref !== undefined) {
    // An unknown ref still gets classified (as an unnamed element), never skipped.
    element = page.elements?.get(ref) ?? {};
  } else if (str(target['role']) !== undefined) {
    const name = str(target['name']);
    element = { role: str(target['role']) ?? '', ...(name === undefined ? {} : { name }) };
  } else if (str(target['label']) !== undefined) {
    element = { name: str(target['label']) ?? '' };
  } else if (str(target['text']) !== undefined) {
    element = { name: str(target['text']) ?? '' };
  }
  const url = str(fields['url']);
  const key = str(fields['key']);
  const value = str(fields['value']);
  return {
    capability,
    ...(element === undefined ? {} : { element }),
    ...(url === undefined ? {} : { url }),
    ...(key === undefined ? {} : { key }),
    ...(value === undefined ? {} : { usesSecret: SECRET_REF.test(value) }),
    ...(page.url === undefined ? {} : { pageUrl: page.url }),
  };
}
