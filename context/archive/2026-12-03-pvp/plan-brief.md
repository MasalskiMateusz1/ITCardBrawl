# PvP between two signed-in players — Plan Brief

> Full plan: `context/changes/pvp/plan.md`
> Research: `context/changes/pvp/research.md`

## What & Why

Two signed-in players should be able to play a match against each other, not only against the computer.
The player invites a friend with a code or link, and both play live, each from their own side. The PRD had
parked PvP as "v2". This change un-parks it, limited to invite-code play between friends.

## Starting Point

The rules engine already handles either side. Everything around it assumes one human (`PLAYER`) against an
in-process computer:
- matches stored per player
- the computer turn run inside the human's REST request
- views, logs and timer built only for `PLAYER`
- no push channel

The SPA's table applies any view it gets, but it is wired to request/response, and its 129-test spec mocks
HTTP URLs.

## Desired End State

- **Invite.** "Play a friend" gives a host a 6-character code and a `/join/<code>` link. The friend opens it,
  signing in first if needed, and picks a faction.
- **Table.** Both players see their own hand, the opponent's name, avatar and countdown, and each other's
  moves within about a second.
- **End of match.** Matches end by HP, empty deck, resign, or abandonment (3 timed-out turns in a row).
- **One transport.** Computer matches use the same STOMP channel. The REST move endpoints are gone.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
|---|---|---|---|
| Pairing | Invite code + `/join/<code>` link | Fits "author and a handful of friends" with no user directory | Plan |
| Coexistence | One active match per user (computer or PvP) | Keeps the SPA's single `/match` + `GET /current` contract | Plan |
| Realtime channel | WebSocket (STOMP), raw WS at `/api/ws` | User's choice of lowest latency; `/api/**` rule | Plan |
| Push payload | Full per-viewer view per recipient | No extra fetch; each push masked for its viewer | Plan |
| Moves | Sent as STOMP messages with a `requestId` | User's choice of a single realtime channel | Plan |
| Computer mode | Migrated to STOMP; REST move endpoints removed | One transport, one code path | Plan |
| Turn timeouts | Server sweep every 500 ms, same 45 s + bonus for both humans | Matches progress even with the AFK tab closed | Plan |
| Forfeit | Resign button + 3 consecutive own-turn timeouts = abandonment | Matches never stay stuck; disconnects don't forfeit (deploys drop sockets) | Plan |
| Identity | Opponent's name + avatar in PvP only | Friends recognise each other; reuses `/api/me` logic | Plan |
| Factions | Each picks; mirror allowed | Reuses the existing picker; no blocking rule | Plan |
| Invites | Single-use, cancelable, 15-min expiry, one live per host | No orphaned in-memory invites | Plan |
| Reconnect / deploys | Auto-reconnect + resync; restart still ends matches | No DB; same accepted trade-off as today | Plan / Research |
| Docs | PRD Non-Goals + roadmap updated in Phase 1 | Keep foundation docs truthful for reviews | Plan |
| CSRF on CONNECT | `csrfChannelInterceptor` bean = raw `CsrfChannelInterceptor` | SPA cookie token is raw; Spring's default expects a masked one | Plan (research) |
| User routing | Handshake principal implements `DestinationUserNameProvider` | Keeps the `registrationId:name` player key | Plan (research) |

## Scope

**In scope:**
- viewer-relative backend and match-id store
- STOMP backend and security
- SPA transport seam and STOMP client with reconnect
- removing the REST move endpoints
- invites, two-faction matches, sweeper, resign, abandonment, opponent identity
- lobby, invite, wait and join screens, return URL through sign-in
- pl/en strings, unit, channel and E2E tests
- PRD and roadmap edits

**Out of scope:**
- persistence (deploys still end matches)
- public queue, online list, friends
- disconnect-based forfeit, SockJS
- spectators, rematch, chat, ranking
- multi-instance broker

## Architecture / Approach

The engine keeps absolute sides. Every boundary (view, log, actions, targets, timer) translates by an
explicit `viewer` side, so the SPA's "`PLAYER` = me" holds for both humans. The store is keyed by match id
with a player→match index and per-side `Participant` (Human or Computer).

The flow for a move:
1. Moves arrive at `@MessageMapping("/app/match.*")`.
2. The service applies the move as the caller's side and runs the computer if it is next.
3. A `MatchPublisher` sends each human member their own `MatchView` on `/user/queue/match`. The mover's push
   echoes the `requestId`.

A 500 ms sweep ends expired turns and invites.

On the SPA side, a `MatchTransport` seam lands first (HTTP-backed, spec moved to a fake). STOMP then
replaces HTTP behind it without touching the table spec.

## Phases at a Glance

| Phase | What it delivers | Key risk |
|---|---|---|
| 1. Docs + viewer-relative backend | Match-id store, per-viewer rendering; computer mode unchanged | Missing one hard-coded `PLAYER` → hidden-info leak or wrong side |
| 2. STOMP backend | `/api/ws`, message security, CSRF fix, handlers, publisher | Raw-vs-masked CSRF and `DestinationUserNameProvider` behaviour (proved by channel tests) |
| 3. SPA transport seam | `MatchTransport` over HTTP; table + about 84 spec expectations moved to a fake | Large spec rewrite; replay/queue regressions |
| 4. Computer mode on STOMP | stompjs transport, reconnect + resync, REST move endpoints removed | WS through Caddy/Origin in prod; reconnect edge cases |
| 5. PvP backend | Invites, two-human matches, sweeper, resign, abandonment, identity | First background job; races between sweep and moves (CAS) |
| 6. PvP SPA + E2E | Lobby/invite/join screens, return URL, opponent timer, resign, i18n, WS-mocked E2E | Two-account manual testing; screenshot baselines |

**Prerequisites:** two OAuth accounts (GitHub/Google) for manual two-browser tests; `.env.properties` set up
locally.
**Estimated effort:** about 6–9 sessions across 6 phases. Phases 3 and 4 are the riskiest because of the
spec migration and transport switch.

## Open Risks & Assumptions

- Phase 2 tests must confirm two research inferences: raw-token CSRF on CONNECT, and
  `DestinationUserNameProvider` delivery in Framework 7.
- Caddy proxies WS upgrades by default and closes them on `caddy reload`. The client reconnects; verify
  after the first production deploy.
- Removing the REST move endpoints is irreversible within this change. A rollback means reverting Phases 4–6.
- Every deploy to `main` still ends in-progress PvP matches for both players (accepted).

## Success Criteria (Summary)

- Two friends on different accounts can invite, join and finish a match against each other, each seeing
  only their own hand and the other's moves live.
- An idle or departed opponent cannot freeze a match: turns time out on the server, and 3 in a row lose.
- Computer matches play exactly as before, now over the same socket.
