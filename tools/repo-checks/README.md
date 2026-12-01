# @qevritho/repo-checks

Repository convention checks run in CI (`pnpm repo:check`).

| Check                                                                                                                        | Why                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Workspace package conventions: `@qevritho/<folder>` name, `private: true`, `build`/`typecheck`/`test` scripts, a `README.md` | Every module is documented and testable (spec §8, Rule 7–8)                                         |
| Repo-relative path length ≤ 150 characters                                                                                   | Leaves room under Windows' 260-character `MAX_PATH` for the clone location (SYSTEM_ARCHITECTURE §7) |
| No committed secret-like files (`.env`, `*.pem`, `*.key`, `*.pfx`, `*.p12`)                                                  | Secrets must never be committed (SECURITY_ARCHITECTURE §4.2)                                        |

The checks are pure functions in `src/checks.ts`; `src/cli.ts` gathers the inputs from git and the filesystem.
