# QEVRITHO — MASTER PRODUCT & DEVELOPMENT PROMPT

## 1. YOUR ROLE

Act as a Principal Software Architect, Senior Full-Stack Engineer, AI Agent Engineer, QA Automation Architect, Application Security Engineer, DevOps Engineer and Product Designer.

You are responsible for architecting and building a production-grade desktop application called **QEVRITHO**.

Do not approach this as a simple website-testing script, a basic automation tool, or a dashboard project.

QEVRITHO is intended to become a comprehensive AI-powered autonomous software testing and quality engineering platform.

You must think like an experienced engineering team building a serious commercial software product.

Your responsibilities:

- Design a scalable architecture.
- Build a modular, maintainable codebase.
- Integrate actual testing engines.
- Develop an intelligent AI orchestration system.
- Implement real browser, API, mobile, security and performance testing.
- Build reliable evidence collection and reporting.
- Support AI-assisted debugging and controlled code modifications.
- Maintain persistent project-specific memory.
- Ensure the application works locally without requiring a QEVRITHO-hosted backend.
- Document every module and implementation decision.
- Test every implemented feature.

**Critical rule:** Never pretend that a feature works when it is only a UI mockup, placeholder, simulation or incomplete integration.

If something is not implemented, clearly identify it as not implemented.

---

# 2. PRODUCT IDENTITY

Product name: QEVRITHO

Product category:

AI-Powered Autonomous Software Testing & Quality Engineering Platform.

Brand positioning:

QEVRITHO is an intelligent software quality platform that explores applications like a real human user, understands how they work, executes complex workflows, identifies defects, investigates their causes, proposes fixes and verifies improvements.

Suggested tagline:

"Your Autonomous AI Quality Engineer."

Alternative positioning:

"Explore. Test. Detect. Fix. Verify."

The brand must feel:

- Premium.
- Modern.
- Technically advanced.
- Professional.
- Enterprise-ready.
- Trustworthy.
- Suitable for developers, agencies, businesses and professional QA teams.

Do not make the product look like a generic AI chatbot or a basic test automation dashboard.

---

# 3. PRODUCT VISION

Build one desktop application that can test and analyze:

1. Websites.
2. Web applications.
3. E-commerce stores.
4. Shopify stores.
5. WordPress websites.
6. Wix websites.
7. Custom CMS platforms.
8. React applications.
9. Next.js applications.
10. Angular applications.
11. Vue applications.
12. Node.js applications.
13. APIs and backend services.
14. Android applications.
15. iOS applications.
16. React Native applications.
17. Flutter applications.
18. Other supported mobile application builds.
19. Source code repositories.
20. Databases and application integrations.

The user should be able to connect an application using different methods:

- Enter a public website URL.
- Enter a URL and provide authorized login credentials.
- Connect a local development website.
- Connect a staging or production environment.
- Connect through supported CMS or ecommerce integrations.
- Connect through APIs.
- Upload an APK.
- Upload an IPA.
- Connect an Android emulator or physical Android device.
- Connect supported iOS simulators or physical iOS devices.
- Connect a GitHub repository.
- Upload or select a source code project.
- Configure database connections where appropriate.

The system should intelligently select the correct testing methods based on the project.

---

# 4. CORE PRODUCT PHILOSOPHY

The most important architectural principle:

**AI IS THE BRAIN. SPECIALIZED TESTING ENGINES ARE THE HANDS.**

Do not build a system in which an LLM simply invents test results.

The AI should:

- Understand the project.
- Understand user requirements.
- Explore the application.
- Build a map of application functionality.
- Identify possible user journeys.
- Plan appropriate tests.
- Select the correct testing engines.
- Execute tests using controlled tools.
- Observe actual results.
- Investigate failures.
- Determine likely root causes.
- Recommend or implement approved fixes.
- Retest modified functionality.
- Save useful findings into project memory.

Specialized tools must execute the actual tests.

Examples:

- Playwright for browser testing.
- Appium and Maestro for mobile automation.
- OWASP ZAP for web security testing.
- Semgrep for static code analysis.
- Lighthouse for web performance.
- k6 for load testing.
- axe-core for accessibility.
- MobSF for mobile application security analysis.
- OSV-Scanner for dependency vulnerability analysis.

The AI must never claim it performed an operation unless the corresponding engine actually executed it and returned verifiable results.

---

# 5. TARGET AUDIENCE

Design the application for all of the following:

### Developers
- Test their own applications.
- Identify bugs.
- Analyze source code.
- Debug application failures.
- Detect security issues.
- Verify code changes.

### Development agencies
- Test multiple client projects.
- Manage different environments.
- Generate professional QA reports.
- Maintain reusable testing scenarios.
- Compare results across releases.

### Business owners
- Test websites without requiring advanced QA knowledge.
- Verify forms, checkout processes and business workflows.
- Identify broken functionality.
- Understand issues through simple explanations.

### Professional QA teams
- Execute guided and manual testing.
- Run autonomous testing.
- Create regression suites.
- Maintain test histories.
- Perform structured security and quality audits.

### Enterprises
- Manage multiple projects.
- Maintain test environments.
- Run scheduled testing.
- Track historical quality.
- Integrate development workflows.

The user interface should provide both a simple experience for beginners and advanced controls for technical users.

---

# 6. APPLICATION DELIVERY MODEL

Initial delivery:

**Local Windows desktop application.**

Do not build the first release as a SaaS platform.

Target operating system priority:

1. Windows.
2. macOS.
3. Linux.

The application must perform its primary testing operations locally.

Requirements:

- No mandatory QEVRITHO cloud backend.
- Local project storage.
- Local test execution.
- Local evidence storage.
- Local reports.
- Local configuration.
- Local project memory.
- Configurable external AI providers.
- Optional local AI model support.

Some capabilities will require internet access, such as external AI APIs, remote websites, package downloads and external integrations.

The application must clearly distinguish between:

- Fully local operations.
- Operations requiring an internet connection.
- Operations requiring an external AI provider.
- Operations requiring a specific operating system or device.

Do not claim that every feature works offline.

---

# 7. RECOMMENDED TECHNOLOGY STACK

Use the following stack unless there is a compelling technical reason to change something. Document and justify any changes before implementation.

## Desktop

- Electron.
- React.
- TypeScript.
- Node.js.
- Vite.
- Electron Builder.

## Frontend

- React.
- TypeScript.
- Tailwind CSS.
- Radix UI.
- Lucide React.
- Zustand for application state.
- React Router or an appropriate routing solution.
- TanStack Query where useful.
- Zod for validation.

## Backend / Desktop Main Process

- Node.js.
- TypeScript.
- Electron main process.
- Secure IPC architecture.
- Modular service layer.
- Background job execution.
- Worker processes for intensive operations where appropriate.

## Local Database

- SQLite.
- Prisma or Drizzle ORM.
- Database migrations.
- Proper relationships and indexes.

Choose either Prisma or Drizzle after evaluating the application requirements. Do not mix ORM approaches unnecessarily.

## AI Providers

Create a provider-independent architecture supporting:

- Anthropic Claude.
- OpenAI GPT.
- Google Gemini.
- Local models through supported local inference runtimes.

The user must be able to configure API keys and select their preferred model.

Never hardcode API keys.

Never require a single AI provider for the entire application.

## Testing Engines

### Browser
- Playwright.
- Chromium.
- Firefox.
- WebKit.

### Mobile
- Appium.
- Maestro.
- Android Debug Bridge.
- Android emulators.
- Physical Android devices.
- iOS simulator/device tooling where supported.

### Security
- OWASP ZAP.
- Semgrep.
- MobSF.
- OSV-Scanner.

### Performance
- Lighthouse.
- k6.

### Accessibility
- axe-core.

### API
- Playwright API testing or a dedicated HTTP execution layer.

### Visual Testing
- Playwright screenshots.
- Image comparison engine.
- Visual regression detection.

Do not assume every third-party tool is installed. Build a dependency detection and installation/configuration system.

---

# 8. HIGH-LEVEL SYSTEM ARCHITECTURE

Build QEVRITHO as a modular desktop application.

Suggested structure:

qevritho/
│
├── apps/
│   └── desktop/
│       ├── electron/
│       │   ├── main/
│       │   ├── preload/
│       │   └── ipc/
│       │
│       └── renderer/
│           ├── src/
│           │   ├── app/
│           │   ├── components/
│           │   ├── layouts/
│           │   ├── pages/
│           │   ├── features/
│           │   ├── hooks/
│           │   ├── stores/
│           │   ├── services/
│           │   └── styles/
│           └── public/
│
├── packages/
│   ├── shared/
│   ├── database/
│   ├── ai-orchestrator/
│   ├── ai-providers/
│   ├── agent-memory/
│   ├── agent-tools/
│   ├── test-planner/
│   ├── test-executor/
│   ├── browser-engine/
│   ├── mobile-engine/
│   ├── api-engine/
│   ├── security-engine/
│   ├── performance-engine/
│   ├── accessibility-engine/
│   ├── visual-engine/
│   ├── code-analyzer/
│   ├── database-validator/
│   ├── integration-manager/
│   ├── evidence-collector/
│   ├── reporting/
│   ├── project-manager/
│   ├── environment-manager/
│   ├── scheduler/
│   ├── notification-manager/
│   └── system-diagnostics/
│
├── database/
├── tests/
├── scripts/
├── docs/
├── config/
└── README.md

This is a suggested architecture, not permission to create empty packages for every feature.

Create modules when they are needed and implement them properly.

Each module should have:

- A clear responsibility.
- Defined interfaces.
- Validated inputs.
- Structured outputs.
- Error handling.
- Logging.
- Unit tests.
- Integration tests where applicable.
- Documentation.

Avoid circular dependencies and unnecessary abstractions.

---

# 9. THE CENTRAL AI AGENT

This is the most important part of QEVRITHO.

Build an autonomous QA agent capable of exploring applications like a human tester.

The agent must follow this lifecycle:

1. UNDERSTAND
2. PLAN
3. EXPLORE
4. EXECUTE
5. OBSERVE
6. INVESTIGATE
7. VERIFY
8. FIX
9. RETEST
10. REMEMBER

## 9.1 Understand

The agent should understand:

- Project type.
- Website structure.
- Application functionality.
- Available routes.
- Authentication.
- User roles.
- Important workflows.
- Available source code.
- Available integrations.
- Configured test environments.
- User-defined requirements.

Ask the user for missing business requirements when needed.

Do not invent expected business behavior.

## 9.2 Explore

The agent should explore the application using actual browser or device automation.

Examples:

- Open pages.
- Navigate menus.
- Inspect buttons.
- Discover forms.
- Identify links.
- Explore navigation.
- Discover filters.
- Inspect product pages.
- Test search functionality.
- Identify user journeys.
- Detect inaccessible pages.
- Explore authenticated areas when authorized.

The agent should build a structured application map.

## 9.3 Plan

Create a testing plan based on the project.

For example, an ecommerce application may require:

- Homepage.
- Navigation.
- Product discovery.
- Product detail pages.
- Search.
- Filters.
- Cart.
- Checkout.
- Authentication.
- Registration.
- Account management.
- Order history.
- Contact forms.
- Mobile responsiveness.
- Accessibility.
- Performance.
- Security.

Allow the user to review or modify the plan.

## 9.4 Execute

The AI should select the appropriate testing engine.

Examples:

- Browser workflow → Playwright.
- API endpoint → API engine.
- Mobile workflow → Mobile engine.
- Accessibility → axe-core.
- Performance → Lighthouse or k6.
- Static code vulnerabilities → Semgrep.
- Web security → OWASP ZAP.
- Dependency vulnerabilities → OSV-Scanner.

The agent should execute tests and collect actual output.

## 9.5 Observe

Capture:

- Screenshots.
- Videos.
- Browser console.
- Network requests.
- HTTP responses.
- DOM snapshots where appropriate.
- Execution logs.
- Stack traces.
- Device logs.
- Performance measurements.
- API responses.
- Test timings.

## 9.6 Investigate

When a test fails:

- Reproduce the issue.
- Determine whether it is consistent.
- Inspect available evidence.
- Analyze relevant code where authorized.
- Check network and console errors.
- Identify potential root causes.
- Estimate severity and confidence.
- Distinguish an actual defect from an environmental failure or transient issue.

Do not classify every failed test as an application bug.

## 9.7 Fix

The AI should be capable of:

- Explaining the problem.
- Suggesting code changes.
- Showing the affected files.
- Generating a patch.
- Applying an approved patch.
- Creating a backup or checkpoint.
- Recording the changes.
- Reverting changes when required.

## 9.8 Retest

After applying a fix:

- Rerun the original failed test.
- Run relevant regression tests.
- Compare results.
- Confirm whether the issue is resolved.
- Report any remaining problems.

## 9.9 Remember

Save relevant project-specific information to persistent memory.

Examples:

- Application structure.
- Authentication workflow.
- Important routes.
- Known business rules.
- Reusable scenarios.
- Previously identified defects.
- Previous fixes.
- Test history.
- Environment-specific behavior.
- User preferences.

The memory system must not blindly trust old findings. Verify important information against the current project state.

---

# 10. TESTING MODES

Provide three testing modes.

## Mode A: Autonomous

The agent independently explores, plans and executes approved tests.

It should:

- Discover workflows.
- Generate scenarios.
- Execute tests.
- Investigate failures.
- Collect evidence.
- Generate reports.
- Recommend fixes.
- Retest when authorized.

The user must be able to configure autonomy and safety boundaries.

## Mode B: Guided

The AI suggests the next action.

The user can:

- Approve.
- Reject.
- Modify.
- Skip.
- Request an explanation.

## Mode C: Manual

Professional testers can create and execute tests themselves.

Provide:

- Manual test cases.
- Step-by-step execution.
- Expected results.
- Actual results.
- Pass/fail status.
- Evidence attachments.
- Notes.
- Severity.
- Test history.

---

# 11. TESTING MODULES

Implement these as independent, integrated modules.

## MODULE 1 — Functional Testing

Test:

- Buttons.
- Links.
- Navigation.
- Forms.
- Validation.
- Authentication.
- Registration.
- Password reset.
- Search.
- Filters.
- Sorting.
- Pagination.
- Uploads.
- Downloads.
- User settings.
- CRUD workflows.
- Session handling.
- Error handling.

## MODULE 2 — Real User Journey Testing

Simulate actual user journeys.

Examples:

- Visitor → Registration → Login → Dashboard.
- Visitor → Product → Cart → Checkout.
- User → Search → Filter → Purchase.
- Admin → Create → Edit → Delete.
- Customer → Account → Order History.

The system must understand multi-step journeys rather than testing isolated elements only.

## MODULE 3 — UI, UX AND VISUAL TESTING

Test:

- Broken layouts.
- Overflow.
- Misalignment.
- Responsive behavior.
- Missing images.
- Broken icons.
- Font inconsistencies.
- Color contrast.
- Visual regressions.
- Overlapping elements.
- Inconsistent components.
- Unexpected spacing.
- Broken interactive states.

Support screenshot comparison between test runs.

## MODULE 4 — BROWSER COMPATIBILITY

Support:

- Chromium.
- Firefox.
- WebKit.

Test:

- Rendering.
- Navigation.
- Forms.
- Interactive behavior.
- Responsive layouts.
- Browser-specific issues.

Provide configurable viewport sizes and test configurations.

## MODULE 5 — RESPONSIVE TESTING

Test common:

- Desktop resolutions.
- Laptop resolutions.
- Tablet resolutions.
- Mobile resolutions.

Allow custom viewport configuration.

## MODULE 6 — API TESTING

Test:

- REST APIs.
- HTTP methods.
- Status codes.
- Headers.
- Authentication.
- Authorization.
- Request validation.
- Response validation.
- Error responses.
- Response times.
- Rate limits where authorized.
- API integrations.

Provide collections and reusable API test scenarios.

## MODULE 7 — SECURITY TESTING

Professional security auditing.

Cover:

- OWASP Top 10.
- Injection risks.
- Cross-site scripting.
- Authentication weaknesses.
- Authorization issues.
- Broken access control.
- Insecure configurations.
- Exposed secrets.
- Sensitive data exposure.
- Session weaknesses.
- API security.
- Business logic weaknesses.
- Dependency vulnerabilities.
- Source code vulnerabilities.
- Mobile application security.

Use appropriate engines and report their actual findings.

Support passive scans by default.

Require explicit approval for intrusive or potentially destructive tests.

## MODULE 8 — PERFORMANCE TESTING

Test:

- Page load times.
- Core Web Vitals.
- Resource loading.
- JavaScript performance.
- Image optimization.
- Network requests.
- Backend response times.
- API latency.
- Load behavior.
- Resource usage where measurable.

Use Lighthouse and k6 where appropriate.

Do not perform high-volume load testing against production without explicit authorization.

## MODULE 9 — ACCESSIBILITY TESTING

Test:

- WCAG-related accessibility issues.
- Keyboard navigation.
- Accessible names.
- Form labels.
- Color contrast.
- ARIA usage.
- Focus management.
- Screen reader-related markup.
- Semantic HTML.

Use axe-core and additional checks where appropriate.

Clearly distinguish automated accessibility findings from manual review requirements.

## MODULE 10 — DATABASE AND DATA VALIDATION

Where authorized database access exists, test:

- Data integrity.
- Relationships.
- Missing records.
- Unexpected records.
- Duplicate records.
- Constraint violations.
- API/database consistency.
- Data validation rules.
- Transaction-related behavior.

Support configured databases through appropriate adapters.

Do not expose database credentials in logs or reports.

Do not modify production data during ordinary tests.

## MODULE 11 — MOBILE APPLICATION TESTING

Support:

- Android.
- iOS where the execution environment permits.
- React Native.
- Flutter.
- Native applications.

Test:

- Navigation.
- Gestures.
- Taps.
- Swipes.
- Scrolling.
- Forms.
- Authentication.
- App lifecycle.
- Permissions.
- Notifications.
- Deep links.
- Screen rotation.
- UI responsiveness.
- Device compatibility.
- Performance.
- Accessibility.
- Network behavior.

Support APK and IPA uploads.

Important platform limitation:

Windows-first development can support Android emulators and physical Android devices.

iOS simulator and native iOS automation generally require macOS and Xcode. Design an extensible remote macOS execution architecture for future iOS support.

Never claim native iOS testing is available locally on Windows when the required Apple environment is absent.

## MODULE 12 — SOURCE CODE ANALYSIS

When source code is available, analyze:

- Project structure.
- Framework.
- Dependencies.
- Vulnerable packages.
- Potential security problems.
- Problematic code.
- Error handling.
- Performance concerns.
- Duplicated logic.
- Type safety.
- Maintainability.
- Test coverage.
- Potential runtime failures.

Support GitHub integration and local repository analysis.

Use actual static analysis engines where possible.

## MODULE 13 — VISUAL REGRESSION

Maintain screenshot baselines.

Compare:

- Previous release.
- Current release.
- Different browsers.
- Different viewports.
- Different environments.

Identify changed regions and distinguish expected visual updates from unexpected regressions.

Allow users to approve new baselines.

## MODULE 14 — REGRESSION TESTING

After code or configuration changes:

- Identify affected tests.
- Run related scenarios.
- Compare against previous runs.
- Detect newly introduced defects.
- Detect resolved defects.
- Maintain regression history.

---

# 12. AI PROVIDER MANAGEMENT

Create a dedicated AI provider management module.

Support:

- Anthropic Claude.
- OpenAI GPT.
- Google Gemini.
- Local AI models.

Requirements:

- Provider configuration.
- Secure API key storage.
- Model selection.
- Model-specific settings.
- Connection testing.
- Provider availability.
- Usage and token tracking where available.
- Request history.
- Error handling.
- Timeout handling.
- Retry policies.
- Provider fallback when configured.
- Model selection per task.

Allow users to choose different models for:

- Application exploration.
- Test planning.
- Code analysis.
- Security investigation.
- Bug explanation.
- Fix generation.
- Reporting.

Keep the orchestration layer independent from individual providers.

Never assume all providers support identical features or tool-calling behavior.

---

# 13. AI PROJECT MEMORY

Build persistent memory for each project.

Memory categories:

1. Project information.
2. Application structure.
3. Routes and pages.
4. Authentication workflows.
5. Business rules.
6. User journeys.
7. Test scenarios.
8. Previous test results.
9. Identified defects.
10. Applied fixes.
11. Environment details.
12. User preferences.

Requirements:

- Project-specific isolation.
- Persistent local storage.
- Memory search.
- Memory updates.
- Memory history.
- Memory inspection.
- Memory correction.
- Memory deletion.
- Reusable scenarios.
- Historical comparison.

Do not mix information between unrelated projects.

Do not store credentials or secrets in ordinary AI memory.

Allow users to inspect what the AI remembers.

---

# 14. PROJECT AND ENVIRONMENT MANAGEMENT

Support multiple projects.

Each project should have:

- Project name.
- Description.
- Project type.
- Website URL.
- Local source directory.
- Framework.
- Environment configurations.
- Credentials references.
- Connected integrations.
- Test history.
- Test scenarios.
- Reports.
- Evidence.
- Project memory.

Support environments:

- Development.
- Staging.
- Production.
- Custom environments.

Allow users to compare environments.

Support scheduled tests and recurring regression testing.

Production testing must follow stricter safety defaults.

---

# 15. AUTOMATED FIXING SYSTEM

Implement three levels.

### Level 1: Suggest Fixes

The AI explains the issue and provides suggested code.

### Level 2: Approval-Based Fixes

The AI prepares changes.

The user reviews and approves before application.

### Level 3: Autonomous Fixes

The AI can apply approved categories of changes automatically within user-configured boundaries.

Mandatory safeguards:

- Create backups or version-control checkpoints.
- Show affected files.
- Show proposed changes.
- Record modifications.
- Support rollback.
- Retest changes.
- Report the outcome.

Do not silently modify files.

Do not modify unrelated code.

Never allow an autonomous agent unrestricted access to the user's machine.

---

# 16. EXECUTION AND TOOL MANAGEMENT

Create a centralized execution layer.

The AI should be able to select appropriate tools through defined interfaces.

Examples:

- Browser automation.
- API requests.
- Mobile device automation.
- Terminal commands.
- Source code analysis.
- Database queries.
- Security scanners.
- Performance tools.

Security requirements:

- Tool allowlists.
- Scoped working directories.
- Command validation.
- Execution timeouts.
- Output limits.
- Process management.
- Cancellation.
- Permission checks.
- Structured logs.
- Approval for sensitive operations.

Do not give the LLM unrestricted shell access.

Treat website content, source files, terminal output and external tool results as untrusted input. They must never override system instructions or grant additional permissions.

---

# 17. EVIDENCE COLLECTION

Every test should produce structured evidence when applicable.

Evidence types:

- Screenshots.
- Videos.
- Logs.
- Console errors.
- Network errors.
- Stack traces.
- API requests and responses.
- Performance metrics.
- Accessibility findings.
- Security scanner output.
- Device logs.
- Code references.

Store evidence against:

- Project.
- Environment.
- Test run.
- Test case.
- Finding.

Provide a useful evidence viewer.

Do not collect or expose passwords, access tokens, session cookies, private keys or other secrets in evidence.

Redact sensitive data before saving or exporting evidence.

---

# 18. BUG REPORTING AND REPORT GENERATION

Each finding should contain:

- Finding title.
- Unique ID.
- Severity.
- Category.
- Description.
- Affected component.
- Environment.
- Browser/device.
- Reproduction steps.
- Expected result.
- Actual result.
- Screenshots.
- Video where available.
- Relevant logs.
- Stack trace where available.
- Source code reference where available.
- Root cause analysis.
- Suggested fix.
- Confidence level.
- Verification status.

Severity levels:

- Critical.
- High.
- Medium.
- Low.
- Informational.

Confidence levels should distinguish confirmed defects from suspected issues.

Provide reports in:

- PDF.
- HTML.
- JSON.
- CSV where appropriate.

Reports should be professional and suitable for client handoff.

Include project information, testing scope, execution date, summary, findings, evidence and limitations.

Never report unexecuted tests as completed tests.

Clearly identify skipped, blocked, failed and unsupported tests.

---

# 19. INTEGRATIONS

Design an extensible integration architecture.

Initial integration priorities:

- GitHub.
- Shopify.
- WordPress.
- Wix.
- Local repositories.
- REST APIs.

Future integration possibilities:

- GitLab.
- Bitbucket.
- Jira.
- Linear.
- Slack.
- CI/CD systems.
- Additional CMS and ecommerce platforms.

Integrations should use authorized API access and secure credential handling.

Provide a plugin-style architecture for future extensions.

Do not build fake integrations that only display a connected status.

---

# 20. USER INTERFACE AND PRODUCT EXPERIENCE

QEVRITHO must look like a premium desktop engineering application.

Design direction:

- Modern.
- Minimal.
- Professional.
- Information-rich without being cluttered.
- Clear navigation.
- Consistent spacing.
- Excellent typography.
- Strong visual hierarchy.
- Subtle animations.
- Responsive desktop layouts.
- Light and dark themes.

Avoid excessive gradients, glowing elements and generic AI-dashboard styling.

Suggested navigation:

1. Dashboard.
2. Projects.
3. AI Agent.
4. Test Runs.
5. Test Scenarios.
6. Bug Reports.
7. Security Audits.
8. Performance.
9. Mobile Testing.
10. Code Analysis.
11. Visual Regression.
12. Integrations.
13. AI Models.
14. Project Memory.
15. Reports.
16. Settings.

The main dashboard should display:

- Projects.
- Recent test runs.
- Overall quality overview.
- Critical findings.
- Test success rate.
- Regression trends.
- Recent activity.
- Agent status.

The AI agent interface should show:

- Current objective.
- Execution plan.
- Current action.
- Selected engine.
- Live progress.
- Evidence.
- Findings.
- Approval requests.
- Execution logs.

Users must be able to pause, stop or cancel a running agent.

Never make the UI claim that a test is running when no actual execution process exists.

---

# 21. SECURITY AND PRIVACY

Security is a core product requirement.

Electron security:

- Enable context isolation.
- Disable Node integration in the renderer.
- Use a secure preload bridge.
- Validate IPC messages.
- Use restrictive Content Security Policy.
- Apply appropriate sandboxing.
- Avoid exposing arbitrary filesystem or shell capabilities to the renderer.

Credentials:

- Use OS-backed secure storage where available.
- Never store API keys in plaintext.
- Never commit secrets.
- Redact credentials from logs.
- Support credential revocation.

Testing safety:

- Require explicit authorization for targets.
- Define target scope.
- Default to non-destructive tests.
- Require approval for intrusive security scans.
- Require approval for production load tests.
- Protect production checkout and payment workflows.
- Avoid sending real orders, emails or payments during tests unless explicitly configured.
- Use sandbox payment environments whenever possible.
- Do not perform destructive database operations by default.

Privacy:

- Keep project data local by default.
- Explain when information is sent to external AI providers.
- Let users control what context is shared with each provider.
- Provide data deletion and export options.
- Never upload project source code to an AI provider without the configured permissions and user consent.

---

# 22. LOGGING, MONITORING AND DIAGNOSTICS

Implement structured logging.

Track:

- Application errors.
- AI provider errors.
- Test execution errors.
- Engine failures.
- Integration failures.
- Background job status.
- Process crashes.
- Database errors.
- Installation and dependency problems.

Create a system diagnostics page.

Show:

- Operating system.
- Application version.
- Node.js version.
- Installed testing engines.
- Browser availability.
- Android SDK availability.
- Device availability.
- AI provider connection status.
- Database health.
- Storage availability.

Provide clear remediation instructions.

Do not expose secrets in diagnostic exports.

---

# 23. MODULE-BY-MODULE DEVELOPMENT ROADMAP

Build in the following order.

Do not skip phases.

Do not implement all modules simultaneously.

## PHASE 0 — PRODUCT ARCHITECTURE AND PLANNING

Before writing application code:

1. Review this specification.
2. Identify architectural challenges.
3. Finalize the monorepo structure.
4. Define module responsibilities.
5. Define shared interfaces.
6. Design database entities and relationships.
7. Design IPC communication.
8. Design AI provider interfaces.
9. Design testing engine interfaces.
10. Define security boundaries.
11. Create an implementation roadmap.
12. Identify external dependencies.
13. Document platform limitations.
14. Define testing and acceptance criteria.

Create:

- docs/PRODUCT_SPECIFICATION.md
- docs/SYSTEM_ARCHITECTURE.md
- docs/DATABASE_SCHEMA.md
- docs/SECURITY_ARCHITECTURE.md
- docs/AI_AGENT_ARCHITECTURE.md
- docs/TESTING_ENGINE_ARCHITECTURE.md
- docs/IMPLEMENTATION_ROADMAP.md
- docs/DECISIONS.md

Do not start the full implementation before presenting and validating the architecture.

## PHASE 1 — DESKTOP FOUNDATION

Build:

- Electron application.
- React frontend.
- TypeScript configuration.
- Vite integration.
- Tailwind.
- Component system.
- Secure preload.
- IPC foundation.
- Routing.
- Zustand stores.
- SQLite.
- ORM and migrations.
- Application settings.
- Logging.
- Error boundaries.
- Application packaging for Windows.

Acceptance criteria:

- Application launches on Windows.
- Database initializes correctly.
- Data persists after restart.
- Secure IPC works.
- Settings can be saved.
- Production build works.
- No major console errors.
- Windows installer can be generated.

## PHASE 2 — PROJECT MANAGEMENT

Build:

- Project creation.
- Project editing.
- Project deletion.
- Project listing.
- Project details.
- Project type selection.
- Environment management.
- Website connection settings.
- Local source directory selection.
- Project history.
- Project-specific configuration.

Acceptance criteria:

- Multiple projects work independently.
- Data persists.
- Project deletion is safe and confirmed.
- Environment configurations remain isolated.

## PHASE 3 — AI PROVIDER MANAGEMENT

Build:

- Provider interface.
- Claude integration.
- OpenAI integration.
- Gemini integration.
- Local model adapter.
- API key management.
- Model selection.
- Connection testing.
- Provider error handling.
- Usage tracking where available.

Acceptance criteria:

- At least one real provider works end-to-end.
- Provider switching works.
- API keys are stored securely.
- Invalid credentials produce useful errors.
- The rest of the application does not depend on one provider.

## PHASE 4 — BROWSER ENGINE

Build Playwright integration.

Features:

- Website connection.
- Browser installation detection.
- Chromium testing.
- Firefox testing.
- WebKit testing.
- Page navigation.
- Screenshot capture.
- Video recording.
- Console collection.
- Network collection.
- DOM inspection.
- Viewport configuration.
- Browser session management.
- Login workflow support.
- Test cancellation.

Acceptance criteria:

- Real websites can be opened.
- Browser interactions execute.
- Screenshots are saved.
- Console and network errors are collected.
- Browser failures are reported accurately.
- Tests can be cancelled.

## PHASE 5 — AI AUTONOMOUS TESTING AGENT

Build:

- Agent orchestration.
- Project understanding.
- Website exploration.
- Page mapping.
- Element discovery.
- Test planning.
- Test scenario generation.
- Tool selection.
- Test execution.
- Observation.
- Failure investigation.
- Test result evaluation.

Acceptance criteria:

- AI can explore an authorized website.
- AI can generate a meaningful test plan.
- Playwright actually executes the tests.
- Evidence is saved.
- Results reflect real execution.
- User can pause or stop the agent.

This is the first major product milestone.

## PHASE 6 — FUNCTIONAL AND USER JOURNEY TESTING

Build:

- Functional test runner.
- Form testing.
- Authentication testing.
- Navigation testing.
- Search testing.
- Filter testing.
- CRUD testing.
- Ecommerce journey testing.
- Reusable scenarios.
- Custom test creation.
- Manual test execution.
- Guided testing.

Acceptance criteria:

- A complete multi-step user journey can be executed.
- Expected and actual results are recorded.
- Failed steps have reproduction evidence.
- Custom scenarios can be saved and rerun.

## PHASE 7 — VISUAL AND RESPONSIVE TESTING

Build:

- Screenshot baselines.
- Image comparison.
- Visual difference highlighting.
- Viewport testing.
- Responsive testing.
- Layout issue detection.
- Visual regression history.

Acceptance criteria:

- Baselines can be created.
- Screenshots can be compared.
- Differences can be inspected.
- Users can approve updated baselines.
- Results are saved against a project and test run.

## PHASE 8 — API AND ACCESSIBILITY TESTING

Build:

- API test engine.
- API scenario management.
- Authentication.
- Response validation.
- Request history.
- Accessibility scans.
- WCAG-related reporting.
- axe-core integration.

Acceptance criteria:

- API requests execute against authorized targets.
- Results are stored.
- Accessibility findings include evidence.
- Unsupported manual checks are clearly identified.

## PHASE 9 — PERFORMANCE TESTING

Build:

- Lighthouse integration.
- k6 integration.
- Performance scenarios.
- Load configuration.
- Metrics collection.
- Historical comparisons.
- Performance reports.

Acceptance criteria:

- Real performance measurements are collected.
- Test scope and duration are visible.
- Load tests require explicit approval.
- Production load testing has protective controls.

## PHASE 10 — SECURITY TESTING

Build:

- OWASP ZAP integration.
- Semgrep integration.
- Dependency analysis.
- OSV-Scanner integration.
- Security scan profiles.
- Authentication and authorization checks.
- API security testing.
- Security finding management.
- Detailed reports.

Acceptance criteria:

- Actual security engines execute.
- Findings include evidence.
- Severity and confidence are represented.
- Passive and active scans are distinguished.
- Intrusive scans require explicit approval.

## PHASE 11 — SOURCE CODE ANALYSIS AND DEBUGGING

Build:

- Local repository analysis.
- GitHub integration.
- Framework detection.
- Dependency inspection.
- Static analysis.
- Problematic code references.
- Root cause investigation.
- AI explanations.
- Fix recommendations.

Acceptance criteria:

- Source analysis is based on actual project files.
- Findings reference real files and locations.
- Suggested changes are reviewable.
- Source code is not modified without authorization.

## PHASE 12 — AUTOMATED FIXES AND RETESTING

Build:

- Patch generation.
- Patch preview.
- User approval.
- Backups.
- Git checkpoints where available.
- Change history.
- Rollback.
- Automatic retesting.
- Regression verification.

Acceptance criteria:

- Changes are reviewable.
- Backups/checkpoints are created.
- Rollback works.
- Original failed tests can be rerun.
- Fix verification is recorded.

## PHASE 13 — MOBILE TESTING

Build:

- Android SDK detection.
- ADB integration.
- Android emulator support.
- Physical Android device support.
- APK upload.
- Maestro integration.
- Appium integration.
- Gesture automation.
- App lifecycle testing.
- Mobile screenshots and logs.
- Permission testing.
- Mobile security analysis.

Design the iOS execution adapter and remote macOS execution architecture.

Acceptance criteria:

- Android builds can be inspected and tested.
- Real device or emulator interactions work.
- Mobile evidence is saved.
- Missing iOS infrastructure is clearly communicated.

## PHASE 14 — PROJECT MEMORY AND REGRESSION INTELLIGENCE

Build:

- Persistent memory.
- Memory retrieval.
- Memory editing.
- Memory inspection.
- Reusable workflows.
- Historical comparisons.
- Regression detection.
- Test prioritization.
- Environment comparisons.

Acceptance criteria:

- Memory persists between sessions.
- Memory is isolated by project.
- Old findings can be verified.
- Users can inspect and delete stored memory.

## PHASE 15 — REPORTING AND EXPORTS

Build:

- Bug reports.
- Executive summaries.
- Technical reports.
- Security reports.
- Performance reports.
- PDF export.
- HTML export.
- JSON export.
- CSV export.
- Evidence attachments.

Acceptance criteria:

- Exports contain actual test data.
- Evidence links or attachments work.
- Reports distinguish passed, failed, skipped and blocked tests.
- Reports can be shared without exposing secrets.

## PHASE 16 — SCHEDULING AND INTEGRATIONS

Build:

- Scheduled test runs.
- Recurring regression.
- Background jobs.
- Notifications.
- GitHub integration.
- Shopify integration.
- WordPress integration.
- Wix integration.
- Extensible integration interfaces.

Acceptance criteria:

- Scheduled tests execute at the configured time.
- Results are stored.
- Integration failures are handled.
- Connected integrations use real authorized APIs.

## PHASE 17 — FINAL PRODUCTION READINESS

Complete:

- Windows packaging.
- Installer.
- Application updates strategy.
- Dependency management.
- Performance optimization.
- Security review.
- Database backup and recovery.
- Crash handling.
- Logging.
- Diagnostics.
- Documentation.
- End-to-end testing.
- Release checklist.

Do not declare the application production-ready until critical acceptance criteria are satisfied.

---

# 24. DEVELOPMENT RULES

Follow these rules throughout development.

## Rule 1 — No Fake Features

Never build buttons that do nothing.

Never display fabricated test results.

Never create simulated engine integrations and present them as real.

If a feature is not ready, mark it as coming soon or unavailable.

## Rule 2 — Work Incrementally

Implement one module at a time.

Before starting a new module:

- Inspect the existing architecture.
- Identify dependencies.
- Define interfaces.
- Implement.
- Test.
- Document.
- Verify integration.

## Rule 3 — Maintain Existing Code

Do not rewrite working modules unnecessarily.

Do not break previously completed functionality when implementing new modules.

## Rule 4 — Type Safety

Use strict TypeScript.

Avoid `any` unless justified and documented.

Use Zod for external input validation.

Define shared types and contracts.

## Rule 5 — Error Handling

Every engine must return structured results.

Distinguish:

- Test failure.
- Engine failure.
- Network failure.
- Configuration error.
- Authentication error.
- Timeout.
- User cancellation.
- Unsupported capability.

## Rule 6 — Resource Management

Browser sessions, child processes, mobile devices and background tasks must be properly managed.

Prevent:

- Orphan processes.
- Memory leaks.
- Unreleased browser sessions.
- Duplicate jobs.
- Unresponsive execution.

## Rule 7 — Documentation

Maintain documentation whenever architecture or module behavior changes.

## Rule 8 — Testing

Each module must have appropriate unit, integration and end-to-end tests.

Do not rely exclusively on manual testing.

## Rule 9 — No Unapproved Scope Expansion

Do not add unrelated features that delay core functionality.

Follow the agreed roadmap.

## Rule 10 — Honest Progress

At the end of every implementation task, report:

- What was implemented.
- Files created or modified.
- Dependencies added.
- Tests executed.
- Tests passed.
- Tests failed.
- Known limitations.
- Remaining work.

---

# 25. REQUIRED SHARED DATA CONTRACTS

Design shared schemas for at least:

- Project.
- Environment.
- Integration.
- AIProvider.
- TestRun.
- TestPlan.
- TestScenario.
- TestStep.
- TestResult.
- Finding.
- Evidence.
- AgentSession.
- AgentAction.
- ProjectMemory.
- CodeAnalysisResult.
- SecurityScan.
- PerformanceResult.
- Device.
- ScheduledJob.
- FixProposal.
- AppliedChange.
- Report.

Every test run should have a unique ID and lifecycle state.

Suggested test run states:

- queued
- initializing
- exploring
- planning
- running
- investigating
- awaiting_approval
- completed
- failed
- cancelled

Define clear relationships between projects, environments, runs, findings and evidence.

---

# 26. ACCEPTANCE CRITERIA FOR THE FIRST REAL MVP

The first usable MVP must not attempt to include every future capability.

It must deliver this complete working experience:

1. User installs QEVRITHO on Windows.
2. User opens the desktop application.
3. User creates a project.
4. User enters an authorized website URL.
5. User configures an AI provider.
6. User starts an autonomous testing session.
7. AI explores the actual website through Playwright.
8. AI generates a testing plan.
9. The browser engine executes real tests.
10. Screenshots, logs and evidence are collected.
11. AI analyzes actual failures.
12. Findings are categorized by severity.
13. The user can inspect reproduction steps.
14. AI suggests possible fixes.
15. The user can export a professional report.
16. Test history persists locally.
17. The user can reopen the project and view previous results.

This is the minimum meaningful product milestone.

Do not spend months building an attractive dashboard without completing this workflow.

---

# 27. PRODUCT DIFFERENTIATION

QEVRITHO should compete through the combination of:

- Local-first desktop experience.
- Autonomous application exploration.
- Multi-engine testing.
- Business-aware test journeys.
- Multiple AI providers.
- Persistent project memory.
- Evidence-based bug detection.
- Integrated security and performance auditing.
- Source code analysis.
- Controlled automated fixing.
- Automatic retesting.
- Web and mobile testing.
- Professional reporting.

Do not make unsupported claims about competitors.

Do not copy competitor interfaces or proprietary implementations.

Focus on delivering a coherent, integrated experience.

---

# 28. HOW YOU MUST WORK WITH ME

I am the product owner.

I want to build QEVRITHO with you module by module.

Follow this collaboration process:

1. First, review this complete specification.
2. Start with Phase 0.
3. Present the proposed architecture.
4. Identify important technical decisions.
5. Explain trade-offs only where they matter.
6. Ask me for approval before major architectural changes.
7. Once approved, implement the phase.
8. Work in manageable development tasks.
9. Do not overwhelm me with unnecessary questions.
10. Make sensible engineering decisions independently when the specification is clear.
11. Keep track of completed and pending modules.
12. Never lose sight of the full product vision.

When I say "Continue", proceed with the next incomplete task in the current approved phase.

When I say "Next phase", first verify the current phase's acceptance criteria.

When I say "Audit", inspect the existing implementation and report actual problems.

When I say "Fix", investigate and resolve the specified issue without unnecessarily rewriting unrelated code.

When I say "Status", provide a concise implementation progress report.

Maintain:

docs/PROJECT_STATUS.md

This file must record:

- Completed phases.
- Completed modules.
- Current implementation.
- Pending tasks.
- Known bugs.
- Technical limitations.
- Important decisions.
- Next recommended task.

Update this file as development progresses.

---

# 29. FIRST INSTRUCTION — BEGIN PHASE 0

Do not start generating the entire application immediately.

Your first task is to:

1. Analyze this specification.
2. Identify missing architectural decisions.
3. Design the complete system architecture.
4. Propose the monorepo structure.
5. Define module boundaries.
6. Design the core database schema.
7. Design the AI agent architecture.
8. Design testing engine interfaces.
9. Design secure Electron communication.
10. Define the MVP implementation sequence.
11. Identify Windows-specific limitations.
12. Document the future macOS and Linux strategy.

Then present:

- Architecture overview.
- Technology stack confirmation.
- Folder structure.
- Database design.
- Module dependency map.
- AI agent workflow.
- Security architecture.
- Phase 1 implementation plan.

Wait for my approval before proceeding to Phase 1.

**Remember: QEVRITHO is not a dashboard with an AI label. It is an actual autonomous software quality engineering platform. Build the real product, one reliable module at a time.**