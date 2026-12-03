import { throwError } from 'rxjs';
import { PlayingXiV2Component } from './playing-xi.component';

describe('PlayingXiV2Component role normalization', () => {
  const component = Object.create(PlayingXiV2Component.prototype) as PlayingXiV2Component;

  it('recognizes captain roles without case sensitivity', () => {
    expect(component.isCaptainRole('Captain')).toBeTrue();
    expect(component.isCaptainRole('TEAM_CAPTAIN')).toBeTrue();
    expect(component.isCaptainRole(' player ')).toBeFalse();
  });

  it('recognizes vice-captain role variants', () => {
    expect(component.isViceCaptainRole('Vice_Captain')).toBeTrue();
    expect(component.isViceCaptainRole('VICE-CAPTAIN')).toBeTrue();
    expect(component.isViceCaptainRole('TEAM_VICE_CAPTAIN')).toBeTrue();
  });

  it('recognizes wicket-keeper role variants', () => {
    expect(component.isWicketKeeperRole('Wicketkeeper')).toBeTrue();
    expect(component.isWicketKeeperRole('WICKET_KEEPER')).toBeTrue();
    expect(component.isWicketKeeperRole('WK')).toBeTrue();
    expect(component.isWicketKeeperRole('BOWLER')).toBeFalse();
  });
  it('clears the team loading state when the Playing XI API fails', () => {
    const component = Object.create(PlayingXiV2Component.prototype) as PlayingXiV2Component;
    (component as any).http = {
      get: () => throwError(() => ({ error: { message: 'Service unavailable' } })),
    };
    spyOn(component, 'showToast');

    const team = {
      id: 'team-1',
      name: 'Team A',
      members: [],
      selected: [],
      captainId: null,
      viceCaptainId: null,
      wicketKeeperId: null,
      loading: true,
      accessible: true,
    };

    component.loadXi(team, 'match-1');

    expect(team.loading).toBeFalse();
    expect(component.showToast).toHaveBeenCalledWith('Service unavailable');
  });
});
