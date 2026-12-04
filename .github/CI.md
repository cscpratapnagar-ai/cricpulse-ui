# Frontend CI certification

The frontend CI is split into three independently visible certification tiers.

## 1. Fast pull-request checks

`.github/workflows/frontend-pr.yml` runs for pull requests targeting `main` or `develop`. Its two jobs run in parallel:

- **Angular unit tests and UI contracts:** lockfile install, CI policy audit, formatting, TypeScript, component/route/test-inventory/security/feature audits, Angular unit tests, and legacy-shim audit.
- **Angular production build and container contract:** lockfile install, optimized production build, and Docker image build.

This is the normal required PR feedback loop. It does not run browser E2E tests.

## 2. Full frontend certification

`.github/workflows/frontend-ci.yml` runs on pushes to `main` and `develop`, and can be started manually with `workflow_dispatch`.

For a pull request, apply the **`full-integration`** label to run the full quality and production-build certification before merge. Without that label, the workflow's PR jobs are skipped; the fast PR workflow remains active.

## 3. Browser E2E certification

`.github/workflows/frontend-e2e.yml` owns the Chromium Playwright suite (broadcast and match-day readiness). It runs on pushes to `main` and `develop`, and can be started manually.

To request browser E2E on a pull request, apply the **`full-e2e`** label. This keeps browser installation and UI end-to-end runtime separate from ordinary PR checks while retaining an explicit pre-merge certification path.

## Safety and merge policy

- Workflows use read-only repository permissions and disable persisted checkout credentials.
- CI installs dependencies with `npm ci`; it does not rewrite lockfiles.
- CI does not push commits, change branches, deploy production, or create release tags.
- A PR is merge-ready only when all checks required for that PR have completed successfully. Full-integration and full-e2e labels are used for changes that need those higher-cost certifications.
