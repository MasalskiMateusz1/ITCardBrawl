# ItCardBrawl

Przeglądarkowa gra karciana dla ludzi z IT na wieczór po pracy. Dwie frakcje — **Developers** i **Testers** — zagrywają karty postaci (Junior Dev, Senior…) i wydarzeń („Nagła zmiana założeń projektowych”) z humorem rozpoznawalnym tylko dla kogoś z branży. Krótka partia (≤ 15 min), bez instalacji: przeciwko komputerowi albo ze znajomym.

**Produkcja:** https://game.itcardbrawl.com
Logowanie kontem GitHub lub Google.

## Co potrafi

- Logowanie zewnętrznym kontem (OAuth2: GitHub, Google).
- Partia przeciwko komputerowi, który ocenia sytuację na stole i pokazuje powód każdego ruchu.
- Partia ze znajomym (PvP) przez kod lub link zaproszenia, z odliczaniem tury.
- Własne talie (deck builder) zapisywane w bazie, z walidacją reguł talii.
- Tryb samouczka z mentorem.
- Interfejs po polsku i po angielsku (także treść kart).

Reguły gry i przeciwnik żyją w Javie (`src/main/java/.../game/`); SPA tylko wyświetla stan i wysyła ruchy.

## Stack

| Warstwa | Technologia |
| --- | --- |
| Backend | Java 21, Spring Boot 4 (JSON API pod `/api/**`), Spring Security OAuth2 |
| Dane | PostgreSQL 19, Spring Data JPA, Flyway |
| Frontend | Angular 22 (standalone components, signals) |
| Testy | JUnit + MockMvc + Testcontainers, Vitest, Playwright (e2e + screenshoty) |
| CI/CD | GitHub Actions → obraz w GHCR → deploy po SSH na VPS (Docker Compose + Caddy/TLS) z automatycznym rollbackiem |

Uzasadnienie wyboru: [`context/foundation/tech-stack.md`](context/foundation/tech-stack.md).

## Uruchomienie lokalne

Wymagania: Java 21, Node 24, Docker (PostgreSQL startuje z `compose.yaml`, testy używają Testcontainers).

```bash
cp .env.properties.example .env.properties   # uzupełnij klientów OAuth, zob. frontend/README.md
./mvnw spring-boot:run                       # API na :8080
cd frontend && npm install && npm start      # SPA na :4200 (proxy do /api i /oauth2)
```

Szczegóły konfiguracji OAuth: [`frontend/README.md`](frontend/README.md). Produkcja: [`deploy/README.md`](deploy/README.md).

## Testy i CI

```bash
./mvnw -B verify                              # backend (Docker musi działać)
cd frontend && npx ng test --watch=false      # frontend
cd frontend && npm run e2e                    # Playwright
```

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) uruchamia na każdym PR i pushu do `main`: testy backendu (z raportem symulacji balansu frakcji), testy i build frontu, e2e w Playwright. Push do `main` buduje obraz i wdraża go automatycznie.

## Jak powstał — workflow z AI

Projekt powstał w ramach 10xDevs, z agentem AI (Claude Code) i skillami 10x. Cały proces jest zapisany w [`context/`](context/):

- [`context/foundation/`](context/foundation/) — fundament: `shape-notes.md` → [`prd.md`](context/foundation/prd.md) → [`roadmap.md`](context/foundation/roadmap.md), do tego `tech-stack.md`, [`test-plan.md`](context/foundation/test-plan.md), `test-stack.md` i [`lessons.md`](context/foundation/lessons.md) (reguły wyciągnięte z błędów).
- [`context/archive/`](context/archive/) — każda zakończona zmiana: `change.md`, research, plan z fazami i postępem, review implementacji.
- [`context/changes/`](context/changes/) — zmiany w toku.
- [`AGENTS.md`](AGENTS.md) — instrukcje dla agentów: twarde reguły, komendy, styl, zasady UI i testów.

Każda zmiana przeszła tę samą ścieżkę: `/10x-new` → `/10x-research` → `/10x-plan` (+ `/10x-plan-review`) → `/10x-implement` → `/10x-impl-review` → `/10x-archive`.

### Oś czasu

| Data | Etap |
| --- | --- |
| 16.11 | Shape, PRD, wybór stacku, szkielet SPA ↔ API |
| 18–19.11 | Logowanie OAuth, pipeline deployu, wybór frakcji i stół |
| 20.11 | **Pierwsza pełna partia przeciwko komputerowi** (north star z PRD) |
| 21–22.11 | Karty wydarzeń, sensowny przeciwnik, pełne zbalansowane talie — **MVP (milestone M-1) zamknięty 22.11** |
| 22–28.11 | Produkcyjny UI, pozostałe ekrany, wizualizacja kart wydarzeń |
| 03–05.12 | PvP ze znajomym; testy kontraktu synchronizacji, kolejkowania i niezmienników reguł |
| 06.12 | Tryb samouczka, deck builder z PostgreSQL |
