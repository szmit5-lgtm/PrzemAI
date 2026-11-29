# WhatsApp Agent — półautomatyczny tryb PrzemAI

Status: zatwierdzona specyfikacja produktu (2026-11-11), **nie oznacza aktywnej integracji ani wdrożenia**.

## Cel
Obsługa uprawnionych konwersacji WhatsApp indywidualnych z zachowaniem obecnego numeru, historii i grup użytkownika, o ile zgodność z oficjalnymi zasadami WhatsApp Business Platform i kwalifikacja do Coexistence pozwalają na takie działanie. Nie migrować ani nie usuwać prywatnego konta bez osobnego, wyraźnego zatwierdzenia użytkownika. Istniejące grupy i prywatna historia nie są automatycznie dostępne przez API. Eksporty historii importować wyłącznie na polecenie użytkownika.

## Tryb domyślny: SEMI_AUTOMATIC
1. Agent może samodzielnie prowadzić rutynową, zatwierdzoną konwersację: pytać o ofertę, status, dokumenty i terminy, prosić o doprecyzowanie, wysyłać uprzejme przypomnienia oraz negocjować niewiążąco w ustalonych granicach.
2. Agent NIE może bez wyraźnej, jednorazowej akceptacji właściciela: zaakceptować ostatecznej ceny, udzielić rabatu, złożyć zamówienia, zawrzeć lub zmienić umowy, przyjąć zobowiązania finansowego, uzgodnić wiążącego terminu zapłaty, obiecać płatności, udostępnić poufnych dokumentów ani rozszerzać dostępu do danych.
3. W odpowiednim momencie agent jasno ujawnia, że działa jako asystent AI reprezentujący użytkownika; nie podszywa się pod człowieka.
4. Gdy stawka, kontekst lub intencja są niejasne, agent przechodzi do stanu NEEDS_APPROVAL lub HUMAN_HANDOFF; nie zgaduje.
5. Właściciel ma dostęp do pauzy globalnej i per konwersacja; ręczna odpowiedź właściciela przejmuje sterowanie, aby uniknąć wyścigu i podwójnych odpowiedzi.

## Zgody i ograniczenia komunikacji
- Wysyłka tylko do kontaktów z odpowiednią podstawą i zgodą na komunikację, zgodnie z obowiązującymi zasadami WhatsApp.
- Kontrolować 24-godzinne okno obsługi; poza nim używać wyłącznie dopuszczonych szablonów, jeżeli wymagane.
- Limity częstotliwości, deduplikacja, brak spamowania i respektowanie rezygnacji z kontaktu.
- Funkcje zależne od konkretnej integracji Meta/BSP muszą być zweryfikowane przed włączeniem.
- Nie wykorzystywać nieoficjalnej automatyzacji WhatsApp Web i nie przechowywać haseł, kodów SMS ani tokenów w kodzie.

## Zdarzenia, dane i uprawnienia
- Rejestrować inbound/outbound, czas, źródło, firmę, projekt, identyfikator konwersacji, wersję reguł i autora działania.
- Stany wiadomości: RECEIVED, DRAFTED, APPROVAL_REQUIRED, APPROVED, SENT, FAILED, HANDED_OFF.
- Akceptacja podpisana przez właściciela: identyfikator operatora, czas, treść dokładnie zatwierdzona, zakres i jednorazowość; zmiana treści unieważnia akceptację.
- Kontekst finansowy i prawny oznaczać jako wymagający zatwierdzenia niezależnie od pewności modelu.
- Minimalizacja danych, szyfrowanie w tranzycie i spoczynku, retencja, usuwanie, RBAC, separacja danych spółek.
- Bez publikacji treści konwersacji do logów i telemetryki; sekrety tylko w bezpiecznych zmiennych środowiskowych.
- Webhook: weryfikacja podpisu, idempotencja, odporność na ponowienie, kolejka i limit błędów.
- Raport: sprawy wymagające decyzji, terminy i brak odpowiedzi, z linkiem do rozmowy i pochodzeniem ustaleń.

## Wdrożenie etapowe
1. Backup i weryfikacja historii na iPhone; nie usuwać konta.
2. Weryfikacja możliwości przejścia do WhatsApp Business App na dotychczasowym numerze, a następnie kwalifikacji Coexistence u oficjalnego dostawcy. Nie zakładać automatycznej kwalifikacji.
3. Import wybranych eksportów czatów/grup i wydobywanie zadań (bez bieżącej synchronizacji prywatnych grup).
4. Oficjalne połączenie API/webhook dla obsługiwanych rozmów indywidualnych.
5. Najpierw dry-run, potem test z kontrolowanym kontaktem, dopiero potem ograniczone uruchomienie SEMI_AUTOMATIC.
6. Domyślne uprawnienie nowego kontaktu: tylko szkic / wymagana akceptacja. Samodzielna wysyłka wymaga jawnego dopuszczenia konwersacji lub reguły.

## Kryteria akceptacji
- Żadna wiadomość wymagająca akceptacji nie wychodzi bez zatwierdzenia dokładnej treści.
- Każda wiadomość wychodząca posiada ślad audytowy i regułę zezwalającą na wysyłkę.
- Pauza zatrzymuje wysyłanie; awaria webhooku nie powoduje dubli.
- Nie ma deklaracji obsługi grup w czasie rzeczywistym ani dostępu do prywatnej historii, którego API nie zapewnia.
- Brak aktywacji produkcyjnej przed testami i zgodą właściciela.


## Powiązanie konta i czat

1. Użytkownik z aktywnym członkostwem w skonfigurowanej spółce pobiera jednorazowy kod z `POST /api/whatsapp/organizations/{organizationId}/link-code` z JWT.
2. Wysyła zwrócony tekst z własnego konta WhatsApp. Podpisany webhook wiąże nadawcę z użytkownikiem w tej spółce i dla skonfigurowanego numeru. Kod wygasa po 10 minutach, a jego treść nie trafia do skrzynki.
3. Kolejne zwykłe wiadomości trafiają do skrzynki. `POST /api/whatsapp/organizations/{organizationId}/draft-preview` z `contactWaId` przygotowuje szkic dla najnowszej wiadomości tekstowej za pomocą wspólnego czatu PrzemAI. Szkic jest dostępny dla powiązanego użytkownika z aktywnym członkostwem, wymaga zatwierdzenia i nie jest wysyłany przez to API.

WhatsApp i Telegram utrzymują osobne trwałe rozmowy dla każdego konta i zakresu. W zakresie spółki General Agent stosuje dotychczasowe uprawnienia do źródeł. Zwykła rozmowa w tym zakresie korzysta z wcześniejszych tur tej rozmowy, bez dostępu do prywatnej pamięci lub historii użytkownika.

### Kontynuacja wątku WWW

Po powiązaniu konta Telegram użyj `/watek <ID rozmowy WWW> <wiadomość>` w wybranym zakresie. W WhatsApp podaj ten sam `conversationId` wraz z `contactWaId` w żądaniu przygotowania szkicu. Wątek musi należeć do powiązanego użytkownika, być aktywny i zawierać wyłącznie wiadomości użytkownika z tego samego zakresu. W przeciwnym razie szkic lub odpowiedź nie powstanie. Zwykłe wiadomości bez wyboru wątku nadal trafiają do historii odpowiedniego kanału. Istniejące rozmowy i szkice nie są przenoszone.

## Weryfikacja wdrożenia na Railway

W autoryzowanej powłoce działającej usługi API uruchom `node scripts/checkWhatsAppProduction.js` z jej istniejącym połączeniem PostgreSQL. Skrypt sprawdza schemat i aktywne powiązanie z Dekonicą w transakcji tylko do odczytu. `EXPECTED_WHATSAPP_PHONE_NUMBER_ID` można przekazać wyłącznie jako wartość wejściową procesu, aby porównać bieżące ID z „Phone number ID” w panelu Meta. Skrypt nie wypisuje identyfikatorów konfiguracji ani sekretów.

Po potwierdzeniu właściwego SHA odczytaj status HTTP podpisanej dostawy w Railway. W logach API `WEBHOOK_ACCEPTED` pokazuje liczbę zaakceptowanych i nowych rekordów. Opcjonalne `WHATSAPP_RECEIPT_ID` pozwala skryptowi potwierdzić zapis konkretnej wiadomości bez wypisywania jej treści, nadawcy lub ID. Użyj istniejącego ponowienia Meta lub ręcznej wiadomości operatora po jego zgodzie. Odbiór nie wywołuje modelu ani Graph API. Szkic powstaje na żądanie uprawnionego użytkownika pod istniejącym limitem budżetu.

### Szkic, zatwierdzenie i status

- `draft-preview` zwraca `sourceMessageId` i `draftDigest`. W trybie ręcznym operator używa `POST /api/whatsapp/organizations/{organizationId}/approve-send` z tym identyfikatorem, skrótem treści jako `digest` i `approve: true`. Żądanie wymaga ważnego JWT i aktualnego powiązania z odbiorcą. Wysyłka działa wyłącznie w 24-godzinnym oknie kontaktu, przy włączonym `WHATSAPP_OUTBOUND_ENABLED` i dostępnym `WHATSAPP_ACCESS_TOKEN`. Zobowiązania i treści uznane przez politykę za wrażliwe pozostają w szkicu.
- HTTP 202 potwierdza przyjęcie przez Meta. `deliveryStatus` w podglądzie odzwierciedla podpisane statusy dostarczenia. Jedna wiadomość źródłowa może mieć tylko jedną próbę wysyłki. Niepewny wynik wymaga weryfikacji, bez automatycznego ponowienia.
- Telegram oraz WhatsApp używają wspólnego ekstraktora PDF, DOCX, XLSX, JPG i PNG z limitem 4 MB. OCR działa lokalnie i wymaga Tesseract, a OCR skanów PDF wymaga też `pdftoppm`. Głos wymaga FFmpeg, jest ograniczony do 2 MB i normalizowany do najwyżej 60 sekund. Transkrypcja korzysta ze wspólnego dziennego i miesięcznego budżetu OpenAI. Przed wywołaniem wymaga ważnej, zatwierdzonej wyceny dla `gpt-4o-mini-transcribe` w `OPENAI_AUDIO_PRICE_BOUND_JSON` z polami `validUntil` i `maxMicroPlnPer60Seconds`. Brak wyceny lub salda blokuje wywołanie.
- Przy włączonej pamięci polecenie „Zapamiętaj, że…” zapisuje fakt w pamięci osobistej albo w wybranym wątku spółki. Pamięć firmowa podlega uprawnieniom do wątku i pozostaje poza pamięcią osobistą. Wnioski specjalistów nadal podlegają uprawnieniom do ich źródeł.

Wesprzyj wysyłkę na odizolowanym E2E, podstawiając mock Graph API. Wdrożenie i włączenie produkcyjnej wysyłki to oddzielne czynności.
