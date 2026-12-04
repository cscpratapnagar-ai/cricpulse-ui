import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

const fast = readFileSync('.github/workflows/frontend-pr.yml', 'utf8');
const full = readFileSync('.github/workflows/frontend-ci.yml', 'utf8');
const e2e = readFileSync('.github/workflows/frontend-e2e.yml', 'utf8');
const workflows = [fast, full, e2e];

for (const [index, workflow] of workflows.entries()) {
  assert.match(
    workflow,
    /permissions:\n  contents: read(?:\n|$)/,
    `frontend workflow ${index + 1} must use read-only repository permissions`,
  );
  assert.ok(
    workflow.includes('persist-credentials: false'),
    `frontend workflow ${index + 1} must disable persisted checkout credentials`,
  );
}

assert.equal(
  (fast.match(/run: npm ci --no-audit --no-fund/g) ?? []).length,
  2,
  'fast PR quality and production-build jobs must install exactly from the lockfile',
);
assert.equal(
  (full.match(/run: npm ci --no-audit --no-fund/g) ?? []).length,
  2,
  'full quality and production-build jobs must install exactly from the lockfile',
);
assert.match(fast, /pull_request:/, 'fast CI must run for pull requests');
assert.match(
  fast,
  /npm run test/,
  'fast CI must execute Angular unit tests',
);
assert.match(
  fast,
  /npm run typecheck/,
  'fast CI must execute TypeScript checks',
);
assert.match(
  fast,
  /npm run build -- --configuration production/,
  'fast CI must verify the production build',
);
assert.match(
  full,
  /full-integration/,
  'full CI must be explicitly requestable on pull requests',
);
assert.match(
  full,
  /branches:\n      - main\n      - develop/,
  'full CI must certify main and develop pushes',
);
assert.doesNotMatch(
  full,
  /playwright test/,
  'full CI must not run browser E2E inline',
);
assert.match(
  e2e,
  /full-e2e/,
  'browser E2E must be separately requestable on pull requests',
);
assert.match(
  e2e,
  /playwright install --with-deps chromium/,
  'browser E2E must install Chromium',
);
assert.match(
  e2e,
  /playwright test --config scripts\/e2e\/playwright.config.mjs/,
  'browser E2E must run the canonical Playwright suite',
);

for (const workflow of workflows) {
  for (const forbidden of [
    'contents: write',
    'git push',
    'git commit',
    'git fetch origin',
    'git checkout -B',
    'Normalize branch formatting',
  ]) {
    assert.ok(
      !workflow.includes(forbidden),
      `frontend CI must not contain ${forbidden}`,
    );
  }
}

console.log(
  'PASS: frontend CI is read-only, lockfile-reproducible, fast-PR split, and E2E-isolated',
);
