# Event-card visuals (plays you can see) — Plan Brief

> Full plan: `context/changes/event-card-visuals/plan.md`
> Research: `context/changes/event-card-visuals/research.md`

## What & Why

Right now it is hard to notice when somebody plays an event card, especially the computer: the board just changes. This change makes every play visible:
- each card is revealed face-up;
- damage, trap and heal effects travel visibly to their targets, and area effects sweep across the boards;
- both sides' attacks, the computer's draws and budget gains all animate.

The animations take time, so computer replay steps wait for them and every card the player plays adds 7 s to their turn.

## Starting Point

The server already logs structured effects and attacks, but sends them only as log text. The SPA animates only the player's own attack, by diffing HP before and after. During the computer's turn the board swaps state every 700 ms with no visuals. The computer's hand is a row of card backs in the left side column.

## Desired End State

Every response and every computer replay step carries an ordered `actions` list and an `fxMs` duration. The table plays them back:

| Play | What you see |
|---|---|
| Every card play | Face-up card at the board centre for about 0.8 s |
| Damage, single target or hero | Red-orange bolt |
| Trap | Violet orb, a chain ring, then a lasting chain marker that breaks free on expiry |
| Heal | Green beam, sparkles and `+N` |
| Area effects | Sweep over the affected boards |
| Attacks | Lunge and hit, the same for both sides |
| Computer draws | Fly into a face-down hand at the top edge |
| Budget gains | Glow and `+N` |

The server's deadline allows exactly the playback, and the countdown shows `+7 s` per card played (at most a 90 s turn).

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
| --- | --- | --- | --- |
| Data source | Server sends typed `actions` per response/step | Only the server knows targets; diffing fails on kills, no-op heals and the end-of-turn damage reset | Research + Plan |
| Per-target outcomes | Two new FX-only domain events (character health, budget), hidden from the log | Area effects and budget changes are not logged today; log texts must not change | Plan |
| Attacks | Computer attacks animated like the player's | User: "both attacks the same way" | Research follow-up |
| Reveal | Every card, both sides, board centre, about 0.8 s; projectile starts from the card | User choice | Plan Q |
| Area effects | Sweep | User choice | Research follow-up |
| Projectiles and heal | Damage: bolt, `--color-danger`. Trap: violet orb plus chain ring. Heal: green beam plus sparkles | Distinct in shape and colour; pure CSS/SVG | Plan Q |
| Trap | Lasting chain marker until expiry, then a short break-free cue | User choice | Plan Q |
| Replay timing | Server computes `fxMs` per step from one timing table; the page waits exactly that long | Deadline and playback cannot drift apart | Plan Q |
| Time bonus | 7 s per card played (characters and events), playable turn capped at 90 s; attacks and end turn add nothing | Predictable; protects the 15-minute match | Plan Q |
| Countdown sync | `turn.bonusSeconds`; the page adds the difference | No reliance on the client clock | Plan |
| Opponent hand | Moved to the top edge (Hearthstone-style); the side column keeps only the deck | User choice; draws fly visibly into it | Plan Q |
| Delivery | One change, 6 phases | User choice | Plan Q |

## Scope

**In scope:**
- Server: the action projection, the FX-only events, the timing table, the deadline allowance, and the card-play bonus with its cap.
- SPA:
  - FX layer in `match-table/fx/` (the attack FX move there)
  - reveal, bolt, orb, beam, sweep, and the abilities' bolt or beam
  - trap marker and break-free cue
  - attacks for both sides
  - the computer's draws and the top-edge hand
  - budget cue
  - waiting replay, countdown bonus
  - heal and trap colour tokens
- Regenerated screenshot baselines.

**Out of scope:**
- No new log lines.
- No replay skip or speed-up.
- No bonus for attacks.
- No visuals for burned cards, non-trap expiries or modifier-only effects (they get the reveal only).
- No screen-reader announcements of plays.
- No FX screenshot baselines.
- No full split of `match-table.ts` (only the FX move out).

## Architecture / Approach

```
MatchEngine → MatchEvent log (+ CharacterHealthChanged, BudgetChanged)
   → MatchView: actions = projection of the move's log fragment, durationMs/fxMs from FxTimings
   → MatchService: deadline = Σ step fxMs + 45 s + grace; +7 s per card play (bonus ≤ 45 s)
SPA: show(view) → FxPlayer.play(actions, before, apply-at-impact) → app-fx-layer + [appFx] cues + floats
     replay: step i shown for steps[i].fxMs; countdown limit = 45 + bonusSeconds
```

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Server — action list | `actions` on responses and steps; hidden opponent draws | Silent events shifting `logSize`/the log cap |
| 2. Server — timing and bonus | `durationMs`/`fxMs`, deadline = playback, +7 s per card (cap 90 s), `bonusSeconds` | Deadline and SPA wait disagreeing |
| 3. SPA — FX layer | `FxPlayer` and overlay, attacks for both sides, waiting replay, countdown bonus | Rewriting a large component's FX without regressions |
| 4. SPA — card visuals | Reveal, bolt, orb, beam, sweep, abilities, trap marker | Getting state-at-impact ordering right (kills, new cards) |
| 5. SPA — hand, draws, budget | Top-edge opponent hand, computer draw fly-in, budget cue | Board layout at 1280×720 |
| 6. Baselines and tune | Updated fixtures, 24 regenerated baselines, tuned timings | Screenshot churn; feel of the pacing |

**Prerequisites:** none beyond the current `main`. The branch currently is `card-art-cartoon`; start from an up-to-date main or rebase.
**Estimated effort:** about 6–8 sessions; Phases 3–4 are the largest.

## Open Risks & Assumptions

- **Assumption:** the user's "this animation until the effect expires" refers to the trap, a lasting marker until expiry. It was confirmed in planning (break-free cue chosen).
- **Assumption:** the 90 s cap applies to the playable turn (45 s base + bonus), excluding replay and grace.
- **Risk:** the timing table's starting values may feel slow. They are tuned in Phase 6, and changing them in one place keeps the server and the SPA in step.
- **Risk:** WAAPI is not driven by Playwright's fake clock, so the FX are verified by unit specs and by hand, not by screenshots.

## Success Criteria (Summary)

- Without reading the log, a player notices every card the computer plays, what it targeted and what it did.
- The animations never cost the player playing time: the server never ends a turn before the visible countdown.
- All CI gates are green, with reviewed screenshot baselines.
