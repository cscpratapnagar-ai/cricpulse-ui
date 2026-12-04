# Frontend CI certification

The frontend CI is split into three independently visible certification tiers.

## 1. Fast pull-request checks

`.github/workflows/frontend-pr.yml` runs for pull requests targeting `main` or `develop`. Its two jobs run in parallel:

- **Angular unit tests and UI contracts:** lockfile install, CI policy audit, formatting, TypeScript, component/route/test-inventory/security/feature audits, Angular unit tests, and legacy-shim audit.
- **Angular production build and container contract:** lockfile install, optimized production build, and Docker image build.

This is the normal required PR feedback loop. It does not run browser E2E tests.

## 2. Full frontend certification

`.github/workflows/frontend-ci.yml` runs on pushes to `main` and `develop`, and can be started manually with `workflow_dispatch`.

For a pull request, apply the **`full-integration`** label or include **`[full-integration]`** in its title to run full quality and production-build certification before merge. This title marker allows a task to request certification without requiring a separate label-management action.

## 3. Browser E2E certification

`.github/workflows/frontend-e2e.yml` owns the Chromium Playwright suite (broadcast, Match-Day readiness, and Match-Day Control Room). It runs on pushes to `main` and `develop`, and can be started manually.

To request browser E2E on a pull request, apply the **`full-e2e`** label or include **`[full-e2e]`** in the PR title. The browser suite remains separate from ordinary fast checks.

## Safety and merge policy

- Workflows use read-only repository permissions and disable persisted checkout credentials.
- CI installs dependencies with `npm ci`; it does not rewrite lockfiles.
- CI does not push commits, change branches, deploy production, or create release tags.
- A PR is merge-ready only when the fast checks and any explicitly requested full/E2E certifications have completed successfully.
