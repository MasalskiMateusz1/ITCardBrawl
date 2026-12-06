# Repository Guidelines

ItCardBrawl is a browser card game. It has a Spring Boot 4 / Java 21 JSON API (`src/`) and an Angular 22 SPA (`frontend/`). In production the SPA ships inside the Spring jar as a single Docker image.

## Hard Rules

- Put every backend endpoint under `/api/**`. Path-based security must use the decoded path, never `getRequestURI()`. `BackendRoutesTests` enforces this. See @context/foundation/lessons.md.
- Game rules and the opponent live in Java (`game/`). Keep the SPA thin.
- Never hardcode UI text. Add each string to `frontend/src/app/i18n/messages.ts` and to both `pl.ts` and `en.ts`.
- Every `name`/`description`/`text` in `src/main/resources/game/factions.json` needs both `pl` and `en`. The app refuses to start otherwise.
- Never commit `.env.properties` (OAuth secrets). Copy it from `.env.properties.example`.

## Project Structure

- Backend `com.example.itcardbrawl`: `api/` (controllers, views), `config/` (security, locale), `game/` (domain, catalog), `web/` (SPA fallback).
- Frontend `frontend/src/app/`: one folder per screen (`lobby/`, `new-match/`, `match-table/`, `sign-in/`) plus `i18n/` and `game/`.
- `context/` holds the planning workflow: `foundation/` (PRD, roadmap, lessons), `changes/<id>/` (active plans), `archive/`.
- Deployment: @Dockerfile, `deploy/` (@deploy/README.md).

## Commands

- `./mvnw -B verify` runs the backend tests (CI gate). Docker must be running: tests use a Testcontainers PostgreSQL 19.
- `./mvnw spring-boot:run` starts the API on :8080. Docker must be running: it starts PostgreSQL from the root `compose.yaml`. It needs OAuth credentials; see @frontend/README.md.
- `cd frontend && npm start` starts the dev server on :4200, proxying `/api` and `/oauth2` (@frontend/proxy.conf.json).
- `cd frontend && npx ng test --watch=false` runs the frontend tests (CI gate).
- `cd frontend && npm run build` runs the production build (CI gate).

## Coding Style

- Code comments and javadoc are in English everywhere (Java, TypeScript, config, Docker, CI, scripts). Runtime text stays Polish: validation and exception messages, log and CI step messages, test `.as(…)` descriptions.
- Java: tabs.
- API errors: a controller's own errors use a local `@ExceptionHandler` returning `ErrorView(message)`. An error the SPA must tell apart, or one shared by several controllers, carries a stable `code` that the SPA maps to i18n (deck errors: `DeckErrorView` via the global `DeckExceptionHandler`).
- TypeScript: Prettier (@frontend/.prettierrc, width 100, single quotes), 2-space indent.
- Angular: standalone components with signals, split into `name.ts/.html/.css/.spec.ts` per file. Small presentational components with no logic of their own (a few lines of markup) may keep an inline template and rely on their parent's spec; components with logic get the full split and their own spec. Interceptors are functional (`HttpInterceptorFn`).

## UI

- Every screen owns its header and the full viewport. The app shell renders only the router outlet.
- Use the `.btn*` classes from @frontend/src/styles.css for every button and button-like link. Check `ui/` (`card`, `card-back`, `brand-mark`, `notice`) before creating a component.
- Colours, radii, fonts, spacing and shadows come from the tokens in @frontend/src/styles.css. No literal colours, sizes or px values in component CSS: add a role-named token to `styles.css` first.
- Faction looks come from the `data-faction` attribute plus `--faction-*` properties. Never name a faction hex or background file in a component.
- Render cards with `ui/card`. No per-screen card markup.
- The visual gate is the Playwright screenshot suites `frontend/e2e/screens.spec.ts` and `frontend/e2e/match-board.spec.ts`. Baselines are Linux-only: check or regenerate them with `npm run e2e:linux` (Docker).
- Assets referenced by CSS live under `frontend/src/` (e.g. `frontend/src/assets-media/`) and are referenced via `url()` from `styles.css`. The build emits them under `/media/`.
- Card art lives in `frontend/public/media/cards/<cardId>.webp`. No other naming and no art field in the data. The Card component is the only place that builds that URL.

## Testing

- Backend tests use JUnit plus MockMvc (`*Tests.java` in `src/test/java`). Run a single class with `./mvnw -B test -Dtest=MatchControllerTests`.
- Frontend tests use Vitest via `ng test` with co-located `*.spec.ts` files. Run a single file with `--include src/app/<path>.spec.ts`.
- jsdom reports `en-US`. Specs that assert Polish must store `pl` under `LANGUAGE_STORAGE_KEY` before the first `TestBed.inject` and clear `localStorage` in `afterEach`.
- HTTP specs call `httpTesting.verify()` in `afterEach`.

## Commits

- Conventional Commits scoped to the change id, in English (subject and body), e.g. `feat(<change-id>): Match table (p4)`. Translate a Polish phase title for the subject. Also used: `fix`, `chore(archive)`, `docs(roadmap)`.
- CI (@.github/workflows/ci.yml) runs on PRs and on `main`. Each push to `main` builds the image and deploys automatically.
