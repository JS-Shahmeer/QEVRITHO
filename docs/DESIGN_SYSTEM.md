# QEVRITHO — Design System (dark-first)

Status: **Accepted (approved 2026-12-01)** · ADR-011

Direction from the product owner: **dark, good-looking, modern**. From the spec: premium, technical, information-rich but calm; no excessive gradients, glows or generic "AI dashboard" styling.

## 1. Principles

1. **Calm surfaces, meaningful color.** Neutral graphite surfaces; color is reserved for state (severity, status, the agent's activity) and the single brand accent.
2. **Density with hierarchy.** Engineers scan tables and timelines; use tight but consistent spacing, strong type hierarchy and monospace for technical data.
3. **Evidence is the hero.** Screenshots, timelines and reproduction steps get generous space; chrome stays out of the way.
4. **Honest states.** Every view has explicit empty, loading, error, *unavailable* and *not implemented* states (spec Rule 1).

## 2. Color tokens (dark theme)

Defined as CSS variables on `:root[data-theme="dark"]` and mapped into Tailwind.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#0B0E14` | App background |
| `--surface-1` | `#11151D` | Sidebar, panels |
| `--surface-2` | `#171C26` | Cards, table rows hover |
| `--surface-3` | `#1E2430` | Popovers, inputs |
| `--border` | `#262D3A` | Hairlines, dividers |
| `--border-strong` | `#354052` | Focused inputs, selected rows |
| `--text` | `#E7EAF0` | Primary text |
| `--text-muted` | `#9AA4B5` | Secondary text |
| `--text-faint` | `#828B9E` | Hints, timestamps (lightened from `#6B7486`, which was 4.1:1 on `--bg`, to pass AA) |
| `--accent` | `#4C8DFF` | Brand accent: primary buttons, links, focus ring |
| `--accent-hover` | `#6AA2FF` | Hover |
| `--accent-subtle` | `#4C8DFF1F` | Selected nav item, accent backgrounds |
| `--accent-contrast` | `#0B0E14` | Text on accent-filled buttons (white on accent is only 3.2:1) |
| `--agent` | `#2EC4B6` | Agent activity: live indicator, current action |
| `--success` | `#3CCB7F` | Passed |
| `--warning` | `#F2B84B` | Warnings, awaiting approval |
| `--danger` | `#F0525F` | Failed, destructive actions |

Severity scale (findings): Critical `#F0525F` · High `#F58A4B` · Medium `#F2B84B` · Low `#4C8DFF` · Info `#8A94A6`. Confidence uses shape + label, not only color: confirmed ●, likely ◐, suspected ○.

All text/background pairs target WCAG 2.2 AA contrast (≥ 4.5:1 for body text); verified by `apps/desktop/src/design-tokens.test.ts`, which reads `tokens.css` and fails CI on any pair below 4.5:1. A light theme follows the same tokens in a later phase.

## 3. Typography

- UI: **Inter** (variable), bundled locally (no network font loading).
- Code / technical values: **JetBrains Mono**, bundled locally.
- Scale: 12 / 13 (default body) / 14 / 16 / 20 / 24 / 30. Weights 400, 500, 600.
- Tabular numbers for metrics and durations.

## 4. Spacing, radius, elevation, motion

- 4 px base grid (4, 8, 12, 16, 24, 32, 48).
- Radius: 6 px controls, 10 px cards, 14 px dialogs.
- Elevation through surface steps and borders, with a single soft shadow for overlays (no glows).
- Motion 120–200 ms, ease-out; respects `prefers-reduced-motion`. The only continuous animation is the agent "live" indicator.

## 5. Layout

- Left sidebar navigation (collapsible), top bar with project/environment switcher, global run status and command palette (Ctrl+K).
- Minimum window 1180×720; layouts adapt up to ultra-wide.
- Milestone 1 navigation: **Dashboard · Projects · AI Agent · Test Runs · Findings · Reports · AI Models · Settings · Diagnostics**. The remaining spec sections (Security Audits, Performance, Mobile, Code Analysis, Visual Regression, Integrations, Memory) appear only when implemented. They are not shown as dead links.

## 6. Key screens in Milestone 1

| Screen | Content |
|---|---|
| Projects | List + create project wizard (URL, environment kind, scope, authorization attestation, optional test login) |
| AI Agent (live run) | Objective, state stepper, plan, current action + engine, screencast, timeline of actions, approvals, findings as they appear, budget meters, Pause / Resume / Stop |
| Test Runs | History table with state, outcome, counts, cost, duration; run detail with scenarios, step results and evidence |
| Findings | Filterable table (severity, confidence, status); detail with reproduction steps, expected/actual, evidence gallery, root cause, suggested fix |
| Reports | Generate/export HTML/PDF/JSON/CSV for a run |
| AI Models | Provider key (write-only), connection test, model per role, usage and cost |
| Diagnostics | OS, app/Node/Electron versions, browsers found, provider status, DB health, disk space, remediation tips |

## 7. Component foundation

Radix primitives (Dialog, DropdownMenu, Tabs, Tooltip, Popover, Toast, ScrollArea, Select, Switch) wrapped in our own styled components under `renderer/src/components/ui`, Lucide icons, TanStack Table for data grids. A visual reference page (`/dev/ui`) in development builds shows every component and state.
