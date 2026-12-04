# @qevritho/evidence

The evidence store (ADR-004, work package 11). Engines write screenshots, logs, HAR files and
traces into a temporary folder per run; this package moves them into the project's
content-addressed evidence folder, redacting them on the way. Metadata lives in SQLite
(`evidence` table, written by `RunsRepository` in `@qevritho/database`); files never do.

## Layout

```
<dataDir>/projects/<projectId>/evidence/<sha256[0:2]>/<sha256><ext>
```

The stored path (`evidence/ab/ab12….png`) is relative to the project folder. Identical content is
stored once.

## Public interface

| Export                                                             | What it does                                                                                                                                                                                                       |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ingestEvidence(options)`                                          | Stores each `EvidenceDraft` from an engine. Refuses paths outside the run folder and symbolic links. Returns `StoredEvidence[]` to record in the database. Removes the source files unless `removeSources: false`. |
| `locateEvidence(dataDir, projectDataDir, storagePath)`             | Absolute path of a stored file, or `null` if the path is unsafe, escapes the project's evidence folder or is not a regular file.                                                                                   |
| `readEvidenceText(path, maxBytes)`                                 | Text evidence for display, cut to a limit.                                                                                                                                                                         |
| `redactHar(har, redactor)` / `harHasCredentials(har)`              | Drop cookies and credential headers from a HAR document, then mask tokens and known secrets.                                                                                                                       |
| `isSafeRelativePath`, `resolveInside`, `evidenceRoot`              | Path checks shared by the above.                                                                                                                                                                                   |
| `retentionClassFor`, `expiredEvidence`, `DEFAULT_RETENTION_POLICY` | Retention stub: classify evidence and compute what a policy would remove. Nothing is deleted automatically yet; evidence linked to a finding is always kept.                                                       |
| `VIEWABLE_MIME_TYPES`                                              | The only types the UI may load through `qev-evidence://` (images and video).                                                                                                                                       |

## Redaction by kind

| Kind                                                                                                       | Stored as                                                                                                                                  | Redaction state      |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| `har`                                                                                                      | JSON without cookies or `Authorization`, `Cookie`, `Set-Cookie`, API-key and CSRF headers; tokens and known secrets masked everywhere else | `redacted`           |
| Text kinds (console, network and engine logs, DOM and ARIA snapshots, scanner output, metrics) up to 20 MB | Known secrets and token patterns masked                                                                                                    | `redacted`           |
| `screenshot`, `video`                                                                                      | As captured                                                                                                                                | `not_needed`         |
| `trace`, oversize text                                                                                     | As captured (traces hold raw network data)                                                                                                 | `raw_never_exported` |

## How the UI sees evidence

The renderer loads images and videos from `qev-evidence://evidence/<evidenceId>`. Main accepts only
that exact URL shape, asks the core to look the id up in the database (`evidence.locate`), checks the
returned path is under `<dataDir>/projects/`, and serves the file with `nosniff` and a
`default-src 'none'` policy. Text evidence is read through the `evidence.readText` IPC channel
(256 KB at most). Nothing from a URL is ever used as a file path.
