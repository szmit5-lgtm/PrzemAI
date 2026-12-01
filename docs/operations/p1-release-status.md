# Stan wdrożenia P1

Ostatnia weryfikacja odnośników Git, 30 listopada 2026. [Procedura wydania](railway-p1-candidate.md)

## Potwierdzone technicznie

- Zatwierdzony kod wdrożenia to `fd8abc556f5fb8c76f8abe19eb5fe3add15be1f3`. Testy, migracje oraz rollback na syntetycznym PostgreSQL zostały zakończone dla tego SHA. [CI backendu](https://github.com/szmit5-lgtm/PrzemAI/actions/runs/46385059399) · [CI WWW](https://github.com/szmit5-lgtm/PrzemAI/actions/runs/46385059222)
- [PR #114](https://github.com/szmit5-lgtm/PrzemAI/pull/114) dodaje jeden workflow. Workflow działa ręcznie z `main` i pobiera dokładnie zatwierdzony SHA. `main` nadal wskazuje `62e2bc726f5081728c95a16357be573a578f5fa9`.
- GitHub wylistował artefakt rollbacku `15359438722` w zakończonym teście. Próba pobrania bez dostępu zwróciła HTTP 404. Suma pakietu GitHub i suma archiwum obrazu są odrębnymi kontrolami. [Artefakty CI](https://github.com/szmit5-lgtm/PrzemAI/actions/runs/46385059399#artifacts)

## Zmiana operacyjna


- Diagnostyka połączenia produkcyjnego jest w `e6b4894f9cae3c2205156a55b0e76257ad34b64e`, przypięta w PR #114 przy SHA `babed5fd39043830d7a12bc665aa0f205553646e`. Test rzeczywistego PostgreSQL 18 potwierdził akceptację zaufanego certyfikatu z właściwym SAN i odmowę przy innej nazwie hosta. CI potwierdziło kody błędów i brak surowej diagnostyki w wyniku. Przyczyna rzeczywistego kodu 2 wymaga uruchomienia sondy z autoryzowanej sesji. Pobranie artefaktu `15401705064` z tej sesji zwróciło 404 i nadal wymaga uwierzytelnionego dostępu. [CI backendu](https://github.com/szmit5-lgtm/PrzemAI/actions/runs/46467207203) · [CI WWW](https://github.com/szmit5-lgtm/PrzemAI/actions/runs/46467207244)

- Prywatny staging obsługuje kod próby `8f5f6b97e67982dca12b9481c764e72e13ed4df4`, przypięty w PR #114 przy SHA `59915d07563d509659296b9f44b1564941388fcd`. CI przeszło próbę migracji na syntetycznym PostgreSQL 18 ze stagingiem bez publicznego URL. Lokalnie wykonano też właściwe zapytanie przez gniazdo Unix na rzeczywistym silniku PostgreSQL 18. Połączenie SSH do rzeczywistego stagingu i wynik próby na rzeczywistej kopii pozostają do potwierdzenia. [CI backendu](https://github.com/szmit5-lgtm/PrzemAI/actions/runs/46465159857) · [CI WWW](https://github.com/szmit5-lgtm/PrzemAI/actions/runs/46465159751)

- Automatyzacja obsługuje klienta i izolowany klaster PostgreSQL 18, jawne zakresy osobnych projektów baz i staging bez dedykowanego workera. PR #114 przypina zatwierdzony kod aplikacji oraz osobny commit skryptu kontrolnego. PR po poprawkach ma SHA `0c0b4eee372c4e02eb3ad04046e161f015366489`, a przypięty kod próby ma SHA `85bd928530bbb541171fa5430a0e6f9119190a17`. Test chmurowy przeszedł na syntetycznym PostgreSQL 18 z osobnym projektem bazy i stagingiem bez workera. Rzeczywiste powiązanie bazy, próba na kopii produkcji i rollback w środowisku wdrożeniowym pozostają otwarte. [CI backendu](https://github.com/szmit5-lgtm/PrzemAI/actions/runs/46435865396) · [CI WWW](https://github.com/szmit5-lgtm/PrzemAI/actions/runs/46435865355)
- Według ostatnich zapisów produkcyjne WWW w Vercel śledzi `main`. Potencjalna baza w `respectful-light` wymaga potwierdzenia powiązania `DATABASE_URL`. [Obserwacje infrastruktury](railway-p1-candidate.md#zaobserwowane-konfiguracje-30112026)

## Stan zgłoszony przez właściciela

- Sonda `psql` dla produkcyjnego `respectful-light / Postgres` zgłosiła `PG_TLS_CERTIFICATE_UNTRUSTED`. Dodano weryfikację niezależnie zatwierdzonego CA oraz odczytową sondę tożsamości przez SSH. Dopasowanie nazwy publicznej i łańcucha certyfikatów w rzeczywistym środowisku nadal wymaga wyniku. [Procedura CA i SSH](railway-p1-candidate.md#niezależne-zaufanie-do-ca-i-sonda-ssh-produkcji)

- Właściciel potwierdził `SSH_OK` na `Postgres-Vycl` z istniejącym kluczem. Kolejna próba zatrzymała się wcześniej, na połączeniu `psql` do produkcji w fazie `source-identities`. Kod zakończenia 2 nie wskazuje samodzielnie przyczyny. Dodano krótki tryb odczytowy z klasyfikacją TLS, DNS, sieci i uwierzytelnienia. [Polecenie diagnostyczne](railway-p1-candidate.md#diagnostyka-połączenia-produkcyjnego)

- Właściciel potwierdził źródło produkcyjne `respectful-light / Postgres`, dostęp do pięciu usług w swoim środowisku oraz brak `DATABASE_PUBLIC_URL` w `Postgres-Vycl`. W lokalnej próbie kod `85bd928` zatrzymał się na odczycie brakującej zmiennej. Zmiana obsługuje to przez prywatny odczyt identyfikatora po SSH. Rzeczywisty przebieg po poprawce nadal wymaga wyniku PASS. [Polecenie uruchomienia](railway-p1-candidate.md#staging-bez-publicznego-endpointu)

- Ostatnio zgłoszone SHA produkcyjnego backendu to `198d58c5b96c3cde83424280443ed62d9be7cb0f`. Bieżący SHA produkcji wymaga sprawdzenia w Railway.
- Właściciel zgłosił wcześniejsze pobranie obrazu rollbacku. Lokalizacja zatwierdzonej kopii i jej suma są do potwierdzenia.

## Bramki przed wdrożeniem

1. Odczytaj konfigurację źródeł produkcyjnych w Railway i Vercel. Ustal, czy scalenie do `main` uruchomi deploy. Sprawdź też reguły środowiska GitHub `railway-p1-rehearsal`. W wariancie z PR #114 środowisko musi dopuszczać `main` i wymagać niezależnego recenzenta. Wznowienie wymaga autoryzowanego dostępu odczytowego do tych ustawień.
2. Zweryfikuj archiwum rollbacku według jego pliku `.sha256` i jego dostępność w środowisku wdrożeniowym. Użyj zatwierdzonej kopii lub uwierzytelnionego pobrania z GitHuba.
3. Po kontroli scalenia i środowiska uruchom próbę na izolowanej kopii rzeczywistej bazy. Zapisz link do wyniku PASS dla zatwierdzonego SHA. Wynik CI na danych syntetycznych jest już potwierdzony.
4. Po zaliczeniu bramek wykonaj etapowy cutover i testy produkcyjne według procedury P1. Ostatnia próba z Codexa zatrzymała się przed zmianami produkcyjnymi, ponieważ Railway CLI zwrócił `Unauthorized`, a proxy odrzuciło połączenie z API. Wznowienie wymaga autoryzowanej sesji Railway i łączności z `backboard.railway.app`.

Na checkoutcie `7477baa` operator doszedł do produkcyjnej sondy SSH i otrzymał `PRODUCTION_PRIVATE_SSH_PROBE_FAILED`. Kod obejmował zarówno błędy SSH, jak i wykonanie `psql` po stronie serwera. Sonda koduje teraz te przypadki osobno i sprawdza gniazda w `/var/run/postgresql` oraz `/tmp`. Wynik sondy na produkcji pozostaje do potwierdzenia.

Operator zgłosił `PASS` sondy produkcyjnego klastra przez Railway SSH i gniazdo Unix w trybie tylko do odczytu. Pełna próba może teraz użyć trybu `-ProductionSshSource` z tej samej autoryzowanej sesji. Wynik na rzeczywistych danych i dostępność zweryfikowanego rollbacku pozostają warunkami przełączenia produkcji.

Operator podał produkcyjnego workera `PrzemAI-worker-production` i API stagingu `PrzemAI-isolated-api-test`. Próba dotarła do odczytu tożsamości prywatnego `Postgres-Vycl` i zwróciła ogólny błąd sondy. Staging korzysta teraz z tej samej sondy gniazda Unix co produkcja, z normalizacją końców linii Windows i rozróżnieniem fazy SSH, połączenia PostgreSQL oraz zapytania. Potwierdzenie rzeczywistego identyfikatora stagingu pozostaje wymagane.

Operator zgłosił pomyślne połączenie z obydwoma klastrami oraz odtworzenie archiwum w izolowanym kontenerze. Próba zatrzymała się na `restore-before`. Ogólny `COMMAND_FAILED_1` ukrywał przyczynę zwróconą przez proces kontrolny. Poprawka rozróżnia błędy uruchomienia kontenera, Prisma, uprawnień, schematu i rejestru migracji. Izolowana kontrola ma jawny limit 60 sekund zamiast domyślnych 5 sekund interaktywnej transakcji Prisma. Faktyczna przyczyna na kopii produkcji nadal wymaga wyniku z poprawionego skryptu.

Operator potwierdził przywrócenie kopii w odizolowanym klastrze i zgłosił `MIGRATION_LEDGER_CHECKSUM_MISMATCH`. Wszystkie 16 migracji obecnych w ostatnio zgłoszonym SHA produkcji `198d58c` są identyczne bajtowo w kandydacie `fd8abc5`. Siedem plików dodano później. Odczytowa sonda `-DiagnoseMigrationLedger` porównuje rzeczywisty rejestr z kandydatem, zapisanym SHA produkcji i lokalną historią Git, w tym warianty LF i CRLF. Ujawnia wyłącznie nazwy znanych migracji i sposób dopasowania. Bramka wdrożeniowa nadal wymaga dokładnej zgodności bajtów. Przywrócenie historycznego pliku wymaga dowodu z rzeczywistego rejestru.

Odczyt rzeczywistego rejestru potwierdził 16 zakończonych migracji. Sześć najstarszych (od `20260725133257_init` do `20260812172421_add_user_settings`) odpowiada wersjom CRLF tych samych plików SQL, pozostałe dziesięć odpowiada wersjom zapisanym w Git. Silnik Prisma przypięty dla P1 porównuje także warianty końców linii. Preflight akceptuje dokładny SHA-256 albo wariant różniący się wyłącznie LF/CRLF. Nadal odrzuca modyfikację SQL oraz błędy rejestru. Kandydat aplikacji pozostaje `fd8abc556f5fb8c76f8abe19eb5fe3add15be1f3`. Próba CI odtwarza sześć wpisów CRLF w syntetycznym PostgreSQL 18 i uruchamia natywne `prisma migrate deploy` z kandydatem.

Operator zgłosił PASS rzeczywistej odizolowanej kopii dla fd8abc5 o 23:29:51 czasu polskiego z 7 migracjami, pustymi kolejkami i zachowanymi liczebnościami kluczowych tabel. Lokalny raport pozostaje do sprawdzenia. Otwarta jest weryfikacja bieżącego produkcyjnego deploymentu Railway i Vercel, trwałego punktu odtworzenia, prywatnego migratora oraz wdrażalnego obrazu rollbacku. [Kolejność i polecenia rollout’u](railway-p1-candidate.md#rollout-po-próbie-na-rzeczywistej-kopii)

Kontrola zgodności wykazała, że startGuardedP1Worker.js w fd8abc5 uruchamia stare porównanie ścisłych sum i zablokuje worker na znanych wpisach CRLF. Do zatwierdzenia zaproponowano wspólny runtime SHA 09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7. Kod aplikacji i migracje są identyczne między SHA, a nowszy SHA zawiera poprawkę bramki workera. [CI backendu](https://github.com/szmit5-lgtm/PrzemAI/actions/runs/46526430006) · [CI WWW](https://github.com/szmit5-lgtm/PrzemAI/actions/runs/46526430016)

Operator zakończył Test-P1Rollout.ps1 z wynikiem rehearsalReceiptMatches=true. Zweryfikowane lokalnie przez operatora archiwum rollbacku ma SHA-256 ade96bd2a5262a3282f51f7485192f80d768cb92e7dfd79dbd36a7997cba7bb0, a załadowany obraz ID sha256:8006cf968ed1d9971e89819cc36a5b5f216814add0cfd1f84045c9b6fd2177ea. Operator podał deploymenty API 7c9df0b0-fb7a-48a3-8da5-08f43d0b48ec, worker 7f3a90e2-c872-4f62-953f-a50d4f816aae i WWW dpl_E79buPNYHxRNa5NBLtTa1UKUH5fc. Docelowy SHA to 09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7. Dostępność obrazu w lokalnym Dockerze i możliwość pobrania go przez Railway są odrębnymi bramkami.

Operator odczytał rzeczywiste SHA API 198d58c, workera 729ef73 i izolowanego API staging ee7015a. Lokalny rollback jest zgodny, a w historii Railway nie znaleziono wdrożeń oznaczonych rewizją obrazu rollbacku. Odczyt prywatnego gniazda działa, lecz checkout migratora pozostaje niepotwierdzony. Skrypt Invoke-P1StagingApi.ps1 wykonuje wdrożenie 09acc2d tylko na istniejącym izolowanym API po sprawdzeniu środowiska, usługi, klastra oraz blokad integracji. Po wdrożeniu sprawdza health i rejestr siedmiu migracji. Izolowane cele WWW i workera oraz trwały backup i dostępny w Railway obraz rollbacku pozostają do potwierdzenia.

Operator zgłosił, że staging API dla `09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7` przeszło kontrole health, klastra i rejestru migracji. Deployment `08cfb3b3-5621-47f1-8fa3-28e98bb2b480` zastąpił `6c0204bd-fb30-4982-aa62-17af7a875beb`. W tej sesji Railway CLI zwróciło `Unauthorized`, więc dowód pochodzi z sesji operatora. Staging WWW, staging worker, trwały backup, wdrażalny rollback i prywatny migrator pozostają otwarte. Brak zgody na cutover wynikającej z raportu staging API.

1 grudnia 2026 operator zgłosił PASS ponownego odtworzenia trwałej kopii logicznej produkcji i siedmiu migracji. Kopia jest zaszyfrowana AES-256, SHA-256 zgodny, backupRestoreVerified=true i productionChanged=false. Nie powtarzamy tej próby bez zmiany dowodu. Osobno pozostają do potwierdzenia migawka wolumenu Railway, możliwość uruchomienia obrazu f04909be przez Railway, połączenie Prisma na prywatnym migratorze, staging WWW i worker. Wznowiona sesja chmurowa zwróciła Railway Unauthorized i HTTP 403 od proxy dla API Railway. Rollout P1 nie wystartował.

Operator zgłosił zielone CI backendu i frontendu dla fae7379. Dodano adapter do lokalnej sesji Railway/Vercel i przyrostowy preflight z prywatnym migratorem po SSH. Adapter odczytuje identyfikatory deploymentów, SHA i alias WWW, wdraża przypięte API oraz promuje przygotowany WWW. Zatrzymanie replik, panel kopii i przywrócenie zweryfikowanego obrazu Railway pozostają bramkami operatorskimi. Integracji nie uruchomiono na produkcji.

Operator zgłosił READY i HTTP 200 dla przyszłego WWW produkcji https://przem-hhvdizvx2-przem-ai.vercel.app z checkoutu 09acc2d oraz brak przełączenia domeny. Dodano tryb CheckRemaining dla istniejących wdrożeń. W tej sesji Railway CLI zwróciło Unauthorized, a proxy zablokowało odczyt Vercel kodem 403. Dowody z zalogowanej sesji są nadal potrzebne dla migratora, obrazu rollbacku i izolacji obu celów staging. Produkcji nie przełączono.

1 grudnia 2026 operator udzielił zgody na rollout po przejściu bramek. Zalogowana sesja lokalna zgłosiła brak Node/Git w kontenerze Postgres oraz brak zweryfikowanych celów rollbacku i stagingu WWW/workera. Przygotowano opcjonalny lokalny runtime Prisma przez tunel SSH. Rzeczywista dostępność przekierowania pozostaje do sprawdzenia z zalogowanej sesji. Z chmury Railway zwróciło Unauthorized. Produkcja pozostaje przed przełączeniem.

Zgłoszony istniejący worker passionate-learning ma ID 3fdad42e-10fc-4408-a901-df94bb416285 i klaster 7708100274115854395. Dodano ten cel jako domyślny z zachowaniem weryfikacji projektu, środowiska i klastra w runtime. Dodano bezpieczne kody błędów migratora oraz opcję przygotowania preview w istniejącym odrębnym projekcie staging Vercel. Autoryzowana sesja nadal musi potwierdzić routing preview, rzeczywiste połączenie migratora i działający rollback Railway. Nie uruchomiono ponownej kompilacji gotowego WWW ani powtórki próby migracji.

## Decyzja po audycie z 1 grudnia 2026

`09acc2d1674b1fb38b44c5a3d20d2ee0bd3fd1c7` pozostaje SHA wydania. Git potwierdza dziesięć commitów do `99cb9cf` obejmujących wyłącznie dokumentację, narzędzia i testy. Operator potwierdził przez API 11 usług Railway i cztery instancje PostgreSQL w sprawdzonych środowiskach, trzy usługi o nazwach stagingowych w środowisku production, bezczynny proces w passionate-learning, pojedynczy projekt Vercel i preDeployCommand `npx prisma migrate deploy` produkcyjnego API. Railway CLI w sesji chmurowej zwraca Unauthorized. Nie uruchomiono przełączenia. [Procedura minimalnego wydania](railway-p1-candidate.md#minimalne-wydanie-przez-pre-deploy-railway)
