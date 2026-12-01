# QEVRITHO — Product Specification

Status: **Accepted (approved 2026-12-01)**
Full source text: [`reference/QEVRITHO_MASTER_SPEC.md`](reference/QEVRITHO_MASTER_SPEC.md). This document condenses it, records refinements agreed in Phase 0, and is the reference for scope decisions. Where they differ, this document and [DECISIONS](DECISIONS.md) win over the master spec.

## 1. Product

**QEVRITHO** is a local-first desktop application (Windows first) that acts as an **autonomous AI quality engineer**: it explores applications like a real user, plans and executes real tests through specialized engines, investigates failures, reports evidence-backed findings, and (later) proposes and verifies fixes.

Tagline: *Your Autonomous AI Quality Engineer.* · *Explore. Test. Detect. Fix. Verify.*

Core principle: **AI is the brain; specialized testing engines are the hands.** The AI never claims an operation that an engine did not actually execute.

## 2. Users

Developers, agencies, business owners, professional QA teams and enterprises. The UI offers a simple guided path for non-experts and full control for technical users.

## 3. Product owner decisions (2026-12-01)

| Topic | Decision |
|---|---|
| First AI provider | Anthropic Claude (others follow behind the same interface) |
| Development & target OS | Windows first; macOS/Linux later |
| Visual direction | Dark-first, modern, premium; new palette (see DESIGN_SYSTEM) |
| First milestone | A working AI agent that autonomously tests a real website |
| Existing assets | None; greenfield repository |

## 4. Scope by milestone

### Milestone 1 — First autonomous web test (Phase 1)

The user can: install on Windows → create a project with an authorized URL → add a Claude API key → start an autonomous run → watch the agent explore the real site with Playwright, generate a plan and execute real tests → inspect evidence-backed findings with reproduction steps → export an HTML/PDF report → close and reopen the app with history intact.

### Milestone 2 — MVP (Phase 2, spec §26 complete)

Adds: guided mode with approve/reject/modify, suggested fixes on findings, triage workflow (status, false positive), run comparison (new/still present/resolved), reusable scenario replay without AI, report polish for client handoff, JSON/CSV exports, budget and data-policy settings UI.

### After MVP

Breadth phases (see IMPLEMENTATION_ROADMAP): more providers, journeys and manual mode, cross-browser/responsive/visual, API and accessibility, performance, security, code analysis, fixes and retesting, memory and regression intelligence, mobile, scheduling and integrations, production readiness.

## 5. Non-negotiable product rules

1. **No fake features.** Unimplemented features are hidden or marked "not available yet"; nothing simulates execution.
2. **Evidence or it didn't happen.** Every result and finding links to engine-produced evidence.
3. **Honest reporting.** Passed, failed, blocked, skipped, unsupported and incomplete are always distinguished; budget or scope limits are stated.
4. **Safety by default.** Explicit target authorization, non-destructive defaults, stricter production policy, approvals for risky actions.
5. **Privacy by default.** Local data; explicit control over what is sent to AI providers; secrets never reach the LLM.
6. **Local-first.** No QEVRITHO cloud backend. Internet needs are shown per feature.

## 6. Testing modes

- **Autonomous**: agent explores, plans, executes, investigates and reports within configured autonomy and safety boundaries.
- **Guided**: agent proposes each plan/action; user approves, rejects, modifies, skips or asks for an explanation.
- **Manual**: testers author and execute test cases with expected/actual results and evidence.
- **Replay** (added in Phase 0): re-run saved scenarios deterministically without AI.

## 7. Supported targets (vision → availability)

| Target | First available |
|---|---|
| Public/authenticated websites & web apps (any framework, CMS, e-commerce) | Milestone 1 (Chromium family), cross-browser later |
| Local dev servers (`localhost`) | Milestone 1 |
| REST APIs | API phase |
| Source repositories (local, GitHub) | Code-analysis phase |
| Android apps (APK, emulator, device) | Mobile phase |
| iOS apps | Requires macOS host; remote macOS execution host after Android |
| Databases (read-only validation) | Later phase, explicit authorization |

## 8. Success criteria

- Milestone 1 acceptance criteria in IMPLEMENTATION_ROADMAP met on a clean Windows 11 machine.
- Agent eval harness: ≥ 70% seeded-bug detection, zero confirmed false positives (AI agent §12).
- No orphan processes after stop/cancel; no secrets in logs, evidence or exports (automated tests).
