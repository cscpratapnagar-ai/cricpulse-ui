import { MatchResultComponent } from './match-result.component';

describe('MatchResultComponent', () => {
  it('should expose the component class', () => expect(MatchResultComponent).toBeTruthy());

  it('normalizes detailed win result labels to the correction API result type', () => {
    const component = Object.create(MatchResultComponent.prototype) as MatchResultComponent;

    expect(component.normalizeResultType('WIN_BY_RUNS')).toBe('WIN');
    expect(component.normalizeResultType('WIN_BY_WICKETS')).toBe('WIN');
    expect(component.normalizeResultType('TIE')).toBe('TIE');
    expect(component.normalizeResultType('NO_RESULT')).toBe('NO_RESULT');
    expect(component.normalizeResultType('ABANDONED')).toBe('ABANDONED');
  });

  it('accepts only result types supported by the correction endpoint', () => {
    const component = Object.create(MatchResultComponent.prototype) as MatchResultComponent;

    expect(component.isCorrectableResultType('WIN')).toBe(true);
    expect(component.isCorrectableResultType('DRAW')).toBe(true);
    expect(component.isCorrectableResultType('SUPER_OVER')).toBe(false);
    expect(component.isCorrectableResultType('WIN_BY_RUNS')).toBe(false);
  });

  it('renders readable summaries from the persisted audit snapshots', () => {
    const component = Object.create(MatchResultComponent.prototype) as MatchResultComponent;

    expect(
      component.snapshotSummary('{"resultType":"WIN","resultText":"Falcons won by 24 runs"}'),
    ).toBe('WIN · Falcons won by 24 runs');
    expect(component.snapshotSummary('not-json')).toBe('Result snapshot unavailable');
  });

  it('formats invalid audit dates without throwing', () => {
    const component = Object.create(MatchResultComponent.prototype) as MatchResultComponent;

    expect(component.historyDate('not-a-date')).toBe('not-a-date');
  });

  it('keeps overs formatting consistent with the scorecard', () => {
    const component = Object.create(MatchResultComponent.prototype) as MatchResultComponent;

    expect(component.overs(47)).toBe('7.5');
    expect(component.overs(48)).toBe('8.0');
  });
});
