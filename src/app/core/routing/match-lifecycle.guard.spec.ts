import { isPlayingXiReady } from './match-lifecycle.guard';

describe('match lifecycle Playing XI readiness', () => {
  function players(teamACount: number, teamBCount: number) {
    return [
      ...Array.from({ length: teamACount }, (_, index) => ({
        teamId: 'team-a',
        playerId: 'a-' + (index + 1),
      })),
      ...Array.from({ length: teamBCount }, (_, index) => ({
        teamId: 'team-b',
        playerId: 'b-' + (index + 1),
      })),
    ];
  }

  it('requires at least eleven distinct players from each of exactly two teams', () => {
    expect(isPlayingXiReady(players(11, 11))).toBeTrue();
    expect(isPlayingXiReady(players(12, 10))).toBeFalse();
    expect(isPlayingXiReady(players(10, 12))).toBeFalse();
    expect(isPlayingXiReady(players(11, 10))).toBeFalse();
  });

  it('does not count duplicate player identities twice', () => {
    const xi = players(11, 11);
    xi.push({ teamId: 'team-a', playerId: 'a-1' });
    expect(isPlayingXiReady(xi)).toBeTrue();

    const duplicateOnly = players(10, 11);
    duplicateOnly.push({ teamId: 'team-a', playerId: 'a-1' });
    expect(isPlayingXiReady(duplicateOnly)).toBeFalse();
  });

  it('rejects malformed records and a third team', () => {
    expect(isPlayingXiReady(null)).toBeFalse();
    expect(isPlayingXiReady({})).toBeFalse();
    expect(
      isPlayingXiReady([
        ...players(11, 11),
        { teamId: 'team-c', playerId: 'c-1' },
      ]),
    ).toBeFalse();
    expect(
      isPlayingXiReady([
        ...players(11, 11),
        { teamId: '', playerId: 'missing-team' },
        { teamId: 'team-a', playerId: '' },
      ]),
    ).toBeTrue();
  });
});
