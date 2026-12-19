# General Agent P1

### Pilotaż Dekoniki, 19 grudnia 2026 UTC

Pilot korzysta z mechanizmu rezerwacji z PR #118 (`58be5df`) i danych syntetycznych z PR #128 (`b8b7901`). Aktualny pułap próbny wynosi 200 zł brutto miesięcznie i 250 wywołań dziennie UTC łącznie dla API i workera. Rezerwacja tekstu i dźwięku korzysta z tych samych dwóch liczników PostgreSQL w jednej transakcji. Limit zerowy zwraca `AI_ADMIN_DISABLED` z komunikatem „Czat jest wyłączony”.

W tej wersji aplikacja blokuje zewnętrzne żądania do OpenAI także z poprawnym kluczem i wyceną. Testy SDK używają lokalnej atrapy na `127.0.0.1` i klucza syntetycznego. Symulator rozmowy inwestycji działa bez SDK. W lokalnym zestawie 46 testów sprawdzono m.in. oba limity, odmowę wysyłki, odpowiedź WWW, transkrypcję i obsługę błędów w Telegramie.

Na osobnym PostgreSQL z migracjami budżetu dwa klienty Prisma równocześnie rezerwowały tekst i dźwięk. Dla każdego z limitów zostawiono miejsce na dwa żądania. W obu próbach przeszły 2 z 20 rezerwacji. Liczniki UTC osiągnęły odpowiednio 250 i 200 000 000 mikro-PLN. Odrzucenie miesięcznej rezerwacji wycofało także dzienną.

Przed odrębnym wydaniem z płatnym dostawcą potwierdź wyłączny klucz i projekt, bieżące stawki brutto z podatkiem i kursem, wspólną bazę oraz działające wycofanie wersji. Uruchom odczytowy `node scripts/check-ai-release-budget.js --production <SHA>` w API i workerze, a oba raporty porównaj przez `--compare api.json worker.json`. Kontrola konfiguracji wymaga 250 i 200. Wynik lokalny nie potwierdza ustawień produkcji. Przy powrocie do wcześniejszej wersji utrzymaj oba limity na zerze przed udostępnieniem ruchu.

### Funkcje agenta

- Czat automatycznie wybiera dostępnych specjalistów od finansów, dokumentów i inwestycji. „Przygotuj raport sytuacji spółki” zleca wszystkie dostępne analizy, a „Przygotuj raport z wyników” pobiera raport z ostatniego planu bez dodatkowego wywołania modelu. Specjaliści najpierw używają dostępnych faktur KSeF, wyciągów, dokumentów i przypisanych inwestycji. Braki opisują bez prośby o ponowne przesłanie plików. Ogólne pytania korzystają z kontekstu rozmowy. Kontekst firmowy jest ograniczony do wybranej spółki, a pamięć długoterminowa działa w zakresie osobistym według ustawień użytkownika. Polecenie „Zapamiętaj, że…” zapisuje bezpośrednio w pamięci osobistej bez wywoływania AI. Powtórzenie tej samej informacji nie tworzy duplikatu.
- WWW odświeża stany planu po zwróceniu zlecenia. Polecenie „Status” pozwala wznowić oczekujące zlecenia po restarcie. Limity P0, dzienny limit żądań i miesięczny budżet PLN OpenAI obowiązują także podczas pracy w tle.
- Do czatu można załączyć PDF, DOCX, XLSX, PNG lub JPEG do 4 MB. Arkusz jest odczytywany z pierwszej karty, a skan z pierwszych dwóch stron PDF. OCR wymaga lokalnych programów Tesseract i Poppler dla skanów PDF. Domyślny język OCR to angielski, a polski pakiet można wybrać przez `PRZEMAI_OCR_LANGUAGE=pol`. Załącznik udostępnia modelowi zredagowany wyciąg tekstowy, a oryginalny plik nie jest przechowywany.
- Tym samym, powiązanym kontem Telegram wybierz zakres `/spolka`, a następnie wpisz `/watek <ID rozmowy WWW> <wiadomość>`. WWW pokazuje komendę w nagłówku rozmowy. Powiązane konto Telegram przyjmuje też krótkie wiadomości OGG, korzystając z tej samej usługi transkrypcji co WWW.
- Ukończoną odpowiedź można pobrać jako dokument Markdown. Przycisk wysyłki prywatnego raportu na własny Telegram wymaga osobnego potwierdzenia ważnego pięć minut. Zgoda obejmuje konkretną wersję raportu i jest zużywana przed wysyłką. Raporty spółek można pobrać po weryfikacji dostępu. Automatyczna wysyłka do osób trzecich i operacje finansowe nie są dostępne.

### Kontynuacje i odświeżanie

Instrukcja poprzedniego zlecenia może zawierać treść załącznika. Kontynuacja odczytuje ją tylko razem z dostępnym wynikiem z autoryzowanymi źródłami. Przy utracie dostępu do poprzedniego źródła nowe zlecenie korzysta z aktualnie dozwolonych danych. Dotyczy to wspólnej ścieżki WWW, Telegrama i przygotowania szkicu WhatsApp. WWW odświeża oczekujący plan pojedynczym zapytaniem naraz oraz odrzuca spóźnioną odpowiedź po przejściu do innej rozmowy.

### Weryfikacja chmurowa 2026-12-16

Punktem odniesienia był PR #118, SHA `2df75de5d65408dfe2ee32bbc1eeb8c922b99048`. [GitHub Actions](https://github.com/szmit5-lgtm/PrzemAI/actions/runs/49747740615) potwierdził testy backendu dla tego SHA. Poniższe wyniki lokalne obejmują również poprawkę limitu w teście wydania i test starszych raportów.

Na izolowanym PostgreSQL 17 sprawdzono 23 migracje z sumami SHA-256. Prisma 6.19.3 używała klienta JavaScript, adaptera PostgreSQL i silnika migracji WebAssembly. Natywne silniki zwracały HTTP 403 dla pobrań z binaries.prisma.sh. Testy korzystały z lokalnych atrap OpenAI. Przeszły 884 testy backendu, 13 frontendu i build Next.js.

Testy General Agent w Chromium potwierdziły izolację dwóch spółek, deduplikację pamięci, odzyskanie planu po restarcie i cofanie uprawnień. Raport inwestycyjny bez listy źródeł pozostaje ukryty. Starszy raport finansowy wymaga dostępu zarówno do faktur, jak i banku.

W teście wydania użyto limitu 250 żądań dziennie. Przy budżecie na dwie odpowiedzi z dziesięciu równoczesnych żądań tylko dwa dotarły do atrapy. Odrzucone rezerwacje nie zwiększyły dziennego licznika. Wyniki dotyczą bazy testowej. Stan wdrożenia i wspólnego budżetu na produkcji pozostaje niezweryfikowany.
