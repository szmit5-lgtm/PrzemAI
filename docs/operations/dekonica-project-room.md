# Dekonica i rozmowy projektowe

Stan z 20 grudnia 2026 r. (UTC), PRZ-10.

## Działa na produkcji

- Obie domeny przemai.pl i www.przemai.pl wskazują wdrożenie Vercel `dpl_FnJTCmrFq4fk6AaDkTCECoDjSq4t`, SHA `e62c77f1cb49a86a4174dcedd736deee0347842f` z [PR #131](https://github.com/szmit5-lgtm/PrzemAI/pull/131). Cztery kontrole GitHub zakończyły się powodzeniem. WWW odpowiada 200, health API 200, anonimowy odczyt spółek 401.
- Po zalogowaniu otwórz Dekonikę, następnie Inwestycje → Mielno albo Zgorzelec → Koszty i decyzje → Podsumuj projekt. To odczyt istniejących raportów zakupów od 2020 r. do bieżącego roku UTC. Kwoty uwzględniają automatyczne przypisania. Każda waluta ma osobną sumę i odnośniki do raportów. Lista zadań obejmuje 100 najnowszych wpisów. Ten wariant nie zapisuje rozmów i nie odczytuje prywatnej poczty.
- Produkcyjne API i worker Railway działają na `7377d0f6b7c1f78ae546d3085d4aaaa2c58ce8e9`. Worker 18 grudnia o 13:56 UTC zgłosił jeden nowy XML, jeden duplikat i 59 błędów opisu. Log nie zawierał kwot ani przypisań. Sprawdzenie rekordów wymaga uwierzytelnionej sesji z dostępem do finansów. Nie potwierdzono sum na rzeczywistych dokumentach.
- W razie regresji samego WWW przywróć poprzednie gotowe wdrożenie Vercel `dpl_7WLtB35Btorvqg8YQaGGX5CCZ3vW` z SHA `208a4c8a06442caaf8e3838f983467229d2073e0` i sprawdź oba adresy.

## Kandydat pełnego wątku

Kod aplikacji `413a90500dc088bfa319cca958722191356b635f` bazuje na #131 oraz zawartych w nim zmianach #118, #129 i #130. Sprawdzono także diagnostykę #124 i aktualizację #128 do `e270b81`. Wykorzystano wartości prób z #128. Limit 200 zł objęto też kontrolą w czasie wykonywania. Zewnętrzny transport AI pozostaje zablokowany. Płatne AI wymaga osobnego wydania po weryfikacji projektu, wyłączności klucza, cen brutto, wspólnego licznika UTC oraz rollbacku.

1. Przed wdrożeniem API rozdziel oczekujący pakiet zmian limitów w Railway od wydania kodu. Nie stosuj go automatycznie. Sprawdź aktualność produkcyjnego SHA, potwierdzoną kopię i tożsamość bazy zgodnie z [procedurą P1](railway-p1-candidate.md). Bez okna operacyjnego i potwierdzonych warunków nie uruchamiaj migracji. Uzgodnij wersję weryfikatora z #128 przed scaleniem równoległych gałęzi.
2. Nowa migracja `20261219221500_investment_room` dodaje jedną tabelę i indeksy. Nie zmienia dokumentów KSeF. Po migracji i wdrożeniu API pole `roomEnabled` w panelu aktywuje wątek w zgodnym WWW. Stare API pozostawia widok odczytowy. Podsumowania korzystają z identyfikatorów źródeł i ponawiają weryfikację dostępu. Zmiana zestawu faktur wymaga nowego podsumowania. Aktualny prywatny podgląd maili trzeba po odświeżeniu pobrać ponownie. Nie trafia do wspólnej historii.
3. Dla każdej skrzynki HOME.PL serwer potrzebuje odrębnego zestawu ustawień z prefiksem `DEKONICA_PERSONAL_MAIL_` albo `DEHERUS_PERSONAL_MAIL_` oraz końcówkami `ORGANIZATION_ID`, `OWNER_USER_ID`, `IMAP_HOST`, `PASSWORD` i `ENABLED`. Używaj wyłącznie zatwierdzonego magazynu sekretów. Brak konfiguracji zwraca przyczynę w interfejsie. Dekonica odczytuje 14 dni, do 150 ostatnich wiadomości na folder, pierwsze 64 KiB wiadomości przychodzącej. Deherus sprawdza samo połączenie. Nie zmieniano ustawień kont ani poświadczeń.
4. W panelu Telegram i WhatsApp w projekcie wybierz kod, powiąż konto w prywatnym czacie i skopiuj polecenie z identyfikatorem. Wpis `/projekt <id> tekst` trafia do zespołu. Wpis `/projekt <id> ?Ile kosztowała inwestycja?` dodaje również podsumowanie w WWW. Polecenia nie wysyłają odpowiedzi do komunikatorów. Powiązanie projektowe Telegrama można cofnąć osobno. Istniejące ogólne powiązania mają własny cykl życia. Nie wysyłano rzeczywistych wiadomości.
5. Przy wycofaniu wyłącz przyjmowanie poleceń projektowych przed cofnięciem obsługi webhooków, aby starszy handler nie przetworzył ich jako zwykłych wiadomości. Wróć do WWW #131. Przywracaj wcześniejsze API i workera wyłącznie po potwierdzeniu wyłączonych wywołań dostawców i zgodności z izolacją nowych danych. Pozostaw tabelę i wpisy w bazie. Nie wykonuj migracji usuwającej dane. Przećwicz pełny rollback przed wydaniem.

## Dowody lokalne

- 905 testów backendu, 7 plików testowych WWW, kompilacja Next.js z webpack. Panel na starej wersji API i pełny wątek sprawdzono w Chromium przy 390 i 1440 px, bez fizycznego iPhone’a.
- Na odrębnej, pustej bazie z adresem 127.0.0.1 i nazwą zaczynającą się od `przemai_p0_e2e_` wykonaj migracje i wygeneruj klienta Prisma. Po kompilacji WWW uruchom `node scripts/testProjectRoomBrowser.js` z Playwright dostępnym w NODE_PATH i opcjonalnie CHROMIUM_EXECUTABLE_PATH. Dane syntetyczne. Próba ponownego importu celowo wywołuje przechwycony konflikt unikalności. Zaliczone przypisanie, ponowienie, cofnięcie, odczyt IMAP z atrapy, akceptacja zadania, historia, przypięcia, linki, odmowa z obcej spółki, cofnięcie uprawnień finansowych i członkostwa.
- Osobne próby webhooków na lokalnym HTTP i PostgreSQL potwierdziły obsługę powtórzeń, cofnięcie i ponowne powiązanie oraz brak wysyłki. Dwie próby 20 równoległych rezerwacji z dwóch klientów dopuściły po dwie przy końcówce limitu dziennego i miesięcznego. Potwierdzono wartości 250 i 200 000 000 mikro-PLN, bez wywołań płatnych.
