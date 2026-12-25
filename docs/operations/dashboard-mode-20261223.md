# Pulpit uproszczony i pełny — 23.12.2026

Punkt wyjścia: produkcyjny frontend Vercel df04e8d6bdbf11b473b017940807fc135cb82b54 (#135). Backend i worker pozostają bez zmian.

Problem zgłoszony przez właściciela: ekran konta osobistego nie renderował przełącznika trybu pulpitu; był on tylko w firmowej gałęzi HomePage. Na ekranie firmy tryb uproszczony nadal pokazywał pełną nawigację.

Zmiana:
- wspólny przełącznik Uproszczony / Pełny na obu ekranach, z zachowaniem preferencji lokalnej w przeglądarce;
- domyślnie uproszczony; pełny widok osobisty pokazuje wyłącznie odnośniki do dokumentów osobistych i ustawień konta, bez kart spółek;
- firmowy tryb uproszczony: maks. 6 kategorii, z finansami/bankiem tylko dla uprawnionych ról, odnośniki do projektów, czatu i dokumentów z ID wybranej spółki, WhatsApp firmowy podgląd tylko dla właściciela; Telegram prowadzi do istniejącego ekranu parowania konta, nie deklaruje działającego połączenia;
- pozostałe funkcje zachowano w trybie pełnym, bez żadnej zmiany API, danych, sekretów, wysyłek i płatnego AI;
- poprawka zależności Mammoth 1.12.3 przeniesiona z przetestowanego #137 w zakresie identycznego lockfile; nie wdrażamy backendu razem z frontem.

Lokalne testy: 27/27 frontend, Next.js build 31 stron. Przed promocją na domenę wymagane zielone CI, test syntetyczny obu trybów na 390 i 1440 px, brak zapytań firmowych w koncie osobistym po zmianie zakresu i odświeżeniu, ścieżki komunikacji, potwierdzony rollback. Produkcyjny rollback do wcześniej zweryfikowanego dpl_ByHxLXRsAcartDuVpFdmQU4HQCoK (#135); nie usuwać izolacji konta osobistego.

## Weryfikacja poprawki audytu — 25.12.2026

Nowa podatność domutils w łańcuchu mailparser → html-to-text → htmlparser2@10.1.0. Ograniczony override tylko dla htmlparser2@10.1.0 do domutils 4.1.2; lockfile nie zmienia innych niezależnych zależności. Test regresji używa realnego parsera MIME i transportu IMAP stubowanego lokalnie (bez danych lub poświadczeń produkcyjnych). npm audit --audit-level=low: 0 podatności; testy mailowe 45/45, regresja parsera 2/2 na Node 22.24.0 i 24.24.0, wygenerowany klient Prisma bez połączenia z bazą. Pełny zestaw Node 22: 886/886 po dodaniu do izolowanej kopii odczytowej historii Git wymaganej przez test migracji; frontend/API: 36/36. Nadal wymagane zdalne CI, bezpieczny podgląd tej wersji, test obu zakresów użytkownika i rollback; backend/worker produkcyjny nie jest wdrażany tą zmianą.
