# PrzemAI P1 — próba wydania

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

Uruchom [Invoke-RailwayP1.ps1](../../scripts/Invoke-RailwayP1.ps1) z katalogu repozytorium. Potrzebujesz PowerShell 7.4+, Git, samodzielnego `railway.exe` z istniejącą sesją `railway login`, klienta PostgreSQL 16 lub nowszego (`psql.exe` i `pg_dump.exe`) oraz lokalnego Docker Desktop w trybie kontenerów Linux. Klient PostgreSQL musi obsługiwać `sslrootcert=system`. Użyj zaufanego hosta operatorskiego z zaszyfrowanym dyskiem, w tym magazynem Docker Desktop i pamięcią wymiany. Skrypt używa projektu `8b898b94-7bca-4a34-af28-8f114d776825` i jawnie wskazuje środowisko dla każdego odczytu.

Raz ustal nazwy lub identyfikatory zgodnych usług w Railway. Oczekiwany identyfikator telefonu weź z zatwierdzonego powiązania Dekoniki. Dla kolejnych kandydatów pobierz commit do repozytorium i podaj jego pełny SHA w `Candidate`. Pozostałe argumenty możesz pozostawić w lokalnym profilu operatorskim.

```powershell
$release = @{
  Candidate                      = '2eabd1abf537fb27fdbf9fbf83f0bbe4d4f23eaf'
  ProductionDatabaseService      = '<usługa PostgreSQL produkcji>'
  ProductionWorkerService        = '<worker produkcji>'
  StagingDatabaseService         = '<usługa PostgreSQL stagingu>'
  StagingApiService              = '<API stagingu>'
  StagingWorkerService           = '<worker stagingu>'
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
