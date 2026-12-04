import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const component = readFileSync(new URL('../src/app/match-result.component.ts', import.meta.url), 'utf8');

for (const token of [
  'FormsModule',
  '${this.api}/${id}/result/history',
  '${this.api}/${id}/result',
  'this.http.patch<CorrectionResponse>',
  'expectedVersion: this.currentVersion',
  'reason: this.draft.reason.trim()',
  'error.status === 409',
  'entry.previousVersion',
  'entry.newVersion',
  'entry.reason',
  'entry.actor',
  'You do not have permission to correct this match result.'
]) {
  assert.ok(component.includes(token), `Missing match-result correction behavior: ${token}`);
}

assert.match(component, /minlength="10"/);
assert.match(component, /maxlength="500"/);
assert.match(component, /\[disabled\]="saving \|\| correctionForm\.invalid"/);
console.log('Match result correction UI contract passed.');
