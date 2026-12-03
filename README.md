# openinghours

Viser åpningstider og planlagt vedlikehold for Navs tjenester, med kalender og administrasjon av regler.

## Innhold

- [Åpningstider og regler](#åpningstider-og-regler)
- [API og dagcache](#api-og-dagcache)
- [Aktiviteter](#aktiviteter)
- [Utvikling](#utvikling)
- [Bygg og deploy](#bygg-og-deploy)
- [Miljøer](#miljøer)

| Katalog | Innhold |
| --- | --- |
| [`backend/`](backend) | Kotlin/Spring Boot-API med regelmotor, Postgres og Flyway |
| [`frontend/`](frontend) | React-klient med åpningstidskalender og admin, servert av en BFF i Node |

De to delene er selvstendige: hver har sin egen `Dockerfile`, `.nais/nais.yaml`
og byggekjede. Frontend snakker med backend over HTTP, ikke gjennom delt kode.

## Åpningstider og regler

En tjeneste eller komponent kan ha én åpningstidsgruppe. Gruppen inneholder en
ordnet liste med regler og undergrupper. Backend går gjennom listen i
rekkefølge og bruker den første regelen som treffer datoen, også når regelen
ligger i en undergruppe. Legg derfor unntak foran grunnreglene.

Reglene bruker formatet `<dato> <dagIMåned> <ukedag> <tid>`. Ukedager er
nummerert fra 1 (mandag) til 7 (søndag). `?` betyr alle dager i måneden eller
alle ukedager, mens `??.??.????` betyr alle datoer.

| Regel | Betydning |
| --- | --- |
| `??.??.???? ? 1-5 08:00-15:30` | Mandag til fredag, 08:00–15:30 |
| `24.12.???? ? ? 08:00-12:00` | Julaften hvert år, 08:00–12:00 |
| `??.??.???? ? 6,7 00:00-00:00` | Stengt lørdag og søndag |
| `??.??.???? ? ? 00:00-23:59` | Døgnåpent |

Backend returnerer ett åpningstidsintervall per dato, ikke flere intervaller
for for eksempel lunsjpause. `00:00-23:59` betyr alltid åpent, og
`00:00-00:00` betyr alltid stengt.

API-et avviser intervaller der stengetiden er før åpningstiden, for eksempel
`22:00-02:00`. Både oppretting og oppdatering av slike regler gir HTTP 400
fordi `RuleValidator.isValidTimeFormat` avviser dem. Evaluatoren kan tolke
intervaller over midnatt, men de kan ikke lagres gjennom API-et.

Hvis tjenesten mangler gruppe, gruppen er tom eller ingen regel treffer datoen,
bruker tjenesteoppslag og dagcachen standardregelen: **døgnåpent**.
Manglende oppsett betyr altså ikke stengt. Kalenderen viser avvik fra den
normale åpningstiden, mens adminoversikten viser mangler i oppsettet.
Norske helligdager gir `redDay=true`, men stenger ikke tjenesten automatisk.
Stengte helligdager må ha egne regler.

## API og dagcache

Backend krever `X-API-Key` for `/api/**`. BFF-en legger på nøkkelen når
frontend sender API-kall, slik at den ikke finnes i nettleseren.
Se [lokal Swagger](http://localhost:8081/swagger-ui.html) for alle operasjoner,
parametre og svar, eller hent OpenAPI fra `/v3/api-docs`.

| Endpoint | Bruk |
| --- | --- |
| `/api/openinghours/service` | Tjenestekatalog og koblinger til åpningstidsgrupper |
| `/api/openinghours/group` | Grupper, undergrupper og rekkefølge på regler |
| `/api/openinghours/rule` | Åpningstidsregler og visningstekster |
| `GET /api/openinghours/query/service/{serviceId}?date=YYYY-MM-DD` | Beregn åpningstid for én tjeneste på en dato |
| `GET /api/openinghours/query/service/{serviceId}/range?from=YYYY-MM-DD&to=YYYY-MM-DD` | Beregn åpningstider for et datointervall, inkludert begge datoene |
| `GET /api/openinghours/query/group/{groupId}?date=YYYY-MM-DD` | Test en gruppe på en dato |
| `GET /api/openinghours/daily` | Dagens cachede åpningstider for alle tjenester, med tjeneste-ID som nøkkel |
| `GET /api/openinghours/daily/{serviceId}` | Dagens cachede åpningstid for én tjeneste, eller `404` hvis den ikke finnes i cachen |
| `POST /api/openinghours/daily/refresh` | Bygg dagcachen på nytt |

Dagcachen ligger i minnet i hver backendinstans. Den beregner dagens regel,
åpningstid, visningstekst og flagg ved oppstart og ved midnatt i konfigurert
tidssone (standard `Europe/Oslo`). En oppdatering erstatter hele cachen
atomisk, så lesere ikke får et delvis oppdatert resultat.

`isOpen` ligger ikke i cachen: backend beregner feltet ved hvert kall ut fra
gjeldende klokkeslett. For datooppslag betyr `isOpen` «åpen nå» når datoen er
i dag. For andre datoer betyr det «åpen denne dagen», ikke åpen på
klokkeslettet du gjør oppslaget.

Endringer i tjenester, grupper og regler oppdaterer ikke dagcachen automatisk.
Kall `POST /api/openinghours/daily/refresh` for å vise endringene der med én
gang. Kallet oppdaterer bare backendinstansen som mottar det.
Refresh og Statusplattform-synkronisering er ikke tilgjengelige gjennom
BFF-en; kall backend direkte med API-nøkkel.
Datooppslag under `/query` beregner resultatet fra gjeldende oppsett uten å
bruke dagcachen.

Backend kan også hente nye tjenester og komponenter fra Statusplattform med
`POST /api/openinghours/service/sync`. Eksisterende tjenester blir ikke
endret. Synkroniseringen kjører som standard daglig kl. 01:00 i konfigurert
tidssone og oppdaterer dagcachen etterpå.

## Aktiviteter

Vedlikehold og andre planlagte hendelser registreres som *aktiviteter*
(`/api/openinghours/activity`), ikke som åpningstidsregler. En aktivitet
gjelder én eller flere tjenester (med ID eller bare navn), har overskrift, melding og start/slutt
(lokal tid, `Europe/Oslo`). Aktiviteter påvirker ikke `isOpen`, og
en tjeneste kan ha flere aktiviteter samme dag. Spørringer finnes for i dag,
en gitt dato og et datointervall – per tjeneste eller for alle tjenester. Se
Swagger (`/swagger-ui.html`) for detaljer.

### Aktiviteter fra #varsling-nedetid

Backend henter meldinger fra Slack-kanalen #varsling-nedetid, og eventuelt
flere kanaler satt i `SLACK_DOWNTIME_CHANNEL_ID`
(`conversations.history`, hvert 5. minutt) og svar i tråder på meldinger fra
siste døgn (`conversations.replies`), og lagrer råteksten i
`slack_downtime_message`. Feiler henting fra én kanal, hentes de andre likevel.
Oppfølginger og duplikatsjekk gjelder på tvers av kanalene. En LLM (Azure OpenAI) får meldingen, tidspunktet den
ble postet, eventuell trådstart og listen over kjente tjenester. Modellen
*trekker bare ut* hva som står: type melding, tjenester, tidspunkter, varighet
og en ryddet melding. Tidsreglene under brukes deretter i koden, slik at
resultatet blir likt fra gang til gang. Modellsvaret, antagelsene som ble gjort
og koblingen til aktivitetene lagres på meldingen (`reason`). Feilede uttrekk
prøves på nytt inntil `SLACK_DOWNTIME_MAX_ATTEMPTS` ganger.

**Tjenester.** Kjente tjenester lagres med ID og navn fra katalogen, slik at aktiviteten vises i
tjenestens kalender. Tjenester som ikke finnes i katalogen (f.eks. ID-porten,
Tableau eller «alle *.nav.no-tjenester») lagres med navn
(`activity.serviceNames`) i stedet for å forkastes. En aktivitet må ha minst én
tjeneste-ID eller ett navn.

**Tid** (lokal tid, meldingstidspunktet avrundes ned til hele minutter):

| Oppgitt | Tidsvindu |
| --- | --- |
| start og slutt | som oppgitt; slutt før/lik start samme dato flyttes til neste dag (22:00–02:00) |
| start og varighet | slutt = start + varighet |
| slutt og varighet | start = slutt − varighet |
| bare slutt | start = meldingstidspunktet (samme regel for midnatt) |
| bare start | 30 min ved «kort/kortvarig/litt nedetid/restart», ellers til midnatt |
| bare varighet | start = meldingstidspunktet |
| bare dato (ikke i dag) | hele dagen |
| ingenting | start = meldingstidspunktet, slutt som for bare start |

Varighet: «et par» = 2, «noen» = 3, intervaller bruker høyeste verdi (30–40 min
→ 40 min, en til to timer → 2 t), og sekunder gir 1 minutt. Vinduer der slutt
ikke er etter start, eller som er lengre enn 14 dager, forkastes. Aktiviteter
som allerede er over, lagres likevel. Tjenester som allerede har en aktivitet
med overlappende tid, tas ut; aktiviteten opprettes bare for de øvrige
tjenestene, og ikke i det hele tatt om alle er dekket.

**Oppfølging.** Meldinger som melder at arbeidet er ferdig, avlyst eller
utsatt, endrer aktiviteter som er opprettet fra Slack. Et trådsvar gjelder
alle relevante aktiviteter til trådstarten; ellers brukes den sist startede
matchende Slack-aktiviteten der den opprinnelige meldingen ble postet innen
`SLACK_DOWNTIME_FOLLOW_UP_WINDOW_HOURS` (standard 24). Senere oppfølginger
forlenger ikke dette vinduet.
Trådsvar endrer aldri aktiviteter fra andre meldinger, selv om aktivitetene til
trådstarten er slettet eller endret manuelt. Meldinger behandles i den
rekkefølgen de ble postet, og behandlingen stopper ved første melding som må
prøves på nytt. En oppfølging behandles dermed aldri før kunngjøringen den
gjelder, så et midlertidig feilet oppslag ikke gjør at oppfølgingen går tapt.

| Type | Virkning |
| --- | --- |
| Ferdig | slutt settes til oppgitt tidspunkt, ellers meldingstidspunktet |
| Avlyst før start | aktiviteten slettes |
| Avlyst etter start | slutt settes til meldingstidspunktet |
| Avlyst for noen tjenester | bare de tjenestene fjernes |
| Utsatt | aktiviteten flyttes; uten nytt tidspunkt slettes den |

Aktiviteter som er opprettet eller endret manuelt, endres aldri av Slack.

Meldingsstatus: `PENDING`, `ACTIVITY_CREATED`, `ACTIVITY_UPDATED`,
`ACTIVITY_CANCELLED`, `NOT_RELEVANT` og `FAILED`.

Aktiviteter fra Slack vises som standard bare for Nav-ansatte
(`SLACK_DOWNTIME_ONLY_SHOW_FOR_NAV_EMPLOYEES`). Redigerte eller slettede
Slack-meldinger oppdaterer ikke aktiviteter som allerede er opprettet.

| Endepunkt | Beskrivelse |
| --- | --- |
| `GET /api/openinghours/slack-downtime/messages` | Siste meldinger med status, modellsvar og aktivitet-ID-er |
| `POST /api/openinghours/slack-downtime/poll` | Hent og behandle nye meldinger nå |
| `POST /api/openinghours/slack-downtime/messages/{id}/retry` | Legg en feilet/ikke-relevant melding i kø igjen |

Funksjonen er av til alle disse er satt: `SLACK_BOT_TOKEN` (scope
`channels:history`, boten må være med i kanalene), `SLACK_DOWNTIME_CHANNEL_ID`
(én eller flere kanal-ID-er, kommaseparert, f.eks. `C0123456789,C0CMBT3K58Q`),
`AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY` og `AZURE_OPENAI_DEPLOYMENT`.
Valgfritt: `AZURE_OPENAI_API_VERSION`, `SLACK_DOWNTIME_POLL_CRON`,
`SLACK_DOWNTIME_LOOKBACK_HOURS` (første kjøring, standard 24),
`SLACK_DOWNTIME_BATCH_SIZE` og `SLACK_DOWNTIME_FOLLOW_UP_WINDOW_HOURS`.
Azure OpenAI-verten må også legges til under
`accessPolicy.outbound.external` i `backend/.nais/nais.yaml`.

## Utvikling

Du trenger Java 21 eller nyere, Maven, Node 22 eller nyere, pnpm 11 og Docker.
Bruk pnpm-versjonen som er angitt i `frontend/package.json`.
Start PostgreSQL og backend fra repoets rot:

```bash
touch backend/.env
docker compose -f backend/docker-compose.yml up -d postgres
cd backend
DB_JDBC_URL=jdbc:postgresql://localhost:5440/openinghours \
DB_USERNAME=openinghours \
DB_PASSWORD=password \
API_KEY=key \
mvn spring-boot:run
```

PostgreSQL bruker port 5440 lokalt. Flyway kjører migrasjonene ved oppstart,
og backend lytter på `http://localhost:8081`. Verdiene over er bare for lokal
utvikling, ikke produksjon.

Start frontend i en ny terminal fra repoets rot:

```bash
cd frontend
pnpm install --frozen-lockfile
pnpm dev
```

Åpne `http://localhost:5173`. Vite sender `/api` og `/me` videre til BFF-en
på port 3000, som bruker backend på port 8081 og den lokale API-nøkkelen `key`.
Frontend har ingen automatisk lokal innlogging. Standardoppsettet krever
autentisering; `PUBLIC_ACCESS=true pnpm dev` åpner de offentlige
leserutene lokalt, men ikke admin eller aktiviteter.
Se [`frontend/README.md`](frontend/README.md) for tilgangsstyring og flere
miljøvariabler.

### Backendkonfigurasjon

| Miljøvariabel | Bruk | Standard |
| --- | --- | --- |
| `DB_JDBC_URL` | JDBC-URL til PostgreSQL | Påkrevd |
| `DB_USERNAME` | Databasebruker | Påkrevd |
| `DB_PASSWORD` | Databasepassord | Påkrevd |
| `API_KEY` | Nøkkel som backend godtar i `X-API-Key`; må være lik i BFF-en | Påkrevd |
| `OPENINGHOURS_TIMEZONE` | Tidssone for dagens dato, klokkeslett og planlagte jobber | `Europe/Oslo` |
| `STATUSPLATTFORM_URL` | Statusplattformens basis-URL | `https://statusplattform-v2.intern.nav.no` |
| `STATUSPLATTFORM_SYNC_CRON` | Kjøreplan for synkronisering | `0 0 1 * * *` |

Slack og Azure OpenAI er valgfrie. Se [aktivitetsintegrasjonen](#aktiviteter-fra-varsling-nedetid)
for konfigurasjon av automatisk registrering av nedetid.

### Bygg og tester lokalt

Kjør kommandoene fra repoets rot i separate terminaler:

```bash
cd backend
mvn verify
mvn -DskipTests package
```

Backendens integrasjonstester bruker Testcontainers og trenger Docker.

```bash
cd frontend
pnpm test
pnpm typecheck
pnpm build
```

### Helsesjekker

Backend har `/actuator/health`, `/actuator/health/liveness` og
`/actuator/health/readiness`. BFF-en har `/internal/health`.
Swagger og backendens helsesjekker er tilgjengelige uten API-nøkkel.

## Bygg og deploy

To workflows i `.github/workflows/`, hver med sti-filter, så en endring i
frontend ikke trigger et fullt Maven-bygg:

| Workflow | Trigges av | Image | Manifest |
| --- | --- | --- | --- |
| `backend.yaml` | `backend/**` | `openinghours` | `backend/.nais/nais.yaml` |
| `frontend.yaml` | `frontend/**` | `openinghours-frontend` | `frontend/.nais/nais.yaml` |

Begge deployer til `prod-gcp` fra `main`.

## Miljøer

| Applikasjon | URL | Tilgang |
| --- | --- | --- |
| Backend | `https://openinghours.nav.no` | API-nøkkel |
| Frontend | `https://oppetidskalender.ansatt.nav.no` | Nav-ansatte |

Frontenden skal etter planen åpnes for publikum. Se «Tilgang» i
[`frontend/README.md`](frontend/README.md).
