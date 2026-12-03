# Broadcast Reliability Certification

This change set consolidates the six broadcast workstreams into one frontend PR. It complements the backend PR in `cricpulse-backend`.

## Scope and acceptance criteria

1. **OBS automatic recovery** — OBS WebSocket reconnects after an unexpected close, reloads scene state, and does not reconnect after an intentional disconnect. The existing Task 1 recovery implementation remains the baseline.
2. **Broadcast Studio reliability** — connection and feed failures must be visible to the operator; recovery must restore scene and feed state without requiring a page reload.
3. **Overlay state synchronization** — accept only the current innings and strictly newer authoritative `eventVersion` values; REST, local relay, and WebSocket updates must not regress the displayed score.
4. **Live broadcast E2E** — verify the public broadcast-state endpoint, score updates, overlay rendering, and result/innings transitions against a running backend.
5. **Multi-device certification** — run scorer and OBS/overlay on separate devices or browser profiles; verify that a committed score reaches both public and authenticated consumers and that a reconnect catches up.
6. **Performance and network-failure certification** — interrupt and restore the network, restart the backend, and verify stale-data indication, reconnect, and score reconciliation. Record latency and recovery observations during a real match rehearsal.

## Implemented frontend safeguards

- Live score socket now exposes connection state, reconnect-attempt count, and the timestamp of the last accepted score event.
- A dropped WebSocket is represented as `RECONNECTING`; a successful STOMP reconnect resets the retry counter.
- Overlay health is explicitly represented as connecting, live, local-feed, stale, or error.
- A failed refresh after a previously loaded match is surfaced as stale data instead of silently presenting old scores as current.
- Overlay stream validation rejects duplicate/out-of-order `eventVersion` values before rendering; once a versioned snapshot is accepted, an unversioned legacy snapshot cannot overwrite it.
- Legacy feeds without event versions use strictly increasing `sequenceNo` values when available; innings changes establish a fresh comparison baseline.

## OBS scene-snapshot recovery regression coverage

The automated OBS WebSocket suite also verifies both failure boundaries:
- An initial connection that completes the WebSocket identification handshake but cannot load `GetSceneList` closes the partial socket and ends in `DISCONNECTED`; it must not leave a ghost connected session or schedule an automatic retry.
- A reconnect that identifies successfully but cannot load `GetSceneList` closes that partial socket, remains in `RECONNECTING`, and schedules another capped-backoff retry. Recovery is not announced until a valid scene snapshot is received.

These are simulated WebSocket contract tests. They do not replace a real OBS/vMix workstation and network-interruption rehearsal.

## Automated checks

Run from the frontend repository:

```bash
npm ci
npm run format:check
npm run typecheck
npm run test
npm run build
```

The CI run on this PR is the authoritative automated result. Do not treat the manual scenarios below as passed until someone runs and records them against a deployed/staging environment.

## Manual certification matrix

| Scenario | Procedure | Expected result |
|---|---|---|
| OBS reconnect | Disconnect OBS network briefly, then restore it | Controller shows reconnecting, then restores scenes and current scene |
| Intentional disconnect | Click Disconnect in OBS controller | No automatic reconnect; credentials/config remain intentionally cleared according to existing behavior |
| Score version ordering | Deliver a newer score, then replay a duplicate, older, and unversioned snapshot | Duplicate/older/unverifiable snapshots are ignored before rendering |
| Legacy sequence ordering | Deliver sequence 10, then 10, 9, and 11 | Duplicate/older sequence snapshots are ignored; sequence 11 is rendered |
| Overlay API outage | Stop backend after overlay has loaded a score | Overlay shows STALE DATA, not a false LIVE state |
| API recovery | Restart backend | Next successful poll restores LIVE DATA and current score |
| Two-device scoring | Score from device A; observe overlay on device B | Same committed score and version appear without manual refresh |
| Offline scorer | Disconnect scorer network, enter supported offline actions, reconnect | Pending actions reconcile without duplicate deliveries or score regression |
| Latency/load rehearsal | Run a representative match with OBS and at least two viewers | Record event-to-overlay latency, reconnect time, CPU/memory, and any missed/duplicate events |

## Certification record

- Automated CI: pending until GitHub Actions completes for the final PR head SHA.
- Manual multi-device / live-network scenarios: operator sign-off required.
- Production release: do not promote until the manual certification matrix is completed on the target deployment.


## OBS request-timeout and late-response regression coverage

The OBS WebSocket suite now verifies request lifecycle isolation:
- A request that receives no response is rejected after the configured eight-second timeout, while the identified WebSocket remains connected and can serve a subsequent request.
- A response arriving after its request timed out is ignored because its correlation entry has been removed; it cannot resolve or overwrite a newer in-flight request.

These tests use a simulated WebSocket and a controlled clock. They validate client-side request correlation and timeout handling, not real OBS availability or end-to-end broadcast latency.


## Legacy live-score event ordering

The scorer's STOMP socket now applies the same monotonic ordering contract to legacy feeds:
- Versioned events must have a strictly newer `eventVersion`; after a versioned event is accepted, unversioned frames are ignored because they cannot prove freshness.
- Before versioned events are available, legacy events with `sequenceNo` must be strictly increasing. Duplicate and older sequence numbers are ignored.
- Once sequence ordering is observed, unsequenced legacy frames are ignored rather than being allowed to overwrite the latest known state.
- Both ordering baselines reset when the scorer switches innings.

The regression suite exercises duplicate, out-of-order, missing-sequence, versioned-to-legacy downgrade, and innings-reset cases. These are deterministic client-side contract tests; they do not replace the real two-device broadcast rehearsal.


## Public broadcast reconciliation contract regression coverage

The public live-score service regression suite exercises critical cross-consumer delivery boundaries:
- Public viewers subscribe to the public innings destination, separate from the authenticated scorer destination.
- A REST recovery response already in flight cannot overwrite a newer WebSocket event when it returns late.
- Multiple version gaps received during one in-flight recovery are coalesced into a follow-up authoritative snapshot, avoiding parallel recovery storms while still catching up to the newest version.
- Existing multi-viewer coverage verifies independent public viewers receive the same authoritative event and reject stale versions.

These are deterministic Angular HTTP/STOMP contract tests. They validate client-side public broadcast synchronization and recovery, but are not a deployed-backend/browser/OBS multi-device E2E rehearsal. The manual certification matrix above remains required for production sign-off.


## Chromium broadcast browser regression suite

The frontend CI now runs a real Chromium browser against the Angular development server with deterministic public API fixtures:
- Public match centre loads the match, discovers its current innings, and renders the authoritative score snapshot.
- OBS broadcast overlay loads the broadcast-state endpoint and renders the same innings score, batting team, and over in its strip graphic.
- Public match centre recovers and renders the score when the first innings snapshot request returns HTTP 503 and the subsequent retry succeeds.

The Playwright suite is intentionally isolated from the application dependency lockfile: CI installs a pinned test runner without modifying the product dependency manifest. API responses are mocked, so this suite validates browser routing, Angular rendering, and client retry behavior, not backend scoring writes, authenticated scorer sessions, a live STOMP server, two physical devices, or an actual OBS/vMix capture session. Those remain separate integration/manual certification requirements.

## Local OBS relay ordering

The OBS overlay now maintains an ordering baseline for the scorer's local BroadcastChannel/WebSocket relay independently of the rendered score subscription. This matters when a sponsor-only overlay does not subscribe to the score stream, or when OBS reconnects and the relay replays buffered messages.

- Duplicate and older versioned relay snapshots are rejected before changing the visible innings snapshot or marking the feed as local.
- After a versioned local snapshot is accepted, an unversioned relay message cannot downgrade it.
- Legacy relay snapshots use strictly increasing `sequenceNo` values when sequence ordering is available.
- The ordering baseline resets when the local relay changes innings.
- Automated component tests cover duplicate, stale, unversioned downgrade, and legacy sequence ordering cases.

This remains client-side relay contract coverage; it does not replace the two-device and OBS network-interruption rehearsal in the manual certification matrix.


## OBS browser-level broadcast-state recovery certification

The Chromium suite now also injects a temporary HTTP 503 into the OBS overlay's first
`/broadcast-state` request and verifies that the overlay retries and renders the recovered
authoritative snapshot (team, runs/wickets, and over). This specifically closes the previous
coverage gap where only the public match-centre score endpoint's first-request failure was
tested.

The scenario uses deterministic mocked HTTP responses. It verifies browser routing, retry,
and overlay rendering; it does not simulate an actual broker outage, live STOMP reconnect,
physical network packet loss, or a running OBS/vMix encoder. Those remain manual/staging
certification items.


## STOMP reconnect subscription restoration and stale-session fencing

The scorer socket and public viewer now explicitly invalidate callbacks from a dropped STOMP
connection. On WebSocket error/close, the current subscription is released; when STOMP reconnects,
the client re-subscribes to the same innings destination. Public viewers also request a fresh
authoritative REST snapshot after the subscription is restored.

Automated regression tests simulate a reconnect on the same STOMP client and verify:
- the scorer re-subscribes to the authenticated innings destination;
- the public viewer re-subscribes to the public innings destination and reconciles a REST snapshot;
- callbacks captured by the dropped connection cannot inject a higher, stale-session event version;
- current-session events continue from the recovered authoritative version without score rollback.

These are deterministic STOMP client contract tests. They do not claim a live RabbitMQ outage,
real packet loss, or physical multi-device/OBS staging rehearsal.


## Independent public viewer and OBS browser parity

The Chromium broadcast suite now opens two independent browser pages with separate STOMP
connections: the public Match Centre and the OBS strip overlay. Both begin from the same
REST innings snapshot, then receive the same simulated public-topic delivery event. The
suite verifies both render the committed score revision and both reject a duplicate event
version carrying a conflicting score plus a delayed older revision.

This closes a browser-level consumer-parity gap using two independent clients and real
Angular rendering. The WebSocket/STOMP server is simulated by Playwright and the REST
fixtures are deterministic; it is not a live RabbitMQ/backend scoring integration. Backend
CI separately covers real API/PostgreSQL/STOMP publication and network recovery. A combined
staging rehearsal with physical scorer, two viewer devices, and OBS/vMix remains required
before production certification.

The two-page browser test uses isolated browser contexts, so cookies, local storage, and WebSocket sessions are not shared between the public Match Centre and OBS overlay consumers.

Both browser clients are expected to reject non-increasing eventVersion values independently; one consumer's successful update does not mask a stale second consumer.

The browser-level parity check asserts the same visible revision independently in each consumer, rather than inferring parity from a shared page state.

The browser test fixture deliberately models only the public STOMP contract; authenticated scorer authorization remains covered by backend integration tests.

The independent browser regression remains deterministic and does not create, mutate, or deploy a real match.

The Playwright fixture pins the STOMP origin to the local Angular test server so no external backend or broker is contacted.

The simulated STOMP publisher uses the protocol's required blank-line header/body separator and accepts both CONNECT and STOMP negotiation frames.


### Browser WebSocket isolation

The independent public viewer/OBS browser scenario intercepts the STOMP `/ws` endpoint independent of host, so the test cannot reach a configured remote deployment. The overlay's optional local OBS relay endpoint (`127.0.0.1:8765/ws`) is isolated separately and does not participate in this authoritative public-feed assertion. Both pages receive their own STOMP connection and subscription; each receives the same version-25 event followed by a conflicting duplicate and a delayed version-24 event.


## Live backend-to-browser certification workflow

A separate manual GitHub Actions workflow, **Live Backend Broadcast Certification**, now provides a real staging check instead of relying only on the mocked Chromium fixtures above.

1. Open the workflow in GitHub Actions and start it while the selected match is still at the supplied initial score.
2. Provide the staging frontend origin, match ID, initial score, and expected score.
3. After the workflow starts and both browser pages load, record the scoring action in the real scorer.
4. The runner opens two isolated Chromium contexts: public Match Centre and the OBS strip overlay. It reads the initial public broadcast snapshot, captures each browser's real STOMP frames, and waits for both pages to render the expected committed score.
5. It requires both browsers to receive the same newer event version and event ID, and checks that the received score matches the expected runs/wickets.

The workflow is read-only against public match endpoints; it does not create a match, score a delivery, or require scorer credentials. It must be run against a live staging deployment and an operator must perform the scoring action while it is waiting. It is not part of normal pull-request CI because a real live match and a timed operator action are required. The ordinary frontend CI syntax-checks the test and config files.

The reported update wait duration is an end-to-end test observation, not a production latency SLO. This workflow does not certify OBS/vMix capture output, physical mobile devices, network packet loss, or broker failover; the backend CI and staging operator matrix cover those separate boundaries.


## Live staging STOMP subscription certification hardening

The manual live-backend browser workflow now verifies the transport contract before it waits for the scorer action:

- Both independent Chromium pages must receive a STOMP `CONNECTED` frame.
- Both pages must send a `SUBSCRIBE` frame to the exact public innings destination derived from the authoritative initial snapshot.
- Incoming `MESSAGE` frames are accepted only when their STOMP destination, match ID, and innings ID match the selected live match. Private-topic or unrelated STOMP traffic cannot satisfy the public viewer assertion.
- The workflow prints a clear `READY` line only after both browser sessions are subscribed, so the operator knows when to record the scoring action.
- A Node built-in test suite covers STOMP frame parsing (CRLF, headers, body, malformed frames) independently of a live match.
- The isolated Playwright install disables package-lock writes. Workflow inputs reject non-origin URLs, non-UUID match IDs, malformed scores, and unreasonable timeouts before launching browsers.

This is still a manual staging workflow: it does not create or score matches, and a human scorer must perform the delivery after the READY line. A green pull-request CI validates the parser and browser test syntax; it does not claim that a live staging rehearsal has run.


## Live staging browser network-reconnect certification

The manual `Live Backend Broadcast Certification` workflow now verifies an actual browser-network interruption against the deployed staging origin:

1. Match Centre and OBS strip open in separate browser contexts and subscribe to the same public innings topic.
2. An operator records the first score; both pages must render and receive the same committed event ID and version.
3. Playwright takes both browser contexts offline and requires both WebSocket connections to close.
4. Playwright restores network access and requires each independent client to establish a new STOMP connection and send a fresh SUBSCRIBE to the same innings topic.
5. The workflow prints `READY_AFTER_RECONNECT`; the operator records a second score.
6. Both pages must render that second score and receive the same newer committed event ID and version.

The workflow records observed browser reconnect duration. It is a staging observation, not a production latency SLO. It does not restart RabbitMQ or the backend process; broker/backend restart and physical OBS/vMix capture remain separate operator checks. PR CI validates source formatting, JavaScript syntax, and the Angular build; only a manually dispatched run against staging certifies the live backend path.
