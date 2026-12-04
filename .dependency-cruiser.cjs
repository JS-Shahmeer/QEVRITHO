/**
 * Module boundary rules (SYSTEM_ARCHITECTURE §4). Dependencies only flow downward and
 * `core-service` is the only composition root that knows concrete implementations.
 * Rules for packages that don't exist yet are harmless and activate when they're added.
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular dependencies make modules impossible to reason about or replace.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'packages-never-import-apps',
      severity: 'error',
      from: { path: '^(packages|tools)/' },
      to: { path: '^apps/' },
    },
    {
      name: 'contracts-are-leaf',
      severity: 'error',
      comment: 'contracts holds schemas and types only; it depends on nothing internal.',
      from: { path: '^packages/contracts/' },
      to: { path: '^packages/(?!contracts/)' },
    },
    {
      name: 'renderer-only-contracts',
      severity: 'error',
      comment:
        'The sandboxed renderer may only import contracts (types/schemas), never Node-side packages.',
      from: { path: '^apps/desktop/src/renderer/' },
      to: { path: '^packages/(?!contracts/)' },
    },
    {
      name: 'agent-depends-on-interfaces',
      severity: 'error',
      comment: 'The agent must not know concrete engines, providers or the database (ADR-006/007).',
      from: { path: '^packages/agent/' },
      to: { path: '^packages/(engine-(?!sdk)[^/]+|database|core-service|evidence|reporting)/' },
    },
    {
      name: 'only-core-service-composes',
      severity: 'error',
      from: { path: '^packages/(?!core-service/)' },
      to: { path: '^packages/core-service/' },
    },
    {
      name: 'anthropic-sdk-only-in-adapter',
      severity: 'error',
      comment:
        'ADR-007: only the Claude adapter may import the Anthropic SDK, so no Anthropic type leaks into the rest of the app.',
      from: { path: '^(?!packages/ai-providers/src/anthropic-provider)' },
      to: { path: 'node_modules/@anthropic-ai/' },
    },
    {
      name: 'no-node-builtins-in-renderer',
      severity: 'error',
      from: { path: '^apps/desktop/src/renderer/' },
      to: { dependencyTypes: ['core'] },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    // node_modules stays out, except the Anthropic SDK so its import rule can be checked.
    exclude: { path: '(^|/)(dist|out|coverage)/|node_modules/(?!@anthropic-ai/)' },
    tsPreCompilationDeps: true,
    combinedDependencies: true,
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
  },
};
