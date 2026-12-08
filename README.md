# QEVRITHO

**Your Autonomous AI Quality Engineer.** Explore. Test. Detect. Fix. Verify.

QEVRITHO is a local-first desktop application (Windows first) that uses AI to explore applications like a real user, plan and run real tests through specialized engines (Playwright first), investigate failures and report evidence-backed findings.

> **Status: Phase 1 (Milestone 1) built; acceptance on a clean Windows 11 machine pending.** See [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md).

## Development

Requirements: Node.js 22.13+ and pnpm 10 (`corepack enable` installs the pinned version). Windows is the primary platform; Linux is also checked in CI.

```sh
pnpm install
pnpm verify   # format, lint, type-check, test, build, module boundaries, repo conventions
pnpm --filter @qevritho/desktop dev        # run the app with hot reload
pnpm test:e2e                              # end-to-end tests against the built app
pnpm eval                                  # agent eval on the fixture sites (ANTHROPIC_API_KEY for Claude)
pnpm --filter @qevritho/desktop package    # Windows installer, after `pnpm build`
```

## Documentation

| Document                                                           | What it covers                                                                           |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| [Product specification](docs/PRODUCT_SPECIFICATION.md)             | Scope, rules, milestones                                                                 |
| [Decisions & spec review](docs/DECISIONS.md)                       | Weaknesses found in the spec, ADRs                                                       |
| [System architecture](docs/SYSTEM_ARCHITECTURE.md)                 | Process model, monorepo, module dependency map, IPC, Windows notes, macOS/Linux strategy |
| [AI agent architecture](docs/AI_AGENT_ARCHITECTURE.md)             | Agent workflow, oracles, safety, prompt-injection defence, provider layer, eval harness  |
| [Testing engine architecture](docs/TESTING_ENGINE_ARCHITECTURE.md) | Engine contract, capabilities, browser engine, engine roadmap                            |
| [Database schema](docs/DATABASE_SCHEMA.md)                         | Entities, relationships, tables by phase                                                 |
| [Security architecture](docs/SECURITY_ARCHITECTURE.md)             | Threat model and controls                                                                |
| [Design system](docs/DESIGN_SYSTEM.md)                             | Dark-first tokens, typography, layout, M1 screens                                        |
| [Implementation roadmap](docs/IMPLEMENTATION_ROADMAP.md)           | Re-sequenced phases and the detailed Phase 1 plan                                        |
| [Master specification](docs/reference/QEVRITHO_MASTER_SPEC.md)     | Original product brief                                                                   |
