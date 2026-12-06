# Produkcja — runbook

Ręczna, odtwarzalna instrukcja postawienia serwera produkcyjnego ItCardBrawl. Architektura: jeden VPS z Docker Compose — kontener `app` (Spring Boot z SPA w jarze, obraz z GHCR) za Caddy (TLS z Let's Encrypt) oraz `postgres` (PostgreSQL 19, talie graczy). Pliki w tym katalogu:

| Plik | Rola |
| --- | --- |
| `compose.yaml` | usługi `app` i `postgres` (bez publikowanych portów) oraz `caddy` (80/443) |
| `db.env.example` | wzór `db.env` (baza, użytkownik i hasło Postgresa) |
| `Caddyfile` | `{$APP_DOMAIN}` → `reverse_proxy app:8080` |
| `deploy.sh` | wdrożenie tagu z automatycznym powrotem do poprzedniej wersji; `rollback` |
| `logrotate-docker` | rotacja logów kontenerów: codziennie, 30 dni (instalowany ręcznie w `/etc/logrotate.d/`) |

Na serwerze leżą w `/opt/itcardbrawl` razem z plikami spoza repo: `app.env` (sekrety aplikacji), `db.env` (hasło bazy), `.env` (`APP_DOMAIN`, `APP_TAG`) i `.previous_tag` (stan `deploy.sh`). Te cztery są git-ignorowane i nigdy nie trafiają do repo.

## 1. VPS

1. Wybierz VPS z **Ubuntu LTS** (np. 24.04) i **co najmniej 2 GB RAM** (JVM i PostgreSQL w kontenerach; obraz nie jest budowany na serwerze). Zapisz publiczny adres IP.
2. Zaloguj się jako `root` (albo użytkownik z `sudo`) i zaktualizuj system:

   ```bash
   apt update && apt -y full-upgrade
   apt -y install unattended-upgrades
   dpkg-reconfigure -plow unattended-upgrades
   ```

3. Firewall — tylko SSH, HTTP, HTTPS (HTTP/3 to UDP 443):

   ```bash
   ufw allow 22/tcp
   ufw allow 80/tcp
   ufw allow 443/tcp
   ufw allow 443/udp
   ufw enable
   ```

   Uwaga: porty publikowane przez Dockera omijają reguły `ufw` — dlatego `compose.yaml` publikuje wyłącznie porty Caddy, a `app` jest dostępny tylko w sieci compose.

4. Docker Engine + compose plugin z oficjalnego repozytorium Dockera (https://docs.docker.com/engine/install/ubuntu/):

   ```bash
   apt -y install ca-certificates curl
   install -m 0755 -d /etc/apt/keyrings
   curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
   echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" > /etc/apt/sources.list.d/docker.list
   apt update && apt -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
   docker compose version
   ```

   Rotacja logów kontenerów — codziennie, trzymane 30 dni wstecz. Docker sam rotuje logi tylko po rozmiarze, więc robi to `logrotate` hosta (plik `logrotate-docker` z tego katalogu; `copytruncate`, bo Docker trzyma plik logu otwarty):

   ```bash
   # skopiuj deploy/logrotate-docker na serwer, potem jako root:
   install -m 644 logrotate-docker /etc/logrotate.d/docker-containers
   logrotate --debug /etc/logrotate.d/docker-containers   # sprawdzenie skladni (na sucho)
   ```

   `logrotate.timer` w Ubuntu uruchamia rotację raz dziennie.

5. Użytkownik `deploy` (logowanie wyłącznie kluczem SSH, w grupie `docker`). Na swoim komputerze wygeneruj osobny klucz do wdrożeń (bez hasła — użyje go GitHub Actions):

   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/itcardbrawl_deploy -N "" -C "itcardbrawl-deploy"
   ```

   Na serwerze:

   ```bash
   adduser --disabled-password --gecos "" deploy
   usermod -aG docker deploy
   install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
   # wklej zawartosc ~/.ssh/itcardbrawl_deploy.pub:
   nano /home/deploy/.ssh/authorized_keys
   chown deploy:deploy /home/deploy/.ssh/authorized_keys && chmod 600 /home/deploy/.ssh/authorized_keys
   ```

   Sprawdź `ssh -i ~/.ssh/itcardbrawl_deploy deploy@<IP>`, potem wyłącz logowanie hasłem w `/etc/ssh/sshd_config` (`PasswordAuthentication no`) i `systemctl restart ssh`.

   Grupa `docker` daje uprawnienia równoważne `root` — klucz `deploy` chroń jak klucz administratora.

6. Katalog aplikacji:

   ```bash
   install -d -m 750 -o deploy -g deploy /opt/itcardbrawl
   ```

## 2. Domena

U rejestratora / w DNS domeny dodaj **rekord A** wskazujący na IP serwera (np. `gra.example.com → 203.0.113.10`; rekord AAAA tylko, jeśli serwer ma działający IPv6). Sprawdź propagację: `dig +short gra.example.com`. Caddy uzyska certyfikat dopiero, gdy domena wskazuje na serwer, a porty 80/443 są otwarte.

## 3. Produkcyjne aplikacje OAuth

Produkcja ma **osobne** aplikacje OAuth (aplikacje deweloperskie z `.env.properties` mają callbacki `localhost:4200` i zostają bez zmian).

- **GitHub**: Settings → Developer settings → OAuth Apps → New OAuth App.
  - Homepage URL: `https://<domena>/`
  - Authorization callback URL: `https://<domena>/login/oauth2/code/github`
  - Zapisz Client ID, wygeneruj Client secret.
- **Google**: Google Cloud Console → APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.
  - Authorized redirect URIs: `https://<domena>/login/oauth2/code/google`
  - Na ekranie zgody OAuth (OAuth consent screen) dodaj domenę do autoryzowanych domen; w trybie „Testing” zaloguje się tylko lista użytkowników testowych.
  - Zapisz Client ID i Client secret.

## 4. Konfiguracja na serwerze

Jako `deploy` w `/opt/itcardbrawl`:

```bash
cd /opt/itcardbrawl
cat > app.env <<'EOF'
SPRING_PROFILES_ACTIVE=prod
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
SPRING_DATASOURCE_URL=jdbc:postgresql://postgres:5432/itcardbrawl
SPRING_DATASOURCE_USERNAME=itcardbrawl
SPRING_DATASOURCE_PASSWORD=...
EOF
chmod 600 app.env

cat > db.env <<'EOF'
POSTGRES_DB=itcardbrawl
POSTGRES_USER=itcardbrawl
POSTGRES_PASSWORD=...
EOF
chmod 600 db.env

echo "APP_DOMAIN=gra.example.com" > .env
```

- `app.env` — zmienne środowiskowe kontenera `app`; profil `prod` włącza obsługę `X-Forwarded-*` i cookie `Secure` (`src/main/resources/application-prod.properties`). `SPRING_DATASOURCE_*` wskazują bazę w usłudze `postgres` (host `postgres` w sieci compose).
- `db.env` — zmienne kontenera `postgres` (wzór: `deploy/db.env.example`). Hasło wygeneruj (np. `openssl rand -hex 24`) i wpisz to samo w `POSTGRES_PASSWORD` i `SPRING_DATASOURCE_PASSWORD`; użytkownik i baza też muszą się zgadzać z `SPRING_DATASOURCE_*`. Postgres czyta `db.env` tylko przy pierwszym starcie, na pustym wolumenie: późniejsza zmiana hasła w pliku nie zmienia hasła w bazie (zob. sekcja 7).
- `.env` — zmienne podstawiane w `compose.yaml`: `APP_DOMAIN` ustawiasz ręcznie, `APP_TAG` dopisuje i zmienia `deploy.sh` (nie edytuj go ręcznie poza awarią).

Skopiuj pliki z repo (z katalogu głównego repozytorium na swoim komputerze; w fazie 5 robi to CI):

```bash
scp -i ~/.ssh/itcardbrawl_deploy deploy/compose.yaml deploy/Caddyfile deploy/deploy.sh deploy@<IP>:/opt/itcardbrawl/
ssh -i ~/.ssh/itcardbrawl_deploy deploy@<IP> chmod +x /opt/itcardbrawl/deploy.sh
```

## 5. Sekrety i zmienne GitHuba (dla CD)

Repo → Settings → Environments → **New environment `production`** (opcjonalnie: ogranicz do gałęzi `main`). W tym environment dodaj:

| Rodzaj | Nazwa | Wartość |
| --- | --- | --- |
| secret | `DEPLOY_HOST` | IP albo nazwa serwera |
| secret | `DEPLOY_USER` | `deploy` |
| secret | `DEPLOY_SSH_KEY` | zawartość prywatnego klucza `~/.ssh/itcardbrawl_deploy` |
| secret | `DEPLOY_KNOWN_HOSTS` | wynik `ssh-keyscan -t ed25519 <IP>` (zweryfikuj odcisk z `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` na serwerze) |
| variable | `APP_DOMAIN` | np. `gra.example.com` (smoke test w CI) |

Logowanie serwera do GHCR odbywa się w CI tokenem `GITHUB_TOKEN` bieżącego joba (przez stdin SSH) — na serwerze nie zapisujesz długowiecznego tokenu. Po pierwszym wypchnięciu obrazu sprawdź w ustawieniach pakietu na GitHubie (Packages → `itcardbrawl` → Package settings), że repozytorium `ITCardBrawl` ma do niego dostęp.

## 6. Wdrożenie, rollback, logi

### Pierwszy, ręczny deploy

Obraz trzeba najpierw wypchnąć do GHCR (na swoim komputerze; token klasyczny z zakresem `write:packages`):

```bash
echo "<TOKEN>" | docker login ghcr.io -u <login-github> --password-stdin
docker build -t ghcr.io/masalskimateusz1/itcardbrawl:<tag> .
docker push ghcr.io/masalskimateusz1/itcardbrawl:<tag>
```

Na serwerze (pakiet prywatny wymaga logowania; token z zakresem `read:packages`, po deployu wyloguj się):

```bash
cd /opt/itcardbrawl
echo "<TOKEN>" | docker login ghcr.io -u <login-github> --password-stdin
./deploy.sh <tag>
docker logout ghcr.io
curl -s https://<domena>/api/ping   # {"status":"ok"}
```

### Jak działa `deploy.sh`

- `./deploy.sh <tag>` (w CD: `<tag>` = SHA commita) — zapisuje bieżący `APP_TAG` w `.previous_tag`, ustawia nowy tag w `.env`, `docker compose pull app`, `docker compose up -d` i czeka do 90 s, aż kontener `app` będzie `healthy` (healthcheck obrazu na `/api/ping`). Jeśli pull (np. nieistniejący tag), start albo healthcheck zawiedzie — wraca do poprzedniego tagu i kończy się błędem. Pierwszy deploy nie ma do czego wracać: kończy się tylko błędem. Po sukcesie usuwa lokalne obrazy aplikacji poza bieżącym i poprzednim.
- `./deploy.sh rollback` — wraca do tagu z `.previous_tag` (obraz z lokalnego cache, bez logowania do GHCR) i czeka na zdrowie. `.previous_tag` się nie zmienia, więc drugi `rollback` nie wraca do wycofanej wersji. Historia ma jeden poziom: starszych wersji szukaj w GHCR i wdrażaj je przez `./deploy.sh <sha>`.

### Logi i stan

```bash
cd /opt/itcardbrawl
docker compose ps
docker compose logs -f app
docker compose logs -f caddy
cat .env .previous_tag
```

### Zmiana Caddyfile

Po skopiowaniu nowego `Caddyfile` przeładuj Caddy bez restartu kontenera:

```bash
docker compose exec -w /etc/caddy caddy caddy reload
```

CD (`.github/workflows/ci.yml`) robi ten reload po każdym udanym wdrożeniu.

### Aktualizacja Caddy

`deploy.sh` pobiera wyłącznie obraz `app`, więc Caddy (publiczny terminator TLS) aktualizujesz ręcznie. `compose.yaml` przypina linię minor (`caddy:2.11`):

- **poprawki w tej samej linii** (np. 2.11.x) — co jakiś czas, np. raz w miesiącu albo po ogłoszeniu bezpieczeństwa (https://github.com/caddyserver/caddy/releases):

  ```bash
  cd /opt/itcardbrawl
  docker compose pull caddy && docker compose up -d caddy
  docker compose logs --tail 20 caddy
  ```

- **nowa linia minor** (np. 2.12) — zmień tag w `deploy/compose.yaml` w repo i zmerguj do `main`; CD skopiuje plik na serwer, a `docker compose up -d` w `deploy.sh` pobierze brakujący obraz i odtworzy kontener Caddy (krótka przerwa).

Certyfikaty leżą w wolumenie `caddy_data`, więc odtworzenie kontenera ich nie traci.

## 7. Baza danych (PostgreSQL)

Usługa `postgres` w `compose.yaml` (obraz `postgres:19`, domyślne ustawienia, bez publikowanych portów) trzyma dane w nazwanym wolumenie `pgdata`. Schemat zakłada i aktualizuje aplikacja przy starcie (Flyway, `src/main/resources/db/migration`); Hibernate tylko go sprawdza (`ddl-auto=validate`). Pula połączeń aplikacji to 5 (`src/main/resources/application.properties`).

### Pierwsze uruchomienie

1. Utwórz `db.env` i dopisz `SPRING_DATASOURCE_*` do `app.env` (sekcja 4). **Zrób to przed pierwszym wdrożeniem z bazą** (każdy push do `main` wdraża): bez `db.env` `deploy.sh` kończy się błędem już w `preflight()`.
2. Wdrożenie (`./deploy.sh <tag>` albo CD) uruchamia `postgres`, czeka, aż będzie `healthy` (`pg_isready`), i dopiero wtedy startuje `app`, który wykonuje migracje.
3. Sprawdź:

   ```bash
   cd /opt/itcardbrawl
   docker compose ps                     # postgres i app: healthy
   docker compose exec postgres psql -U itcardbrawl -d itcardbrawl -c '\dt'
   free -h
   ```

### Czego nie robić

- **Nigdy `docker compose down -v`** (ani `docker volume rm itcardbrawl_pgdata`): `-v` usuwa wolumen `pgdata`, czyli wszystkie talie graczy. Zwykłe `docker compose down`, `up -d`, deploy i rollback zostawiają dane.
- **Migracje tylko rozszerzające (expand-only).** `./deploy.sh rollback` podmienia wyłącznie obraz `app`, a baza zostaje w nowszej wersji schematu. Migracja nie może więc usuwać ani zmieniać nazw tabel i kolumn, których używa poprzedni obraz; sprzątanie dopiero w kolejnym wydaniu, gdy żaden wdrażany obraz ich nie czyta. Nie edytuj migracji, która już trafiła na produkcję — dodaj nową (`V2__...sql`).

### Kopia zapasowa i odtworzenie (ręcznie)

Automatycznych kopii nie ma. Przed ryzykowną zmianą (nowa migracja, aktualizacja Postgresa) zrób zrzut:

```bash
cd /opt/itcardbrawl
docker compose exec -T postgres pg_dump -U itcardbrawl -d itcardbrawl -Fc > backup-$(date +%F).dump
```

Odtworzenie (zastępuje bieżące dane; aplikacja jest na ten czas zatrzymana):

```bash
cd /opt/itcardbrawl
docker compose stop app
docker compose exec -T postgres pg_restore -U itcardbrawl -d itcardbrawl --clean --if-exists < backup-<data>.dump
docker compose start app
```

Plików zrzutu nie trzymaj tylko na serwerze — skopiuj je na swój komputer (`scp`).

### Hasło i aktualizacja Postgresa

- **Zmiana hasła:** `docker compose exec postgres psql -U itcardbrawl -d itcardbrawl -c "ALTER USER itcardbrawl PASSWORD '<nowe>'"`, potem ta sama wartość w `db.env` i w `SPRING_DATASOURCE_PASSWORD` w `app.env`, na koniec `docker compose up -d app`.
- **Poprawki w linii 19** (19.x): `deploy.sh` pobiera tylko `app`, więc `docker compose pull postgres && docker compose up -d postgres` (krótka przerwa; dane zostają w wolumenie).
- **Nowa wersja główna** (np. 20): sama zmiana tagu nie wystarczy (inny format danych). Zrób zrzut, zmień tag w `deploy/compose.yaml`, odtwórz zrzut w nowym, pustym wolumenie.

## 8. Opcjonalnie: ochrona gałęzi `main`

Repo → Settings → Branches (albo Rules → Rulesets) → reguła dla `main`: „Require a pull request before merging” i „Require status checks to pass” z wymaganym checkiem **`test`** (job z `.github/workflows/ci.yml`). Dzięki temu na produkcję trafia tylko kod z zielonymi testami.
