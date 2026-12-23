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
