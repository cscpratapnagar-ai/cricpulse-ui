import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const component = readFileSync(new URL('../src/app/match-result.component.ts', import.meta.url), 'utf8');
const controller = readFileSync(new URL('../../cricpulse-backend/src/main/java/com/cricket/platform/match/MatchResultController.java', import.meta.url), 'utf8');

for (const token of [
  'FormsModule', 'result/history', 'expectedVersion: this.currentVersion',
  'resultType: this.draft.resultType', 'reason: this.draft.reason.trim()',
  'error.status === 409', 'entry.previousVersion', 'entry.newVersion',
  'You do not have permission to correct this match result.'
]) assert.ok(component.includes(token), `Missing correction UI contract: ${token}`);

for (const token of [
  '@PatchMapping("/{matchId}/result")',
  '@GetMapping("/{matchId}/result/history")',
  '@NotBlank @Size(min = 10, max = 500) String reason'
]) assert.ok(controller.includes(token), `Missing backend correction contract: ${token}`);

console.log('Match result correction UI contract passed.');
