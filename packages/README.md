# packages

Library modules of QEVRITHO. Each package is created only when a work package needs it
(no empty scaffolding). Every package must:

- be named `@qevritho/<folder-name>` and be `"private": true`;
- provide `build`, `typecheck` and `test` scripts;
- include a `README.md` describing its responsibility and public interface;
- respect the boundary rules in `.dependency-cruiser.cjs`.

`pnpm repo:check` enforces the first three rules. See
[docs/SYSTEM_ARCHITECTURE.md](../docs/SYSTEM_ARCHITECTURE.md) §3–4 for the planned set.
