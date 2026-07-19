# Security Policy

## Continuous Scanning

Every push and pull request to `main` runs the `.github/workflows/security.yml`
pipeline, which gates deploys behind six independent checks:

| Layer                | Tool                          | Blocks on                          |
| -------------------- | ----------------------------- | ---------------------------------- |
| Dependency CVEs      | `bun audit` + OSV Scanner     | high / critical CVE in `bun.lock`  |
| SAST (semantic)      | GitHub CodeQL (security-extended) | high-severity code findings     |
| SAST (rules-based)   | Semgrep (OWASP Top 10, React, TS, secrets) | rule matches           |
| Secret leakage       | Gitleaks                      | committed API keys / tokens        |
| Misconfiguration     | Trivy config scan             | HIGH / CRITICAL IaC misconfig      |
| Correctness          | Vitest unit tests             | any failing test                   |

The `security-gate` job aggregates results. Any downstream deployment
workflow should declare `needs: [security-gate]` so vulnerable or misconfigured
code cannot reach production.

A weekly cron re-runs every scan against `main` at 06:00 UTC Mondays to catch
newly-disclosed CVEs affecting unchanged dependencies.

Dependabot (`.github/dependabot.yml`) opens weekly PRs for npm and GitHub
Actions updates so patches land quickly.

## Reporting a Vulnerability

Please open a private security advisory via GitHub's "Report a vulnerability"
flow rather than filing a public issue.
