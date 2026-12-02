# PrzemAI P1 — próba wydania

[Stan wdrożenia P1 i otwarte bramki](p1-release-status.md)
Kandydat `release/przemai-p1-candidate` zawiera produkcyjny hotfix webhooka z `198d58c5b96c3cde83424280443ed62d9be7cb0f` oraz publiczne strony Meta z `e85e10b`. Procedura P0 nadal obowiązuje w zakresie limitów, kopii, harmonogramów i identyfikacji usług. Zobacz [procedurę P0](railway-p0-release.md).

1. Zapisz SHA, identyfikatory wdrożeń API, workera i WWW oraz potwierdzony identyfikator klastra PostgreSQL. Sprawdź istniejącą konfigurację webhooka i numer bez kopiowania sekretów. W środowisku usługi z zaufanym połączeniem do bazy uruchom `node scripts/preflightP1.js before`. Podaj `EXPECTED_DATABASE_NAME` i `EXPECTED_WHATSAPP_PHONE_NUMBER_ID` jako oczekiwane wartości wyłącznie dla procesu kontrolnego. Samo dopasowanie nazwy bazy wymaga uzupełnienia o porównanie identyfikatora rzeczywistego klastra Railway. Skrypt wykrywa rozbieżne sumy kontrolne, niedokończone migracje i luki w kolejności.
2. Odtwórz bieżącą kopię produkcji w izolowanym klastrze z wyłączonymi wysyłką, wywołaniami AI i harmonogramami. Powtórz preflight, migracje i smoke na kopii. CI odtwarza syntetyczną bazę z klientem `198d58c` i sprawdza zachowanie istniejącego przyjęcia WhatsApp. Syntetyczna baza nie poświadcza stanu rzeczywistego klastra.
3. Po potwierdzeniu kopii i okna wdrożeniowego zatrzymaj pobieranie zadań i zakończ cykl workera. Wdróż wybrany SHA według osobnej zgody operatorskiej. Uruchom `npx prisma migrate deploy` jednokrotnie przed nowym API. Uruchom `node scripts/preflightP1.js after` na konfiguracji API. Sprawdzenie budżetu jest odczytowe i nie wywołuje OpenAI.
4. Wdróż API i WWW z tego samego SHA. Z zaufanego hosta uruchom `node scripts/preflightP1.js smoke` z `PRZEMAI_SMOKE_API` i `PRZEMAI_SMOKE_WEB` wskazującymi adresy HTTPS. Skrypt odpytuje health, ochronę anonimowego czatu i publiczne strony Meta. Potwierdź uprawnienia pracownika i izolację spółki według testów E2E. Uruchom jedną replikę workera i sprawdź cykl oraz brak duplikacji. Do potwierdzenia odbioru użyj podpisanej dostawy Meta przewidzianej przez operatora lub jej ponowienia, bez wysyłania odpowiedzi.
5. Zachowaj istniejący numer, identyfikator organizacji, sekrety, adres callbacku i ustawienia Meta. Automatyczne odpowiedzi WhatsApp mają oddzielną flagę `WHATSAPP_AUTO_REPLY_ENABLED` i są domyślnie wyłączone. Po osobnej zgodzie operatorskiej, sprawdzeniu kosztów Meta i wdrożeniu migracji powiązany użytkownik może udzielić siedmiodniowej zgody przez `PUT /api/whatsapp/organizations/{organizationId}/routine-replies` z `contactWaId` i `enabled: true`. Opcjonalny `conversationId` wskazuje istniejący wątek WWW z tym samym zakresem. Wyłączenie zgody przyjmuje `enabled: false` lub podpisaną wiadomość `STOP`. Automatyczna ścieżka obejmuje ścisłą listę prostych intencji, używa stałych odpowiedzi, nie wywołuje AI i najwyżej raz na minutę podejmuje próbę dla kontaktu. Pozostałe treści pozostają szkicami i podlegają polityce zatwierdzania.

## Rollback

Wstrzymaj automatyczne odpowiedzi, ruch inicjujący AI i harmonogramy. Zachowaj dane oraz wykonane migracje. Obraz poprzedniej zgodnej wersji API i workera z gałęzi komunikatorów `f04909be965db59b4f163cee8812816ab4fb5014` przechodzi w CI próbę uruchomienia na schemacie P1, odbiór podpisanej wiadomości i deduplikację. W próbie AI jest zablokowane, a żądania pochodzą z localhost. Potwierdź dostępność tego obrazu lub zbuduj go z ustalonego SHA przed wydaniem. WWW można wycofać do zarejestrowanego wdrożenia z trzema działającymi publicznymi stronami Meta. Zweryfikuj health, odbiór bez wysyłki, odczyt historii i kolejkę.

Produkcyjne API `198d58c` nie stanowi bezpiecznego pełnego rollbacku po zapisaniu nowych rozmów i zadań P1. Próba CI potwierdza ryzyko ekspozycji rozmów Telegram i zadań inwestycji bez wymaganego zakresu. Nie przywracaj ogólnego ruchu do tego API. Odtworzenie kopii z utratą późniejszych zapisów wymaga oddzielnej decyzji.

## Kontrola kopii i kolejki

Przed podłączeniem usług potwierdź dwa różne identyfikatory z `pg_control_system().system_identifier` w zaufanych sesjach źródłowej i kopii. Kopia logiczna musi być odtworzona na oddzielnym klastrze. Ustaw tylko w procesie sprawdzającym `PRZEMAI_PRODUCTION_CLUSTER_ID`, `PRZEMAI_EXPECTED_CLUSTER_ID` (klaster kopii), `PRZEMAI_EXPECTED_DATABASE_NAME`, `PRZEMAI_RESTORE_MODE=true` oraz oba limity AI na 0. Użyj kontekstu bez kluczy zewnętrznych. Uruchom `node scripts/checkP1Isolation.js restore-before` i po migracji na kopii uruchom `restore-after`. Narzędzie porównuje rzeczywisty identyfikator klastra, sprawdza rejestr migracji i wypisuje tylko zbiorcze stany kolejek. Worker w trybie kopii zatrzymuje start przed połączeniem z bazą. Nie uruchamiaj na kopii produkcyjnego workera ani harmonogramów.

Na produkcji zatrzymaj poprzedniego workera i potwierdź stan wszystkich jego replik. Po preflight i smoke API oraz WWW uruchom jedną replikę poleceniem `node scripts/startGuardedP1Worker.js`. W jego kontekście oba identyfikatory klastra muszą wskazywać produkcję, nazwa bazy musi być zatwierdzona, a `PRZEMAI_WORKER_CUTOVER=approved` jest potwierdzeniem operatora po zatrzymaniu poprzednika. Start zostanie zablokowany przy aktywnych zadaniach lub agentach. Oznaczenie zgody nie dowodzi zatrzymania starej repliki. Zachowaj protokół zakończenia cyklu i sprawdź pierwszą iterację nowego workera przed wznowieniem harmonogramów.

CI odtwarza syntetyczną kopię na drugim klastrze i porównuje dane oraz kolejkę źródłową po zakończeniu próby. Test nie zastępuje odczytu z odtworzonej kopii rzeczywistej produkcji.

## Artefakt rollbacku i panel

`bash scripts/buildP1RollbackImage.sh /ścieżka/przemai-rollback-f04909be.tar` buduje obraz z przypiętego SHA i wypisuje sumę SHA-256 archiwum. Na gałęzi kandydata CI testuje kontener API i workera na schemacie P1, a po przejściu testów zapisuje archiwum z sumą kontrolną jako artefakt workflow. Przed rolloutem pobierz i zweryfikuj archiwum, upewnij się, że jest dostępne w zatwierdzonym środowisku wdrożeniowym i zapisz identyfikator obrazu. Sam artefakt GitHub wygasa po jednym dniu.

Użytkownik zarządza swoją zgodą w panelu spółki w sekcji **Automatyczne odpowiedzi WhatsApp**. Udzielenie zgody wymaga aktywnej globalnie funkcji w panelu, a cofnięcie zgody działa również przy wyłączonej wysyłce. Panel nie steruje przełącznikiem globalnym.

## Automatyczna próba z Windows

Uruchom [Invoke-RailwayP1.ps1](../../scripts/Invoke-RailwayP1.ps1) z katalogu repozytorium. Potrzebujesz PowerShell 7.4+, Git, samodzielnego `railway.exe` z istniejącą sesją `railway login`, klienta PostgreSQL zgodnego z główną wersją źródła (16 lub 18, `psql.exe` i `pg_dump.exe`) oraz lokalnego Docker Desktop w trybie kontenerów Linux. Klient PostgreSQL musi obsługiwać `sslrootcert=system`. Użyj zaufanego hosta operatorskiego z zaszyfrowanym dyskiem, w tym magazynem Docker Desktop i pamięcią wymiany. Skrypt używa projektu `8b898b94-7bca-4a34-af28-8f114d776825` i jawnie wskazuje środowisko dla każdego odczytu.

Raz ustal nazwy lub identyfikatory zgodnych usług w Railway. Oczekiwany identyfikator telefonu weź z zatwierdzonego powiązania Dekoniki. Dla kolejnych kandydatów pobierz commit do repozytorium i podaj jego pełny SHA w `Candidate`. Pozostałe argumenty możesz pozostawić w lokalnym profilu operatorskim.

```powershell
$release = @{
  Candidate                      = '2eabd1abf537fb27fdbf9fbf83f0bbe4d4f23eaf'
  ProductionDatabaseService      = '<usługa PostgreSQL produkcji>'
  ProductionWorkerService        = '<worker produkcji>'
  StagingDatabaseService         = '<usługa PostgreSQL stagingu>'
  StagingApiService              = '<API stagingu>'
  ExpectedWhatsAppPhoneNumberId   = '<zatwierdzony numeryczny ID telefonu>'
  ExpectedDatabaseName           = 'railway'
  ReceiptPath                    = '.\przemai-p1-preflight.json'
}
.\scripts\Invoke-RailwayP1.ps1 @release
```

Parametry `ProductionApiService` i `StagingEnvironment` domyślnie wskazują `PrzemAI` i `staging`. Wybierz nową ścieżkę raportu na każdą próbę. Pełny odczyt PostgreSQL może obciążyć produkcję i zużyć uwzględniony w planie transfer. Przed próbą potwierdź, że istniejący dostęp i transfer mieszczą się w zatwierdzonym budżecie.

Skrypt weryfikuje prywatne powiązania API i workerów z ich usługami PostgreSQL, identyfikatory rzeczywistych klastrów i przypisanie WhatsApp do aktywnej Dekoniki. Sprawdza znane zmienne kolejki zewnętrznej. Kolejki aplikacji w PostgreSQL pozostają na oddzielnych klastrach. Próba wymaga istniejących punktów dostępu PostgreSQL i połączenia TLS `verify-full`. Dla prywatnego urzędu certyfikacji wskaż lokalny plik CA w `PostgresRootCertificate`. Gdy endpointu, certyfikatu, odczytu zmiennej lub wymaganego uprawnienia brakuje, przerwij i ustal istniejący zaufany kanał dostępu z operatorem.

Lokalny kontener kopii ma osobny identyfikator klastra, nową bazę, magazyn tymczasowy i wyłączoną sieć. `pg_dump` pracuje w sesji tylko do odczytu. Archiwum trafia strumieniem do `pg_restore`. Skrypt uruchamia natywne migracje Prisma oraz kontrole rejestru migracji, kolejki i powiązania Dekoniki. Kontener kopii jest usuwany przed wystawieniem raportu PASS. Raport zawiera SHA, identyfikatory klastrów, oczekujące migracje i zagregowane stany kolejek. GitHub Actions sprawdza tę samą procedurę na syntetycznym PostgreSQL przy zmianach gałęzi kandydata.

Raport PASS jest dowodem próby dla wskazanego SHA i jest wejściem do osobno zatwierdzanego okna produkcyjnego. Skrypt kończy się po próbie i automatyzuje tę samą sekwencję dla przyszłych SHA. Automatyczne przełączenie produkcji wymaga jeszcze potwierdzenia identyfikatorów docelowych wdrożeń, stanu replik, mechanizmu wdrożenia WWW, zgodnego obrazu rollbacku i osobnej zgody na cutover.

## Próba chmurowa w GitHub Actions — aktualny wariant PR #114 (30.11.2026)

**Nadrzędnym źródłem prawdy pozostaje** [aktualny stan P1](p1-release-status.md) i kod [PR #114](https://github.com/szmit5-lgtm/PrzemAI/pull/114). Dawny opis pracy z gałęzi wydania był nieaktualny: workflow z PR #114 jest *rejestrowany i uruchamiany ręcznie z `main`*, ale pobiera kod kandydata na stałym SHA `fd8abc556f5fb8c76f8abe19eb5fe3add15be1f3`. Nie wpisuje się innego SHA przy uruchomieniu. Nie uruchamia wdrożenia produkcyjnego.

### Zaobserwowane konfiguracje (30.11.2026)

- Railway `passionate-freedom` ma **dwa odrębne środowiska**: `production` (7 usług) i `staging` (3 usługi, w tym baza `Postgres-Vycl`, PostgreSQL 18, osobny wolumen 50 GB). Usługi aplikacyjne w `passionate-freedom/production` wskazują gałąź `feature/agent-runtime-finance-mail`, nie `main`. Nie występują staged changes.
- Oddzielny projekt Railway `respectful-light` zawiera usługę `Postgres` z własnym wolumenem 5 GB, PostgreSQL 18. **Nie potwierdzono, z którą usługą PostgreSQL łączy się produkcyjne API.** OAuth Railway ujawnia nazwę zmiennej `DATABASE_URL`, ale nie jej wartość. Nie wnioskuj o aktywnej bazie produkcyjnej na podstawie nazwy projektu, wolumenu ani strzałek w UI.
- Vercel `przem-ai` ma `Production / Branch Tracking = main`. Merge do `main` może uruchomić produkcyjne wdrożenie. Właściciel zgłosił wyłączenie **Auto-assign Custom Production Domains**, ale nie jest to dowód, że nowe wdrożenie nie dotknie ruchu/aliasów; nie opieraj na tym bezpieczeństwa merge.
- Właściciel utworzył w GitHub środowisko `railway-p1-rehearsal`, przypisał recenzenta `szmit5-lgtm`, ograniczył je do `main` i wyłączył bypass administratorów (według zrzutów ekranu). `Prevent self-review` pozostawiono **odznaczone**: nie ma niezależnego recenzenta. Zanim przyznasz workflow dostęp do produkcyjnych poświadczeń, wymagaj dodatkowego niezależnego przeglądu kodu, konfiguracji i zakresu operacji. Nie deklaruj kontroli dwuosobowej.
- Właściciel potwierdził zapisanie w GitHub environment sekretów `P1_RAILWAY_STAGING_TOKEN` i `P1_RAILWAY_PRODUCTION_TOKEN`. Nie odczytano ani nie przetestowano ich wartości; ich obecność, ważność i uprawnienia są niezweryfikowane. Nie wklejaj sekretów do raportów.
- Próba sprawdza zgodność głównej wersji klienta, źródła i kontenera kopii. Dla PostgreSQL 18 PR #114 dostarcza klienta 18 i przypięty obraz `postgres:18-bookworm`. Kopia PostgreSQL 18 działa w tmpfs pod `/var/lib/postgresql`.
- Przy bazie w osobnym projekcie ustaw UUID jej projektu i środowisko w `P1_PRODUCTION_DB_PROJECT_ID` i `P1_PRODUCTION_DB_ENVIRONMENT`. Użyj zatwierdzonego tokenu zakresu tej bazy w `P1_RAILWAY_PRODUCTION_DB_TOKEN`. Staging ma analogiczne opcje `P1_STAGING_DB_PROJECT_ID`, `P1_STAGING_DB_ENVIRONMENT` i `P1_RAILWAY_STAGING_DB_TOKEN` w razie rozdzielenia. W projekcie i środowisku aplikacji skrypt potwierdza prywatny adres bazy. Między zakresami wymaga zgodności z publicznym endpointem wskazanej usługi i weryfikuje oczekiwany identyfikator klastra przez TLS z kontem odczytowym.
- Staging zgłoszono jako środowisko bez osobnego workera. Pozostaw `P1_STAGING_WORKER` puste. Jeśli osobny worker zostanie dodany, skonfiguruj tę zmienną, aby objąć go kontrolą powiązania.
- Artefakt rollbacku GitHub Actions `15359438722` został wylistowany z digestem SHA-256 `6cdda4f3bdec3231788a9c204eed111bd37b0ed12ed5b1420ef4391d42d9f1c6`, wygasa 01.12.2026 08:53 UTC. Digest API jest metadanymi; nie zastępuje weryfikacji faktycznie pobranych bajtów i wewnętrznego pliku `.sha256` na zaufanym runnerze.

### Bezpieczna kolejność

1. **Nie scalać PR #114**, dopóki nie zostanie wykluczone automatyczne zastąpienie produkcyjnego WWW po merge do `main` (branch tracking Vercel), zweryfikowany dokładny workflow oraz zgodność PostgreSQL.
2. Zweryfikować skuteczność zabezpieczeń GitHub environment i brak samodzielnego obejścia krytycznej kontroli; niezależnie zatwierdzić przegląd kodu oraz wykorzystanie prawdziwej kopii danych na GitHub-hosted runnerze.
3. Potwierdzić połączenia produkcyjnego API, workera i obu klastrów PostgreSQL na podstawie nazw referencji zmiennych/identyfikatorów klastra — bez wypisywania sekretów. Nie przyjmować, że `respectful-light` jest źródłem bez dowodu.
4. Potwierdzić obecność i uprawnienia dwóch tokenów Railway oraz czterech wymaganych sekretów workflow: `P1_RAILWAY_PRODUCTION_TOKEN`, `P1_RAILWAY_STAGING_TOKEN`, `P1_PRODUCTION_READONLY_URL`, `P1_STAGING_READONLY_URL`. URL powinien używać dedykowanej roli wyłącznie odczytowej i TLS `verify-full`. Nie tworzyć nowych kont ani nie zmieniać sekretów bez osobnej zgody.
5. W `railway-p1-rehearsal` uzupełnić potwierdzone identyfikatory usług w **Environment variables** (bez sekretów): `P1_PRODUCTION_DB_SERVICE`, `P1_PRODUCTION_WORKER`, `P1_STAGING_DB_SERVICE`, `P1_STAGING_WORKER`, `P1_STAGING_API`, `P1_WHATSAPP_PHONE_ID` oraz opcjonalnie `P1_PRODUCTION_API`, `P1_STAGING_ENVIRONMENT`, `P1_DATABASE_NAME`.
6. Zweryfikować archiwum rollbacku w zatwierdzonym środowisku, a następnie dopiero po spełnieniu powyższych bramek uruchomić z `main` ręczny workflow. Zachować raport PASS dla dokładnego SHA i niezależnych klastrów.
7. Dopiero po rzeczywistej próbie i osobnej kontroli celu wdrożenia wykonać etapowy cutover API, WWW i workera, z działającym rollbackiem. Nie traktować przejścia CI syntetycznego jako potwierdzenia rzeczywistej migracji.



### Staging bez publicznego endpointu

`Postgres-Vycl` ma prywatny `DATABASE_URL`. Dla tej konfiguracji skrypt weryfikuje powiązanie API stagingu z prywatnym endpointem i wykonuje odczyt identyfikatora klastra przez `railway ssh` w istniejącej usłudze bazy. Używa jawnie wskazanego istniejącego klucza zarejestrowanego w Railway. Zweryfikowany klucz hosta przekaźnika Railway musi być zaufany przez używany klient OpenSSH. Sonda korzysta z lokalnego gniazda Unix PostgreSQL i wymusza tryb tylko do odczytu. SQL zwraca wyłącznie identyfikator klastra i wymaga braku adresu TCP po stronie serwera. Produkcja nadal wymaga pełnej weryfikacji TLS. Żaden port stagingu nie jest otwierany.

Poniższe polecenie uruchom z katalogu aktualnego checkoutu gałęzi wydania w zalogowanej sesji PowerShell 7. Dopytuje lokalnie o niepubliczne identyfikatory usług i ścieżkę do istniejącego klucza. Domyślne środowisko bazy produkcyjnej to `production`, a nazwa bazy to `railway`.

```powershell
& ./scripts/Invoke-RailwayP1.ps1 -Candidate fd8abc556f5fb8c76f8abe19eb5fe3add15be1f3 -ProductionDatabaseProjectId (Read-Host 'UUID projektu respectful-light') -ProductionDatabaseService Postgres -ProductionWorkerService (Read-Host 'Nazwa lub ID workera production') -StagingDatabaseService Postgres-Vycl -StagingApiService (Read-Host 'Nazwa lub ID API staging') -StagingSshIdentityFile (Read-Host 'Ścieżka istniejącego klucza SSH Railway') -ExpectedWhatsAppPhoneNumberId (Read-Host 'Zatwierdzone ID telefonu WhatsApp') -PostgresMajor 18 -PostgresImage 'postgres:18-bookworm@sha256:e742a2668255221388004f3a42b6150a2103f5054ab3a4a93ae9e4f01e551c35' -ReceiptPath ("p1-preflight-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + ".json")
```

W GitHub Actions dla prywatnego stagingu użyj wyłącznie istniejącego, zatwierdzonego dostępu SSH. Środowisko chronione udostępnia `P1_RAILWAY_STAGING_SSH_API_TOKEN` i `P1_STAGING_SSH_PRIVATE_KEY` jako sekrety oraz zweryfikowany wpis OpenSSH `P1_STAGING_SSH_KNOWN_HOSTS` jako zmienną. Dla prywatnej ścieżki `P1_STAGING_READONLY_URL` jest zbędny. Brak dostępu SSH, niezgodny klaster lub niepoprawne TLS produkcji zatrzymują próbę przed dumpem. Diagnostyka pokazuje etap, linię, typ wyjątku i ograniczony kod błędu. Surowe odpowiedzi dostawców pozostają poza logiem.

### Diagnostyka połączenia produkcyjnego

Do odtworzenia błędu klienta PostgreSQL bez dumpu uruchom z aktualnego checkoutu i zalogowanej sesji Railway:

```powershell
& ./scripts/Invoke-RailwayP1.ps1 -DiagnoseProductionConnection -PostgresMajor 18 -ProductionDatabaseProjectId (Read-Host 'UUID projektu respectful-light') -ProductionDatabaseService Postgres -PostgresRootCertificate $( $ca = Read-Host 'Ścieżka zatwierdzonego pliku CA PEM lub Enter dla system'; if ($ca) { $ca } else { 'system' } )
```

Tryb odczytuje bieżące powiązanie aplikacji i pobiera parametry wyłącznie z zatwierdzonego endpointu Railway. Sprawdza wersję `psql`, przekazuje parametry w środowisku procesu, weryfikuje nazwę hosta przez `verify-full` i potwierdza TLS w `pg_stat_ssl`. Zapytanie wymaga trybu tylko do odczytu oraz potwierdza identyfikator klastra i główną wersję serwera. Tryb kończy pracę po jednym zapytaniu. Możesz użyć istniejącego zaufanego pliku CA PEM przekazanego przez operatora certyfikacji. Pozostaw `system`, jeśli magazyn systemowy już ufa wystawcy.

Wynik błędu zawiera wyłącznie kod klasy, etap, linię i typ wyjątku. Kody `PG_TLS_HOSTNAME_MISMATCH`, `PG_TLS_CA_UNAVAILABLE`, `PG_TLS_CERTIFICATE_UNTRUSTED`, `PG_TLS_NEGOTIATION_FAILED`, `PG_DNS_FAILED`, `PG_CONNECTION_FAILED` oraz `PG_AUTHENTICATION_FAILED` rozdzielają najczęstsze przyczyny starego `COMMAND_FAILED_2`. Wynik `PASS` potwierdza tylko połączenie. Pełna próba i pozostałe bramki P1 nadal obowiązują.

### Niezależne zaufanie do CA i sonda SSH produkcji

Odcisk SHA-256 **certyfikatu CA w DER** uzyskaj od administratora PKI albo z istniejącego zatwierdzonego rejestru certyfikatów przez niezależny, uwierzytelniony kanał. Odcisk z tego samego odczytu SSH ani certyfikat podany przez niezaufany endpoint nie ustanawiają zaufania. Polecenie używa istniejącego klucza dostępu do usługi i OpenSSH skonfigurowanego z weryfikacją zaufanego klucza hosta Railway.

```powershell
& ./scripts/Invoke-RailwayP1.ps1 -DiagnoseProductionConnection -PostgresMajor 18 -ProductionDatabaseProjectId (Read-Host 'UUID projektu respectful-light') -ProductionDatabaseService Postgres -ProductionSshIdentityFile (Read-Host 'Ścieżka istniejącego klucza SSH Railway') -ApprovedCaSha256 ((Read-Host 'Niezależnie zatwierdzony odcisk SHA-256 CA') -replace '[:\s]', '')
```

Skrypt odczytuje wyłącznie pojedynczy PEM z ustawienia PostgreSQL `ssl_ca_file` przez lokalne gniazdo Unix, potwierdza klaster i wersję oraz sprawdza odcisk, ważność i rozszerzenie CA. Następnie klient PostgreSQL sprawdza łańcuch i nazwę faktycznego publicznego endpointu przez `verify-full`. Plik tymczasowy jest usuwany. Ustawienie `ssl_ca_file` może być puste albo wskazywać CA do uwierzytelniania klientów. Gdy nie wskazuje zatwierdzonego CA wystawcy serwera, użyj PEM z zatwierdzonego źródła i podaj `-PostgresRootCertificate` wraz z `-ApprovedCaSha256`. Kody `PG_TLS_HOSTNAME_MISMATCH` i `PG_TLS_CERTIFICATE_UNTRUSTED` pozwalają rozdzielić nazwę hosta i łańcuch.

Jeżeli publiczny endpoint nie spełnia `verify-full`, w powyższym poleceniu zastąp `-ApprovedCaSha256` wraz z jego wartością przełącznikiem `-ProductionSshSocketDiagnostic`. Sonda łączy się wyłącznie przez autoryzowany SSH i lokalne gniazdo Unix, sprawdza identyfikator produkcji, rozłączność z oczekiwanym stagingiem, wersję i tryb tylko do odczytu. Jej wynik dotyczy tożsamości źródła.

Pełna próba alternatywna wymaga zatwierdzonego przez operatora strumieniowania `pg_dump`¹ przez ten sam uwierzytelniony SSH do `pg_restore` w nowym lokalnym klastrze bez sieci, portów i trwałych wolumenów. Przed dumpem potwierdź powiązania usług, osobny identyfikator stagingu i kopii oraz zapisane reguły kolejki. Wymagaj sesji źródłowej tylko do odczytu, zgodności PostgreSQL 18 i potwierdzenia tożsamości źródła przed i po eksporcie. Przekazuj stdout binarnie bez TTY i sprawdź kody zakończenia obu procesów. Na kopii wykonaj `restore-before`, migracje i `restore-after` z wyłączonymi integracjami oraz usuń kopię po kontroli. Ścieżka pełnego dumpu przez SSH wymaga osobnego uruchomienia i poświadczenia operatora. Sonda SSH sama nie wystawia raportu próby migracji.

¹ Przekazuj surowe bajty archiwum. Windows PowerShell, dekodowanie tekstu i przekierowania tekstowe mogą zmienić archiwum.

### Pełna próba z produkcyjnego źródła SSH

Operator potwierdził identyfikator produkcyjnego klastra w odczytowej sondzie SSH. Zalogowana sesja operatora i istniejący klucz SSH umożliwiają teraz próbę z przełącznikiem `-ProductionSshSource`. Sonda oraz eksport korzystają z lokalnego gniazda Unix na istniejącej usłudze PostgreSQL. Publiczny tryb nadal wymusza TLS `verify-full`. Do trybu SSH stosuj uprzednio zweryfikowane ustawienia klucza hosta OpenSSH. Polecenie nie zmienia żadnych usług Railway.

```powershell
pwsh -NoProfile -File .\scripts\Invoke-RailwayP1.ps1 -Candidate fd8abc556f5fb8c76f8abe19eb5fe3add15be1f3 -PostgresMajor 18 -PostgresImage 'postgres:18-bookworm@sha256:e742a2668255221388004f3a42b6150a2103f5054ab3a4a93ae9e4f01e551c35' -ProductionDatabaseProjectId 223a6d3c-c283-4d34-a17b-cbb3306ac4c2 -ProductionDatabaseService Postgres -ProductionWorkerService (Read-Host 'Nazwa lub ID workera production') -ProductionSshSource -ProductionSshIdentityFile "$HOME\.ssh\id_ed25519" -StagingDatabaseService Postgres-Vycl -StagingApiService (Read-Host 'Nazwa lub ID API staging') -StagingSshIdentityFile "$HOME\.ssh\id_ed25519" -ExpectedWhatsAppPhoneNumberId (Read-Host 'Zatwierdzone ID telefonu WhatsApp') -RailwayCli $railwayExe -ReceiptPath ("p1-ssh-preflight-" + (Get-Date -Format 'yyyyMMdd-HHmmss') + ".json")
```

Skrypt potwierdza powiązania i różne identyfikatory klastrów, a następnie przesyła binarne archiwum bez zapisu pliku, bez TTY, do izolowanego `pg_restore`. Odrzuca niezgodną wersję źródła i nieudany eksport lub import. Na kopii sprawdza rejestr migracji, kolejki, powiązanie Dekoniki oraz zachowanie liczby użytkowników, spółek, członkostw i dokumentów finansowych. Raport potwierdza te kontrole próby. Wdrożenie wymaga także potwierdzenia testów funkcjonalnych, autoryzacji między spółkami oraz gotowości obrazu rollbacku według procedury P1.

## Rollout po próbie na rzeczywistej kopii

Operator zgłosił PASS dla fd8abc556f5fb8c76f8abe19eb5fe3add15be1f3 z 30 listopada 2026 o 23:29:51 czasu polskiego. Raport obejmuje 7 migracji, puste kolejki w obu kontrolach i zachowanie liczebności kluczowych tabel. Skrypt usunął próbny klaster. Przed przełączeniem potrzebny jest odrębny, aktualny i dostępny punkt odtworzenia produkcji.

### Kontrola odczytowa i artefakt

W istniejącej zalogowanej sesji PowerShell z Railway, Vercel, GitHub CLI i lokalnym Dockerem:

    git pull --ff-only origin release/przemai-p1-candidate
    if ($LASTEXITCODE -eq 0) {
        pwsh -NoProfile -File .\scripts\Test-P1Rollout.ps1 -RailwayCli $railwayExe -ReceiptPath (Read-Host 'Ścieżka raportu PASS z 30.11, 23:29') -WwwProductionUrl (Read-Host 'Istniejąca domena HTTPS produkcyjnego WWW')
    }

Skrypt listuje obecne deploymenty, sprawdza powiązanie raportu z kandydatem, pobiera sprawdzony obraz rollbacku z CI, sprawdza wewnętrzne SHA-256, ładuje go wyłącznie do lokalnego Dockera i sprawdza etykietę rewizji. Spisz aktualne ID i SHA wszystkich usług oraz istniejący mechanizm wdrożenia i powrotu do obrazu rollbacku w Railway. Lokalny docker load nie zapewnia dostępności obrazu dla Railway.

W Railway sprawdź **respectful-light → production → wolumen Postgres → Backups**. Zapisz identyfikator, datę, retencję i wskazywany wolumen istniejącej ważnej kopii. Potwierdź udokumentowaną możliwość odtworzenia do osobnego klastra przy obecnym budżecie. Próba SSH dowodzi odtworzenia logicznego dumpu na kopii. Odtworzenie konkretnej migawki Railway pozostaje osobną kontrolą. Gdy brakuje trwałego punktu odtworzenia lub ścieżki rollbacku, zakończ przed zatrzymaniem usług. Nie przywracaj kopii nad działającą bazą.

### Przełączenie

**Zatrzymaj rollout starego SHA.** Worker w fd8abc5 korzysta z preflightu z porównaniem surowego SHA-256 i odrzuci znane wpisy CRLF. Wynik próby pochodzi z poprawionych narzędzi 09acc2d. Przed przełączeniem zatwierdź 09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7 jako wspólny SHA API, WWW i workera. Sprawdzono w Git, że zmiany między tymi SHA obejmują narzędzia wydania, testy i dokumentację, a bajty migracji i kod aplikacji są identyczne. Stage tego SHA i sprawdź start z bramką workera oraz aktualny punkt odtworzenia. Raport dla fd8abc5 dokumentuje wykonaną próbę, a nie zatwierdzenie nowego SHA.


Wcześniej potwierdź okno, izolację ruchu przychodzącego, wyłączenie wysyłki i harmonogramów, budżety AI oraz produkcyjne źródła Railway i Vercel. Przygotuj zweryfikowany checkout kandydata na istniejącym prywatnym hoście migratora z zainstalowanymi zależnościami i zaufanym dostępem do bazy. Polecenia korzystają z lokalnych zmiennych operatora wskazujących istniejące zasoby. Zatrzymaj się przy braku któregokolwiek z nich.

1. Wstrzymaj ruch i zakończ cykl obecnego workera zgodnie z procedurą P0. Potwierdź zerową liczbę aktywnych replik we wszystkich regionach i brak uruchomionych zadań na **aktualnej produkcji**, następnie zatrzymaj poprzednie API na czas migracji. Zapisz ID starych deploymentów.
2. Na zatwierdzonym hoście migratora ustaw zmienne kontrolne EXPECTED_DATABASE_NAME i EXPECTED_WHATSAPP_PHONE_NUMBER_ID w procesie zgodnie z procedurą. Potwierdź klaster 7673220878021664822 przez to samo zaufane połączenie. Wykonaj jednokrotnie z dokładnego checkoutu kandydata:

       if ((git rev-parse HEAD) -cne '09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7') { throw 'Nieprawidłowy SHA migratora' }
       node scripts/preflightP1.js before
       if ($LASTEXITCODE -ne 0) { throw 'Preflight before failed' }
       & .\node_modules\.bin\prisma migrate deploy
       if ($LASTEXITCODE -ne 0) { throw 'Migracja zatrzymana. Zachowaj log' }
       node scripts/preflightP1.js after
       if ($LASTEXITCODE -ne 0) { throw 'Preflight after failed' }

   Publiczny endpoint odrzucił verify-full. Wymagany jest zweryfikowany prywatny dostęp migratora. Przed wykonaniem potwierdź też, że wdrożenie API nie uruchomi drugiej migracji automatycznie.
3. Wdróż API z czystego checkoutu kandydata do istniejącej usługi. Potwierdź, że Railway pobiera katalog główny tego checkoutu i uruchamia właściwy start. W osobnej sesji z istniejącą tożsamością Railway:

       $project = '8b898b94-7bca-4a34-af28-8f114d776825'
       if ((git rev-parse HEAD) -cne '09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7' -or (git status --porcelain)) { throw 'Wymagany czysty checkout P1' }
       & $railwayExe whoami
       if ($LASTEXITCODE -ne 0) { throw 'Brak sesji Railway' }
       & $railwayExe up --ci --project $project --environment production --service PrzemAI --path-as-root (Get-Location).Path
       if ($LASTEXITCODE -ne 0) { throw 'Błąd wdrożenia API' }
       & $railwayExe deployment list --project $project --environment production --service PrzemAI --limit 3

   Potwierdź ukończenie wdrożenia, pochodzenie artefaktu i health. Odpowiedź po buildzie nie poświadcza działającego API.
4. Promuj wyłącznie już sprawdzony deployment Vercel wskazujący dokładny SHA kandydata i właściwy produkcyjny origin API. Zmienna $VerifiedVercelDeploymentUrl to adres zatwierdzonego deploymentu z projektu przem-ai. Ustaw PRZEMAI_SMOKE_API i PRZEMAI_SMOKE_WEB na zaufane adresy HTTPS bez ścieżek.

       vercel inspect $VerifiedVercelDeploymentUrl
       if ($LASTEXITCODE -ne 0) { throw 'Niezweryfikowane wdrożenie WWW' }
       # Po potwierdzeniu SHA, projektu i originu API:
       vercel promote $VerifiedVercelDeploymentUrl
       if ($LASTEXITCODE -ne 0) { throw 'Promocja WWW nie powiodła się' }
       node scripts/preflightP1.js smoke
       if ($LASTEXITCODE -ne 0) { throw 'Smoke API lub WWW nie przeszedł' }

   Samo scalenie PR #114 do main może uruchomić inne wdrożenie WWW.
5. Przy wciąż zatrzymanych replikach workera potwierdź start command node scripts/startGuardedP1Worker.js i jego niezbędną konfigurację z sekcji o kolejce. Wdróż ten sam czysty checkout do PrzemAI-worker-production poleceniem z kroku API z nazwą workera. Po potwierdzeniu SHA i braku drugiego workera uruchom jedną replikę w istniejącym regionie potwierdzonym przez operatora:

       & $railwayExe scale --project $project --environment production --service PrzemAI-worker-production "$($VerifiedWorkerRegion)=1"
       if ($LASTEXITCODE -ne 0) { throw 'Nie udało się uruchomić jednej repliki' }
       & $railwayExe deployment list --project $project --environment production --service PrzemAI-worker-production --limit 3

   Zweryfikuj start z bramką bezpieczeństwa, pierwszy cykl i brak duplikacji przed wznowieniem ruchu. Jeśli Railway nie zachowuje zerowej liczby replik podczas wdrożenia obrazu albo nie ma istniejącej zatwierdzonej konfiguracji startowej, zakończ przed wdrożeniem workera.

### Kontrola powdrożeniowa bez wysyłki

| Obszar | Kryterium zaliczenia |
| --- | --- |
| API i WWW | Health, odmowa anonimowego czatu, działające logowanie i strony Meta oraz udokumentowany ten sam SHA usług. |
| General Agent | Otwórz wcześniej zapisaną rozmowę i zakończony plan. Sprawdź widoczność ról oraz uprawnionych danych. Wykonanie nowego planu i pamięci weryfikuje CI z mockiem AI. |
| Finanse | Porównaj zapisane salda bieżącego/VAT, agregaty KSeF i daty z wcześniejszym stanem. Nie uruchamiaj synchronizacji banku ani KSeF. |
| Inwestycje i izolacja | Na istniejących kontach sprawdź otwarcie przypisanej inwestycji i odmowę dla nieprzypisanej inwestycji lub innej spółki. Powtórz odczyt finansów bez dostępu finansowego. |
| Telegram | Sprawdź istniejące powiązanie i widoczność uprawnionej rozmowy oraz odmowę odczytu obcego wątku. Przygotowanie odpowiedzi i deduplikację sprawdza CI z mockiem. |
| WhatsApp | Sprawdź autoryzowany odczyt istniejących rozmów i status usługi oraz domyślnie wyłączoną automatyczną wysyłkę. Podpis webhooka, statusy i deduplikację sprawdza CI z mockiem Meta. |
| Worker | Dokładnie jedna replika i prawidłowy komunikat preflight oraz pierwszy cykl. Brak podwójnego pobrania i nieoczekiwanych wywołań integracji. |

Przy błędzie zatrzymaj wznawianie ruchu. Zachowaj wykonane migracje. Przywracaj wyłącznie zweryfikowany obraz f04909be i poprzednie zgodne wdrożenie WWW po potwierdzeniu zabezpieczeń AI, kanałów i kolejki dla rollbacku.

### Odczyt pozostałych dowodów po sprawdzeniu artefaktu

Gdy Test-P1Rollout.ps1 już pozytywnie zweryfikował raport i obraz, użyj poniższego bloku zamiast ponownie pobierać artefakt lub odtwarzać kopię:

    git pull --ff-only origin release/przemai-p1-candidate
    if ($LASTEXITCODE -eq 0) {
        pwsh -NoProfile -File .\scripts\Get-P1RolloutEvidence.ps1 -RailwayCli $railwayExe -SshIdentityFile "$HOME\.ssh\id_ed25519"
    }

Skrypt zwraca jedynie wybrane identyfikatory deploymentów, znane SHA, statusy i wyniki bramek. Staging API jest potwierdzony tylko przy dokładnym SHA i statusie SUCCESS. P1_DB_SOCKET_ONLY oznacza zweryfikowany odczyt produkcyjnej bazy z lokalnego gniazda w usługowym kontenerze Postgres. Do sprawdzenia istniejącego checkoutu migratora na tym kontenerze przekaż jego zatwierdzoną ścieżkę w -MigratorCheckoutPath. Nawet przy dostępnym checkoutcie potwierdź zgodność konfiguracji Prisma z tym samym zaufanym połączeniem przed migracją. Żadne polecenie skryptu nie publikuje obrazu, nie tworzy backupu ani nie zmienia usług.

Trzy dalsze dowody muszą pochodzić z istniejącej konfiguracji operatorskiej: punkt odtworzenia z panelu Backups właściwego wolumenu i udokumentowana ścieżka odzyskania, przetestowana możliwość startu zweryfikowanego obrazu rollbacku w Railway oraz działające staging WWW i worker, jeżeli istnieje tam uzgodniony cel dla workera. Sama obecność SHA w historii Railway nie dowodzi aktualnej dostępności obrazu. Jeżeli nie ma ścieżki bez dodatkowych kosztów, zatrzymaj przełączenie.

### Izolowany staging API

Z zalogowanego PowerShell można wykonać wdrożenie zatwierdzonego SHA w istniejącym izolowanym API:

    git pull --ff-only origin release/przemai-p1-candidate
    if ($LASTEXITCODE -eq 0) {
        pwsh -NoProfile -File .\scripts\Invoke-P1StagingApi.ps1 -RailwayCli $railwayExe -SshIdentityFile "$HOME\.ssh\id_ed25519"
    }

Skrypt celuje w usługę 1f155ed3-d2b7-4d65-b476-c040d02d8fa6 w środowisku 64404202-9c65-4076-a917-111e6448281a. Sprawdza działający deployment, prywatny endpoint, rzeczywisty stagingowy identyfikator klastra i odcięte integracje. Następnie Railway wdraża przypięty commit z istniejącego źródła, bez zmiany śledzonej gałęzi. Skrypt czeka na dokładny SHA i status SUCCESS, potem sprawdza health, klaster i wpisy siedmiu migracji P1 w nowej replice. Jeśli rejestr jest niegotowy, skrypt kończy się błędem bez uruchamiania migracji. Przed uruchomieniem potwierdź dostępny limit obecnego planu oraz brak oczekujących zmian konfiguracji stagingu. Skrypt nie tworzy usług i nie dotyka produkcji.

W istniejącej sesji operatora można zapisać logiczną kopię bez nowej usługi. Do sprawdzonego polecenia próby z `-ProductionSshSource` dodaj `-BackupArchivePath` ze ścieżką absolutną do nowego pliku w zatwierdzonym, szyfrowanym katalogu o ograniczonym dostępie oraz `-ReceiptPath` do nowego raportu. Kopia zawiera dane produkcyjne. Wybierz wcześniej zatwierdzone miejsce z retencją i ograniczonym dostępem, poza repozytorium i katalogami synchronizowanymi z usługami konsumenckimi. Skrypt tworzy plik bez nadpisywania, odtwarza te same bajty w klastrze bez dostępu do sieci, a po udanym odtworzeniu i migracji zapisuje `backupArchiveSha256` oraz `backupRestoreVerified`. Gdy próba kończy się błędem, skrypt usuwa utworzony przez siebie plik. Po przerwaniu procesu z zewnątrz samodzielnie sprawdź, czy nie pozostał niepełny plik. Raport dotyczy logicznej kopii aplikacji bez ról i grantów klastra. Przed przełączeniem nadal obowiązuje weryfikacja procedury odzyskania i obrazu rollbacku w Railway.

### Automat końcowego przełączenia

`scripts/rolloutP1.js` jest sekwencerem wydania dla 09acc2d. Wywołuj go na istniejącym zatwierdzonym hoście migratora dysponującym połączeniem Prisma do lokalnego gniazda PostgreSQL i czystym checkoutem kandydata z zainstalowanymi zależnościami. Wymaga istniejącego bezpiecznego wstrzyknięcia DATABASE_URL, bez zapisywania wartości w skryptach, plikach dowodowych lub historii powłoki. Wstępny odczyt wykonaj przez `node scripts/rolloutP1.js probe-migrator /ścieżka/do/checkoutu`. Weryfikuje transport, klaster, rejestr siedmiu migracji i odczytuje liczniki kolejek przez Prisma. Nie uruchamia migracji. Ten tryb jest niezależny od integracji Railway i Vercel.

Pełne polecenie operatorskie po podłączeniu zatwierdzonego adaptera to `node scripts/rolloutP1.js apply /ścieżka/do/checkoutu /ścieżka/do/adaptera.cjs 09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7`. W miejsce `apply` można użyć `check` i pominąć ostatni argument, aby wykonać kontrole bez zmian. Ustaw zaufane PRZEMAI_SMOKE_API i PRZEMAI_SMOKE_WEB jak wyżej. Adapter jest kodem operatorskim powiązanym z zatwierdzonymi celami. Zależy od realnej konfiguracji dostępu i nie jest jeszcze podłączony. Nie podstawiaj pliku z deklaracjami PASS.

Adapter eksportuje funkcje asynchroniczne. Każda otrzymuje przypięte candidate, rollback, production i staging. Wymagania dla operacji:

- `evidence` odczytuje aktualny stan, sprawdza dowody Railway i Vercel i zwraca obiekt w formacie sprawdzanym przez checkReleaseEvidence. Dowód logicznego backupu jest zachowany oddzielnie. Dowód migawki musi dotyczyć właściwego wolumenu i przywrócenia poza produkcją. Dowód rollbacku musi wskazywać digest pobieralnego obrazu sprawdzonego po migracji. Oba cele staging muszą być izolowane od produkcji i sprawdzone dla SHA kandydata.
- `acquireLock` potwierdza istniejącą blokadę wdrożeń utrzymywaną przez zatwierdzony runner przez całe wykonanie. `quiesce` wstrzymuje ruch, harmonogramy, wysyłkę oraz AI i potwierdza zatrzymanie starego API i wszystkich replik workera. Operacje zwracają true po weryfikacji.
- `deployApi`, `promoteWeb` i `startOneWorker` wykonują operacje na zweryfikowanych celach i zwracają odczytany SHA działającego wdrożenia. Sprawdzają blokady zewnętrznych efektów, komendy startowe i brak drugiej repliki. API wykonuje kontrolę powiązania Dekoniki i budżetu bez żądań AI.
- `functionalSmoke` sprawdza istniejące rozmowy, finanse, inwestycje, izolację i pierwszy cykl workera bez wysyłki i płatnych wywołań. `resume` wznawia ruch po PASS, pozostawiając automatyczne odpowiedzi WhatsApp wyłączone. Obie operacje zwracają true po weryfikacji.
- `contain` potwierdza odcięcie ruchu i workera po błędzie. `rollbackApps` przełącza na zweryfikowany obraz oraz poprzednie zgodne WWW i zwraca rzeczywistą rewizję uruchomionego obrazu. Rollback nie przywraca ruchu ani nie zmienia rejestru migracji. Przy niepełnym rejestrze wymagana jest operacja odzyskania przez operatora.

Sekwencer porównuje rejestr przed i po natywnej migracji, potwierdza brak aktywnych zadań i zgodność liczników oczekujących zadań. Nie uruchamiaj go w trybie apply do czasu podłączenia i sprawdzenia powyższych operacji w autoryzowanym środowisku.

### Windows z istniejącą sesją operatora

Użyj `Invoke-P1Production.ps1` z PowerShell 7.4+ oraz zalogowanymi Railway i Vercel. Wskaż plik JavaScript z istniejącej instalacji Vercel CLI (zwykle `node_modules/vercel/dist/index.js` w katalogu zwróconym przez `npm root -g`, a dokładną ścieżkę wskazuje sekcja bin pakietu). Wymagana wersja obsługuje `vercel api`, `inspect --json` i `promote`. Nie aktualizuj planu usług ani poświadczeń.

Zapisz lokalną kopię [szablonu](p1-operator-manifest.example.json) poza repozytorium i uzupełnij wyłącznie dowody bez sekretów. ID i SHA muszą pochodzić z konkretnych deploymentów, a nie z aliasów. Ustaw pola logiczne dopiero po samodzielnym potwierdzeniu odpowiednich kontroli z procedury. Potwierdź w Railway aktualną migawkę i ścieżkę odtworzenia do osobnego klastra, digest rzeczywiście uruchomionego obrazu rollbacku oraz istniejący staging worker z wyłączonymi integracjami. W Vercel sprawdź, że staging WWW łączy się wyłącznie ze staging API i zachowuje wymagane strony. Nie twórz brakujących usług w ramach tej procedury.

W istniejącym produkcyjnym kontenerze Postgres wskazane ścieżki muszą prowadzić do zatwierdzonych narzędzi wydania i osobnego, czystego checkoutu 09acc2d z natywnymi zależnościami Prisma. Adapter sprawdza SHA-256 zdalnego skryptu. Migrator musi mieć już zaufaną konfigurację środowiska prowadzącą do lokalnego gniazda PostgreSQL. Dostęp SSH do gniazda nie zapewnia samoczynnie Node, Prisma ani checkoutu w tej usłudze.

    pwsh -NoProfile -File .\scripts\Invoke-P1Production.ps1 -RailwayCli $railwayExe -VercelEntryPoint $vercelJs -ManifestPath $p1Manifest

Tryb domyślny odpytuje obie platformy i prywatny migrator. Do odrębnego sprawdzenia migratora dodaj `-ProbeMigrator`. Do rozpoczęcia zatwierdzonego okna dopisz `-Apply` po PASS. Skrypt zatrzymuje się na interaktywnych bramkach, których CLI nie poświadcza, między innymi rzeczywistym zatrzymaniu replik, blokadzie ruchu i dostępności rollbacku Railway. Po błędzie utrzymuj przerwę serwisową. Automatyczna promocja poprzedniego WWW następuje dopiero po operatorskim przywróceniu i zweryfikowaniu obrazu Railway. Migracje pozostają w bazie.

### Cztery pozostałe kontrole po przygotowaniu WWW produkcyjnego

W lokalnej kopii manifestu ustaw `productionWebHost` na `przem-hhvdizvx2-przem-ai.vercel.app`. To gotowy artefakt do przyszłej promocji, więc wpisz osobny deployment w polach staging WWW. `stageApiHost` musi wskazywać istniejącą domenę Railway przypisaną do izolowanego staging API. `rollbackStageService` i `rollbackStageDeployment` wskazują istniejące udane uruchomienie obrazu rollbacku w izolowanym stagingu. Użyj dokładnego źródła obrazu z digestem w `evidence.rollbackImage.source`. Nie twórz nowej usługi w celu uzyskania PASS.

    pwsh -NoProfile -File .\scripts\Invoke-P1Production.ps1 -RailwayCli $railwayExe -VercelEntryPoint $vercelJs -ManifestPath $p1Manifest -CheckRemaining

Polecenie w trybie odczytu zwraca cztery niezależne wyniki. Nie wykonuje backupu, migracji, ponownego wdrożenia WWW ani promocji. Brak dowodu którejkolwiek bramki kończy się kodem błędu. Jeżeli Railway nie zwraca dokładnego źródła obrazu w metadanych wdrożenia lub Vercel nie zwraca reguł przekierowań, kontrola pozostaje otwarta. Sam HTTP 200 na WWW nie poświadcza izolacji. Dowód wdrożenia obrazu z właściwym digestem uzupełnia wcześniejszą próbę zgodności z bazą. Nie zastępuje testu odtworzenia ani akceptacji operatora. Te same cztery kontrole obowiązują przed `-Apply`.

### Migrator z runtime na komputerze operatora

`-LocalMigratorCheckout` wskazuje osobny, czysty checkout SHA 09acc2d z zainstalowanymi natywnymi zależnościami dla Windows. Skrypt pobiera z Railway konfigurację SSH dla Postgres w respectful-light, używa istniejącego zaufania klucza hosta OpenSSH i przekierowuje wyłącznie losowy port loopback na loopback portu 5432 kontenera. Operator podaje istniejące poświadczenia lokalnie w oknie PowerShell. Trafiają tylko do środowiska procesu na czas próby. Nie ma połączenia z publicznym portem PostgreSQL, zmiany TLS ani instalacji w kontenerze bazy. Prisma sprawdza aktualny klaster i adres serwera w transakcji tylko do odczytu. Jeżeli relay Railway odrzuci przekierowanie TCP albo PostgreSQL nie przyjmie połączenia na loopback, ta ścieżka pozostaje zablokowana.

    pwsh -NoProfile -File .\scripts\Invoke-P1Production.ps1 -RailwayCli $railwayExe -VercelEntryPoint $vercelJs -ManifestPath $p1Manifest -LocalMigratorCheckout $p1Checkout -CheckRemaining

Do sprawdzenia tylko tunelu i Prisma użyj `-ProbeMigrator` zamiast `-CheckRemaining`. Nie zastępuj rzeczywistego testu Prisma potwierdzeniem zestawienia samego SSH.

Jeśli w izolowanym środowisku już istnieje dedykowany worker, użyj tego samego polecenia z `-PrepareStagingWorker` zamiast `-CheckRemaining` i bez `-LocalMigratorCheckout`. Operacja sprawdza istniejący proces i jego faktyczne połączenie z izolowanym klastrem przed wdrożeniem, pyta o potwierdzenie istniejącej konfiguracji i limitu, a po wdrożeniu ponownie sprawdza runtime. Brak usługi kończy procedurę przed wdrożeniem. Nie wskazuj usług oznaczonych jako staging w środowisku Railway production.

### Worker passionate-learning i osobny preview Vercel

Dla pustego `stageWorkerService` skrypt używa identyfikatora `3fdad42e-10fc-4408-a901-df94bb416285`. Deployment i SSH muszą potwierdzić właściwy projekt, izolowane środowisko oraz klaster `7708100274115854395`. Jeśli starszy manifest wskazuje inne ID, ustaw wskazane ID wprost. Tryb `-PrepareStagingWorker` ustawia SHA tylko na zweryfikowanej istniejącej usłudze.

Jeśli staging WWW nie został jeszcze przygotowany, użyj `-PrepareStagingWebCheckout $stagingCheckout` zamiast `-CheckRemaining`, bez parametru lokalnego migratora. Checkout musi wskazywać 09acc2d i być połączony z istniejącym odrębnym projektem Vercel staging przez lokalny `.vercel/project.json`. W manifeście podaj ID obu projektów, istniejące WWW produkcyjne oraz domenę staging API. Skrypt sprawdza właściciela domeny w Railway, archiwizuje dokładny commit i po sprawdzeniu dostępnego limitu przez operatora buduje preview używając wyłącznie wskazanego staging API. Po weryfikacji metadanych i reguł przekierowań wypisuje wartości trzech pól stageWeb do manifestu. Gdy manifest zawiera już udany preview, skrypt sprawdza go bez kolejnej kompilacji. Jeśli któryś z istniejących zasobów lub dowodów jest niedostępny, procedura zatrzymuje się przed przełączeniem.

Dla migratora `MIGRATOR_TUNNEL_OR_DATABASE_UNREACHABLE` i `MIGRATOR_TUNNEL_CONNECTION_CLOSED` wymagają weryfikacji forwarding w Railway i nasłuchu PostgreSQL na loopback. `MIGRATOR_DATABASE_AUTH_FAILED` oznacza odmowę uwierzytelnienia na połączeniu. `MIGRATOR_PRISMA_RUNTIME_MISSING_OR_INCOMPATIBLE` dotyczy zależności w czystym checkoutcie. Skrypt przekazuje wyłącznie kody, bez surowych błędów dostawcy.

## Minimalne wydanie przez pre-deploy Railway

Decyzja z 1 grudnia 2026. Ta sekwencja zastępuje eksperymentalną ścieżkę Invoke-P1Production.ps1 dla tego wydania. Kandydat to `09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7`. Wykorzystaj zgłoszone dowody CI, istniejący staging API, zaszyfrowany backup logiczny oraz sprawdzone odtworzenie i siedem migracji. Ponowna próba wymaga konkretnej różnicy w schemacie, źródle backupu lub użytej konfiguracji. Nie scalaj PR #114 na potrzeby przełączenia. Promocja WWW następuje niezależnie od śledzonej gałęzi.

### Warunki rozpoczęcia

| Bramka | Wymagany dowód |
| --- | --- |
| Źródło i projekt | Właściwe usługi produkcyjne API i workera w passionate-freedom, produkcyjny PostgreSQL w respectful-light; kontrola z rzeczywistej konfiguracji API musi dać klaster 7673220878021664822. Sprawdź bieżący stan rejestru migracji i zależności Prisma obrazu kandydata. |
| Odzyskanie danych | Archiwum logiczne, zweryfikowany hash i odtworzenie mogą stanowić punkt odzyskania. Potwierdź dostępność i retencję archiwum, odtwarzalne role i granty, czas odtworzenia oraz akceptowalną utratę zapisów od czasu kopii. Jeśli ten odstęp jest za długi, przygotuj aktualny punkt odtworzenia w oknie po wstrzymaniu zapisów. Migawka Railway jest dodatkową opcją, jeśli zapewnia lepsze parametry odzyskania. |
| Rollback aplikacji | Przed migracją wskaż niezmienne źródło sprawdzonego obrazu f04909be i udowodnij, że Railway może uruchomić z niego API oraz workera z właściwymi start commands. Użyj istniejącego zatwierdzonego rejestru i dostępnego środowiska lub sprawdzonego deploymentu z tym samym digestem. Gotowy rollback obejmuje zgodny poprzedni deployment Vercel. Stary produkcyjny API 198d58c nie spełnia wymogów izolacji po pojawieniu się danych P1. Kontener rollbacku ma usunięte zależności deweloperskie, więc sprawdź ścieżkę uruchomienia obrazu bez odziedziczonego npx prisma migrate deploy. |
| Kontrola ruchu i kolejki | Utrzymaj istniejącą, zweryfikowaną blokadę zapisów i wstrzymaj integracje, harmonogramy oraz wysyłkę. Przed migracją sprawdź brak aktywnych zadań i replik starego workera oraz wyłącz możliwość wejścia klientów do starego API po zmianie schematu. Ustal sposób wznowienia ruchu i odczyt stanu także w scenariuszu nieudanego deployu. |
| WWW i worker | Sprawdź metadane SHA istniejącego artefaktu Vercel, jego produkcyjny origin API oraz gotowy powrót aliasu. Worker musi mieć poprawny identyfikator klastra, sprawdzoną komendę startową z guardem, brak drugiej repliki i wyłączone efekty zewnętrzne w trakcie smoke. Bezczynna usługa stagingowa potwierdza wyłącznie dostępność zasobu. Nie używaj trzech usług z etykietą staging w środowisku production do ćwiczeń wymagających izolacji. |

Drugi projekt Vercel, nowy worker staging i prywatny migrator to opcjonalne mechanizmy. W jednym projekcie Vercel ewentualny preview staging wymaga odrębnego deploymentu, zweryfikowanego originu API staging i sprawdzenia zakresu zmiennych Preview. Do tego wydania można użyć dowodów CI i staging API oraz zaplanować kontrolę funkcjonalną przy zamkniętym ruchu. Dodatkowy staging pełnego workera jest potrzebny, jeśli produkcyjna konfiguracja startowa lub zakres działania różnią się od przetestowanych i nie da się tego sprawdzić w obecnym oknie przed wznowieniem ruchu.

### Kolejność

1. Zweryfikuj wszystkie bramki wyżej, zachowaj ID i SHA bieżących deploymentów. Wstrzymaj automatyczne wdrożenia w ramach istniejącego mechanizmu blokady wydania. Zachowaj dokładną konfigurację niezbędną do działania rollbacku przed wydaniem.
2. Włącz istniejącą blokadę ruchu, zakończ cykl aktualnego workera, zatrzymaj wszystkie jego repliki i sprawdź kolejki. Potwierdź zaufany odczyt rzeczywistego klastra, rejestr migracji i dostępność punktu odzyskania.
3. Uruchom przypięte wdrożenie API `09acc2d` na dokładnym celu Railway, pozostawiając istniejące `npx prisma migrate deploy` jako jedyną ścieżkę migracji. Nie uruchamiaj niezależnego klienta migrującego. Potwierdź na konfiguracji docelowej, że build zawiera natywną wersję Prisma i pre-deploy ma to samo prywatne połączenie z zatwierdzonym klastrem. Utrzymuj izolację starego API również w czasie nieudanego deployu. Nie ponawiaj wdrożenia przy błędzie migracji bez odczytu rejestru, ponieważ zmiany mogły zostać częściowo zapisane.
4. Po udanym pre-deploy sprawdź pełny rejestr, identyfikator klastra, budżety, health i autoryzację API. Promuj istniejący WWW przez Vercel i potwierdź alias oraz publiczne strony Meta. Nie buduj ponownie WWW.
5. Przy wciąż zamkniętym ruchu wdróż worker z tym samym SHA i uruchom jedną replikę ze sprawdzonym guardem. Potwierdź cykl i stan kolejek. Sprawdź odczyty General Agenta, finansów, inwestycji oraz istniejących rozmów i izolację spółek. Korzystaj z dowodów CI dla działań wymagających AI lub wysyłki.
6. Wznów ruch po pozytywnych kontrolach. Zostaw automatyczną wysyłkę WhatsApp wyłączoną. Zapisz SHA, identyfikatory deploymentów, wyniki smoke i punkt odzyskania.

Po błędzie utrzymuj blokadę ruchu. Gdy rejestr potwierdza ukończone migracje, można uruchomić zweryfikowany rollback aplikacji na nowym schemacie i wykonać smoke przed wznowieniem ruchu. Przy niepełnym rejestrze wymagana jest decyzja o odzyskaniu z uwzględnieniem zapisów po kopii. Nie resetuj bazy i nie wracaj na stary build z ryzykiem ekspozycji danych.

### Jednorazowy cykl staging i kopia bez powtarzania migracji

`node scripts/runStagingWorkerCycle.js` uruchamia jeden odczytowy cykl wyboru zadań tym samym selektorem co scheduler. Użyj go jako komendy jednorazowej w zweryfikowanym runtime izolowanego API (projekt `8b898b94-7bca-4a34-af28-8f114d776825`, środowisko `64404202-9c65-4076-a917-111e6448281a`, usługa `1f155ed3-d2b7-4d65-b476-c040d02d8fa6`). Przekaż tylko temu procesowi `WORKER_OWNER_USER_ID` i `PRZEMAI_STAGING_FIXTURE_EMAIL` dla wcześniej zweryfikowanego konta testowego z domeną `.invalid`. Proces potwierdza rzeczywisty klaster i konto w transakcji tylko do odczytu. Nie ładuje runnera zadań ani integracji. Wynik `PASS` poświadcza cykl odczytowy, a wcześniejszy pełny test CI pozostaje dowodem uruchomienia produkcyjnej pętli workera. Ten plik jest w commicie narzędzi operatorskich, nie w historycznym SHA rollbacku. Nie przedstawiaj wyniku tego procesu jako uruchomienia historycznego workera Railway.

Do sprawdzonego polecenia PowerShell produkcyjnego backupu po SSH dodaj `-BackupOnly`, pozostawiając `-ProductionSshSource`, `-BackupArchivePath` i `-ReceiptPath`. Podaj nową ścieżkę na istniejącym zatwierdzonym szyfrowanym wolumenie z ograniczonym dostępem, poza katalogiem repozytorium i synchronizacji. Użyj dotychczasowych poświadczeń i lokalnego pg_restore tej samej wersji głównej co PostgreSQL. Skrypt sprawdza klastry i powiązania, eksportuje tylko do tego pliku, sprawdza spis archiwum i zapisuje SHA-256. Weryfikacja spisu pozostawia backupRestoreVerified=false i nie zastępuje wcześniejszej próby odtworzenia. Nie używaj nieszyfrowanego miejsca tymczasowego. Zabezpiecz cały zasób szyfrowania i retencję przed oknem.

### Zamknięcie zapisów i usługi opisane jako staging

Przed pierwszą mutacją w oknie zmiany odczytaj konfigurację i aktywne instancje z Railway dla projektu `8b898b94-7bca-4a34-af28-8f114d776825`, środowisko `production`, oraz usług `062e25de-e89f-42b5-bb1d-11ddbbf6ed47` (WWW staging), `c38b4872-2d7c-4ec6-9422-cc560eb329fd` (API staging), `e0760856-81ba-48d9-898d-953b976ca5b1` (worker staging). Użyj `serviceInstance(environmentId:, serviceId:)` do odczytu komend startowych, cronSchedule i deploymentów oraz `variablesForServiceDeployment(projectId:, environmentId:, serviceId:)` do sprawdzenia powiązania DB i kolejek bez zwracania wartości. Dla każdej działającej usługi z dostępem do DB sprawdź przez jej rzeczywiste połączenie `SELECT system_identifier::text FROM pg_control_system()`. Brak DB potwierdź razem z brakiem backendowych procesów i produkcyjnego originu proxy. Sama nazwa ani hostname DB nie poświadczają izolacji.

Zamknij ruch na istniejącej bramie przed aplikacją dla wszystkich wejść, także webhooków, bez odpowiedzi 2xx dla odrzuconych dostaw. Potwierdź blokadę także na bezpośrednim originie Railway. Wstrzymaj auto-deploy i harmonogramy. Po zakończeniu bieżącego cyklu użyj `deploymentStop(id:)` na aktualnych aktywnych deploymentach produkcyjnego API i workerów obsługujących ten klaster, po sprawdzeniu identyfikatorów i zakresu zgody. Sprawdź brak aktywnych instancji, brak aktywnych zadań i brak nieoczekiwanych sesji zapisujących. Dopiero wtedy wykonaj świeży backup. Utrzymaj bramę aż po smoke nowej wersji. Jeśli nie istnieje skuteczna blokada bezpośredniego ruchu po starcie nowego API albo nie można ustalić wszystkich zapisujących procesów, zatrzymaj przełączenie przed preDeploy.

### Odczyt klastra i jednorazowa próba przez konektor Railway

Dla usługi passionate-learning użyj projektu `8b898b94-7bca-4a34-af28-8f114d776825`, środowiska `64404202-9c65-4076-a917-111e6448281a` i usługi `3fdad42e-10fc-4408-a901-df94bb416285`. Zweryfikuj te trzy identyfikatory przez konektor. Guard API dopuszcza wyłącznie `1f155ed3-d2b7-4d65-b476-c040d02d8fa6`; guard jednorazowej próby dopuszcza także passionate-learning, na identycznych warunkach sieci i integracji. Nie zastępuj rzeczywistych zmiennych Railway wartościami podanymi ręcznie.

Na runtime zawierającym narzędzia z gałęzi ops/p1-cloud-rollback zleć jednorazowe wykonanie przez konektor. Ustaw `WORKER_OWNER_USER_ID` i `PRZEMAI_STAGING_FIXTURE_EMAIL` dla istniejącego konta testowego .invalid jedynie w środowisku tego procesu. Użyj:

    node scripts/runStagingWorkerCycle.js

Jeśli konektor udostępnia wyłącznie konfigurację usługi, użyj istniejącego bezczynnego workera staging jako celu jednorazowego deploymentu. Zachowaj jego konfigurację i źródło, sprawdź prywatne powiązanie DB i brak preDeploy wykonującego migrację, użyj startCommand powyżej oraz restartPolicyType NEVER, po czym przywróć zapisaną konfigurację. Nie używaj takiego mechanizmu na produkcji. PASS potwierdza jeden odczytowy cykl i nie uruchamia agentów ani integracji.

Odczyt klastra z istniejącego runtime aplikacji zawierającego narzędzie:

    node scripts/readRailwayPostgresCluster.js 8b898b94-7bca-4a34-af28-8f114d776825 64404202-9c65-4076-a917-111e6448281a 3fdad42e-10fc-4408-a901-df94bb416285

Dla staging API zamień wyłącznie ostatni argument na `1f155ed3-d2b7-4d65-b476-c040d02d8fa6`. Oczekiwany klaster staging to `7708100274115854395`. Sonda wypisuje tylko status i identyfikator klastra. Na obrazie Postgres bez Node, jeśli konektor potrafi uruchomić komendę w istniejącym kontenerze bazy, użyj klienta z tego obrazu przez lokalne gniazdo:

    sh -c 'set -eu; export PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=5000" PGPASSWORD="${POSTGRES_PASSWORD:-}"; exec psql -X -w -qAt -v ON_ERROR_STOP=1 -h /var/run/postgresql -U "${POSTGRES_USER:-postgres}" -d railway -c "$1" 2>/dev/null' probe "SELECT system_identifier::text FROM pg_control_system() WHERE inet_server_addr() IS NULL AND current_setting('transaction_read_only') = 'on'"

Polecenie psql wymaga autoryzowanego dostępu do właściwego runtime. API metadanych Railway nie wykonuje SQL i sam odczyt zmiennych nie poświadcza identyfikatora klastra.

### Ostateczna bramka przerwy produkcyjnej

Stan z 2 grudnia 2026: operator potwierdził cykl schedulera (cycles:1, users:1), produkcyjny klaster 7673220878021664822, historyczny staging 7703679916589985852 i izolowany staging 7708100274115854395. Nie powtarzaj tych testów. Zamrożony kandydat 09acc2d nie ma potwierdzonego trybu maintenance. Dotychczasowy mechanizm produkcyjny pozostaje więc wymagany: odwracalna blokada wszystkich metod HTTP na wszystkich zewnętrznych wejściach, wraz z bezpośrednią domeną Railway. Same aliasy Vercel i domena własna API nie obejmują tego originu. Nie rozpoczynaj okna, jeżeli istniejąca infrastruktura nie potrafi utrzymać tej blokady po starcie nowego API.

1. Przed oknem ustal wszystkie domeny i istniejący mechanizm blokady. Przećwicz jego włączenie i cofnięcie na istniejącym stagingu, w tym dostęp do odczytowego smoke z zaufanej sieci podczas blokady. Konfiguracja bramy powinna zwracać HTTP 503, `Cache-Control: no-store` i `X-PrzemAI-Maintenance: <WindowId>` bez przekazywania żądań do upstreamu. Zachowaj bieżące ID API, WWW i workera, sprawdzone źródło GitHub rollbacku f04909be, start commands i możliwość uruchomienia rollbacku produkcyjnego bez preDeploy Prisma. Ustal sposób wyłączenia automatycznych wywołań i potwierdź, że API i worker mają jedną ścieżkę migracji. Przed oknem uruchom poniższy skrypt bez przełącznika BackupAfterFreeze. To sprawdza wymagania lokalne, a nie infrastrukturę.
2. W oknie zamknij wszystkie wejścia, wstrzymaj auto-deploy i harmonogramy. Pozwól staremu workerowi zakończyć cykl, potem zatrzymaj aktualne deploymenty produkcyjnego API i workerów zapisujących do klastra 7673220878021664822, używając `deploymentStop(id:)` dopiero po odczycie ich aktualnych ID i właścicieli. Potwierdź brak aktywnych instancji w Railway. Pozostaw blokadę aktywną na czas backupu, migracji i smoke.
3. Uruchom ten sam skrypt z `-BackupAfterFreeze`. Przekaż wszystkie zewnętrzne originy API, w tym domenę Railway, i aktualny origin WWW. Skrypt testuje 503 z markerem okna bez podążania za przekierowaniami. Wysyła wyłącznie puste sondy bez uwierzytelnienia na trasach zapisów i webhooków, po zaliczeniu odczytowych sond bramy. BackupOnly sprawdza zero aktywnych zadań oraz zero innych sesji klienta PostgreSQL przed i po zapisie archiwum. Te dwa odczyty uzupełniają blokadę ruchu, która musi obowiązywać w sposób ciągły. Skrypt blokuje zapis poza w pełni zaszyfrowanym i chronionym wolumenem BitLocker oraz sprawdza spis i SHA-256 kopii. Użyj zatwierdzonego katalogu z kontrolą dostępu i retencją.
4. Dopiero po `BACKUP_AND_FENCE_PASS` wykonaj `serviceInstanceDeployV2` albo `railway redeploy --commit` na zweryfikowanym produkcyjnym API. Użyj istniejącego źródła wskazującego dokładny SHA 09acc2d. Railway wcześniej ignorował parametr SHA, dlatego zgodność śledzonego źródła sprawdź **przed** wywołaniem preDeploy. Istniejący `npx prisma migrate deploy` pozostaje jedynym punktem migracji. Przed startem workera i promocją WWW odczytaj dokładny SHA wdrożenia, health, klaster i pełny rejestr migracji. Nie ponawiaj automatycznie po błędzie migracji.
5. Przy aktywnej bramie promuj istniejący deployment WWW na Vercel i potwierdź alias. Uruchom jedną replikę P1 z produkcyjnym guardem i wyłączonymi integracjami na czas smoke. Sprawdź odczyty General Agenta, finansów, inwestycji i istniejących wątków Telegram/WhatsApp oraz odmowę odczytu obcej spółki. Po PASS wznów ruch, pozostaw automatyczną wysyłkę WhatsApp wyłączoną. Gdy coś zawiedzie, utrzymaj 503 i zatrzymaj nowego workera. Przy kompletnym rejestrze migracji przywróć sprawdzony f04909be bez preDeploy Prisma oraz poprzedni zgodny WWW. Przy niepełnym rejestrze zatrzymaj się na analizie odzyskania. Nie przywracaj ruchu do 198d58c po migracji.

Korzystaj z PowerShell 7.4+, podając pełną ścieżkę do standalone railway.exe. Wrapper przekazuje argumenty jako tablice i ponownie używa wcześniej sprawdzonej ścieżki SSH bez TTY. Przykład, użyj zatwierdzonych domen i katalogu:

    & .\scripts\Invoke-P1CutoverBackup.ps1 -RailwayCli $railwayExe -ApiOrigins $productionApiOrigins -WebOrigin $productionWebOrigin -WindowId $windowId -EncryptedBackupDirectory $encryptedBackupDirectory

Dodaj `-BackupAfterFreeze` dopiero po uzyskaniu potwierdzenia zatrzymania usług. Wrapper kończy się przed mutacją deploymentu. Railway i Vercel przełącz w tej samej autoryzowanej sesji według kroków 4–5.

### Blokada w istniejącej usłudze Railway

Generator w PowerShell 7.4+:

    $fenceOnly = & .\scripts\Get-P1MaintenanceStartCommand.ps1 -WindowId $windowId -FenceOnly
    $guardedApi = & .\scripts\Get-P1MaintenanceStartCommand.ps1 -WindowId $windowId

Wynik jest kompletnym startCommand dla Railway. Osłona przejmuje port PORT (8080 na produkcji). Oba publiczne hosty używają tego listenera. Każde żądanie zamkniętego listenera kończy się przed Express z 503, no-store i markerem okna. Kod aplikacji i SHA 09acc2d oraz f04909be pozostają identyczne. Port sterowania i odczytów jest dostępny wyłącznie na 127.0.0.1:18080. Nie ustawiaj dla niego domeny ani proxy.

Przed oknem wypróbuj na istniejącym staging API. Zachowaj dokładną konfigurację, wyklucz preDeploy z migracją i sprawdź runtime oraz routing do odizolowanego klastra. Zastosuj fence-only, potwierdź publiczne 503, następnie użyj guarded API i wykonaj z autoryzowanego procesu w tym samym kontenerze:

    curl -fsS http://127.0.0.1:18080/__przemai_maintenance/status
    curl -fsS http://127.0.0.1:18080/health
    curl -fsS -X POST http://127.0.0.1:18080/__przemai_maintenance/open
    curl -fsS -X POST http://127.0.0.1:18080/__przemai_maintenance/close

Sprawdź zmianę publicznego statusu po otwarciu i zamknięciu, a następnie przywróć dokładną poprzednią konfigurację stagingu. Użyj wyłącznie zatwierdzonych odczytów wewnętrznych z normalną autoryzacją. Jeśli Railway ma skonfigurowany healthcheck HTTP, podczas próby wymaga on czasowego wyłączenia, ponieważ publiczny port zwraca 503 również dla /health. Zachowaj ustawienie do odtworzenia. Gdy nie można kontrolowanie zmienić konfiguracji bez niezamierzonego preDeploy, nie zaczynaj przerwy.

Na produkcji uruchom najpierw fence-only na dotychczasowym SHA, bez preDeploy Prisma. Ten tryb nie ładuje aplikacji, nie łączy się z bazą i nie może otworzyć ruchu. Potwierdź wycofanie wszystkich starych instancji, zakończenie pracy i zatrzymanie starego workera. Następnie uruchom Invoke-P1CutoverBackup.ps1 z BackupAfterFreeze i podaj m.in. oba wymagane originy HTTPS, api.przemai.pl oraz przemai-production.up.railway.app. Jeśli pozostawiasz statyczny WWW i blokujesz jego trasy API, jawnie dodaj ApiOnlyWeb. Bez tej opcji obowiązuje też 503 na stronie głównej WWW.

Po PASS backupu przełącz źródło na potwierdzony 09acc2d, używając guarded startCommand oraz istniejącego pojedynczego preDeploy Prisma. Utrzymaj publiczne 503. Sprawdź rejestr migracji i smoke z loopback, promuj WWW i zweryfikuj jedną replikę workera. Guarded API wyłącza powiadomienia i rejestrację webhooka Telegrama oraz wysyłkę WhatsApp na czas działania tej instancji. Otwórz ruch wyłącznie z loopback aktualnej, zweryfikowanej instancji. Replika po restarcie zawsze startuje zamknięta. Przy błędzie utrzymaj 503 i, jeśli rejestr jest kompletny, użyj rollbacku f04909be z guarded API bez ponownego preDeploy Prisma. Powrót do zwykłego startCommand i healthchecku wymaga kontrolowanego ponownego wdrożenia tego samego SHA bez ponownego uruchomienia migracji. Przywróć standardowy preDeploy dla następnego wydania w sposób, który nie uruchamia nieplanowanego deploymentu.
