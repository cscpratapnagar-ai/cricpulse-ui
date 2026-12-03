import { Client, IFrame, IMessage, StompSubscription } from '@stomp/stompjs';
import { LiveScoreSocketService } from './live-score-socket.service';

describe('LiveScoreSocketService', () => {
  let service: LiveScoreSocketService;
  let activateSpy: jasmine.Spy;
  let subscribeSpy: jasmine.Spy;
  let deactivateSpy: jasmine.Spy;

  beforeEach(() => {
    service = new LiveScoreSocketService();
    localStorage.removeItem('cricketpulse_access_token');

    activateSpy = spyOn(Client.prototype, 'activate').and.callFake(function (this: Client): void {
      this.onConnect?.({} as IFrame);
    });
    subscribeSpy = spyOn(Client.prototype, 'subscribe').and.returnValue({
      id: 'live-score-test',
      unsubscribe: jasmine.createSpy('unsubscribe'),
    } as unknown as StompSubscription);
    deactivateSpy = spyOn(Client.prototype, 'deactivate').and.returnValue(Promise.resolve());
  });

  afterEach(() => {
    service.disconnect();
  });

  function connect(inningsId = 'innings-a'): (message: unknown) => void {
    service.connect(inningsId, onScore);
    expect(activateSpy).toHaveBeenCalled();
    expect(subscribeSpy).toHaveBeenCalledWith(`/topic/innings/${inningsId}`, jasmine.any(Function));
    return subscribeSpy.calls.mostRecent().args[1] as (message: unknown) => void;
  }

  let onScore: jasmine.Spy;

  beforeEach(() => {
    onScore = jasmine.createSpy('onScore');
  });

  function emit(handler: (message: unknown) => void, payload: Record<string, unknown>): void {
    handler({ body: JSON.stringify(payload) } as IMessage);
  }

  it('publishes the timestamp of the latest accepted score event', () => {
    const handler = connect();
    let lastMessageAt: Date | null = null;
    service.lastMessageAt$.subscribe((value) => (lastMessageAt = value));

    emit(handler, { inningsId: 'innings-a', eventVersion: 1, runs: 1 });

    expect(lastMessageAt).toEqual(jasmine.any(Date));
  });

  it('ignores stale events without refreshing the last-message timestamp', () => {
    const handler = connect();
    emit(handler, { inningsId: 'innings-a', eventVersion: 2, runs: 2 });
    let lastMessageAt: Date | null = null;
    service.lastMessageAt$.subscribe((value) => (lastMessageAt = value));
    const acceptedAt = lastMessageAt;

    emit(handler, { inningsId: 'innings-a', eventVersion: 1, runs: 1 });

    expect(lastMessageAt).toBe(acceptedAt);
  });

  it('reports websocket loss as reconnecting and resets attempts after reconnect', () => {
    let state = '';
    let attempts = 0;
    service.state$.subscribe((value) => (state = value));
    service.reconnectAttempts$.subscribe((value) => (attempts = value));
    activateSpy.and.callFake(function (this: Client): void {
      this.onWebSocketClose?.({} as CloseEvent);
    });

    service.connect('innings-a', onScore);

    expect(state).toBe('RECONNECTING');
    expect(attempts).toBe(1);

    activateSpy.and.callFake(function (this: Client): void {
      this.onConnect?.({} as IFrame);
    });
    service.connect('innings-a', onScore);

    expect(state).toBe('CONNECTED');
    expect(attempts).toBe(0);
  });

  it('restores scorer subscription and rejects dropped-session callbacks', () => {
    let activeClient: Client | undefined;
    activateSpy.and.callFake(function (this: Client): void {
      activeClient = this;
      this.onConnect?.({} as IFrame);
    });
    const unsubscribeFirst = jasmine.createSpy('unsubscribe-first-session');
    const unsubscribeSecond = jasmine.createSpy('unsubscribe-second-session');
    subscribeSpy.and.returnValues(
      {
        id: 'first-session',
        unsubscribe: unsubscribeFirst,
      } as unknown as StompSubscription,
      {
        id: 'second-session',
        unsubscribe: unsubscribeSecond,
      } as unknown as StompSubscription,
    );

    service.connect('innings-a', onScore);
    const oldHandler = subscribeSpy.calls.argsFor(0)[1] as (message: unknown) => void;
    emit(oldHandler, { inningsId: 'innings-a', eventVersion: 10, runs: 10 });

    activeClient!.onWebSocketClose?.({} as CloseEvent);
    expect(unsubscribeFirst).toHaveBeenCalled();

    activeClient!.onConnect?.({} as IFrame);
    const recoveredHandler = subscribeSpy.calls.argsFor(1)[1] as (message: unknown) => void;
    expect(subscribeSpy).toHaveBeenCalledTimes(2);
    expect(subscribeSpy.calls.argsFor(1)[0]).toBe('/topic/innings/innings-a');

    emit(oldHandler, { inningsId: 'innings-a', eventVersion: 99, runs: 99 });
    emit(recoveredHandler, { inningsId: 'innings-a', eventVersion: 11, runs: 11 });

    const deliveredRuns = onScore.calls
      .allArgs()
      .map(([value]) => (value as { runs: number }).runs);
    expect(deliveredRuns).toEqual([10, 11]);
    expect(unsubscribeSecond).not.toHaveBeenCalled();
  });

  it('delivers only strictly newer authoritative versions', () => {
    const handler = connect();

    emit(handler, { inningsId: 'innings-a', eventVersion: 10, runs: 4 });
    emit(handler, { inningsId: 'innings-a', eventVersion: 10, runs: 4 });
    emit(handler, { inningsId: 'innings-a', eventVersion: 9, runs: 2 });
    emit(handler, { inningsId: 'innings-a', eventVersion: 11, runs: 6 });

    expect(onScore).toHaveBeenCalledTimes(2);
    const deliveredRuns = onScore.calls
      .allArgs()
      .map(([score]) => (score as { runs: number }).runs);
    expect(deliveredRuns).toEqual([4, 6]);
  });

  it('ignores snapshots belonging to a different innings', () => {
    const handler = connect('innings-a');

    emit(handler, { inningsId: 'innings-b', eventVersion: 1, runs: 99 });
    emit(handler, { inningsId: 'innings-a', eventVersion: 1, runs: 1 });

    expect(onScore).toHaveBeenCalledTimes(1);
    expect(onScore).toHaveBeenCalledWith(
      jasmine.objectContaining({
        inningsId: 'innings-a',
        runs: 1,
      }),
    );
  });

  it('ignores malformed JSON without terminating the live subscription', () => {
    const handler = connect();

    handler({ body: '{invalid-json' } as IMessage);
    emit(handler, { inningsId: 'innings-a', eventVersion: 1, runs: 1 });

    expect(onScore).toHaveBeenCalledTimes(1);
    expect(onScore).toHaveBeenCalledWith(jasmine.objectContaining({ runs: 1 }));
  });

  it('resets the version baseline when switching to another innings', () => {
    const firstHandler = connect('innings-a');
    emit(firstHandler, { inningsId: 'innings-a', eventVersion: 20, runs: 20 });

    const secondHandler = connect('innings-b');
    emit(secondHandler, { inningsId: 'innings-b', eventVersion: 1, runs: 1 });

    expect(onScore).toHaveBeenCalledTimes(2);
    expect(deactivateSpy).toHaveBeenCalled();
  });

  it('does not allow a stale subscription callback to update a replacement connection', () => {
    const staleHandler = connect('innings-a');
    const currentHandler = connect('innings-b');

    emit(staleHandler, { inningsId: 'innings-a', eventVersion: 99, runs: 99 });
    emit(currentHandler, { inningsId: 'innings-b', eventVersion: 1, runs: 1 });

    expect(onScore).toHaveBeenCalledTimes(1);
    expect(onScore).toHaveBeenCalledWith(
      jasmine.objectContaining({
        inningsId: 'innings-b',
        runs: 1,
      }),
    );
  });

  it('delivers only strictly newer legacy sequence numbers', () => {
    const handler = connect();

    emit(handler, { inningsId: 'innings-a', sequenceNo: 10, runs: 10 });
    emit(handler, { inningsId: 'innings-a', sequenceNo: 10, runs: 10 });
    emit(handler, { inningsId: 'innings-a', sequenceNo: 9, runs: 9 });
    emit(handler, { inningsId: 'innings-a', sequenceNo: 11, runs: 11 });

    const deliveredRuns = onScore.calls
      .allArgs()
      .map(([value]) => (value as { runs: number }).runs);
    expect(deliveredRuns).toEqual([10, 11]);
  });

  it('rejects unsequenced legacy frames after sequence ordering is established', () => {
    const handler = connect();

    emit(handler, { inningsId: 'innings-a', sequenceNo: 4, runs: 4 });
    emit(handler, { inningsId: 'innings-a', runs: 99 });
    emit(handler, { inningsId: 'innings-a', sequenceNo: 5, runs: 5 });

    const deliveredRuns = onScore.calls
      .allArgs()
      .map(([value]) => (value as { runs: number }).runs);
    expect(deliveredRuns).toEqual([4, 5]);
  });

  it('does not allow legacy frames to overwrite a versioned feed', () => {
    const handler = connect();

    emit(handler, { inningsId: 'innings-a', sequenceNo: 20, runs: 20 });
    emit(handler, { inningsId: 'innings-a', eventVersion: 1, runs: 21 });
    emit(handler, { inningsId: 'innings-a', sequenceNo: 21, runs: 99 });
    emit(handler, { inningsId: 'innings-a', runs: 100 });
    emit(handler, { inningsId: 'innings-a', eventVersion: 2, runs: 22 });

    const deliveredRuns = onScore.calls
      .allArgs()
      .map(([value]) => (value as { runs: number }).runs);
    expect(deliveredRuns).toEqual([20, 21, 22]);
  });

  it('resets the legacy sequence baseline when switching innings', () => {
    const firstHandler = connect('innings-a');
    emit(firstHandler, { inningsId: 'innings-a', sequenceNo: 50, runs: 50 });

    const secondHandler = connect('innings-b');
    emit(secondHandler, { inningsId: 'innings-b', sequenceNo: 1, runs: 1 });

    const deliveredRuns = onScore.calls
      .allArgs()
      .map(([value]) => (value as { runs: number }).runs);
    expect(deliveredRuns).toEqual([50, 1]);
  });
});
