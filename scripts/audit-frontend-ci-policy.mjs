import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

const fast = readFileSync('.github/workflows/frontend-pr.yml', 'utf8');
const full = readFileSync('.github/workflows/frontend-ci.yml', 'utf8');
const e2e = readFileSync('.github/workflows/frontend-e2e.yml', 'utf8');
const e2eConfig = readFileSync('scripts/e2e/playwright.config.mjs', 'utf8');
const workflows = [fast, full, e2e];

for (const workflow of workflows) {
  assert.match(workflow, /permissions:\n  contents: read(?:\n|$)/);
  assert.ok(workflow.includes('persist-credentials: false'));
}

const installCommand = 'run: npm ci --no-audit --no-fund';
const installCount = (workflow) => (workflow.match(new RegExp(installCommand, 'g')) ?? []).length;

assert.equal(installCount(fast), 2);
assert.equal(installCount(full), 2);
assert.match(fast, /pull_request:/);
assert.match(fast, /npm run test/);
assert.match(fast, /npm run typecheck/);
assert.match(fast, /npm run build -- --configuration production/);
assert.match(full, /full-integration/);
assert.match(full, /contains\(github\.event\.pull_request\.title, '\[full-integration\]'\)/);
assert.match(full, /branches:\n      - main\n      - develop/);
assert.match(full, /matchday-control-room\.spec\.mjs/);
assert.doesNotMatch(full, /playwright test/);
assert.match(e2e, /full-e2e/);
assert.match(e2e, /contains\(github\.event\.pull_request\.title, '\[full-e2e\]'\)/);
assert.match(e2e, /playwright install --with-deps chromium/);

const e2eCommand = ['playwright test --config', 'scripts/e2e/playwright.config.mjs'].join(' ');
assert.ok(e2e.includes(e2eCommand));
assert.match(e2eConfig, /matchday-control-room\.spec\.mjs/);

const forbidden = [
  'contents: write',
  'git push',
  'git commit',
  'git fetch origin',
  'git checkout -B',
  'Normalize branch formatting',
];

for (const workflow of workflows) {
  for (const token of forbidden) {
    assert.ok(!workflow.includes(token), `forbidden CI token: ${token}`);
  }
}

console.log('PASS: frontend CI tiers, title-based certification, and E2E isolation contracts');
