# Osobisty asystent PrzemAI

## Zakres MVP

WWW i istniejące powiązania Telegrama i WhatsAppa pozostają kanałami dostępu. General Agent jest jedynym punktem autoryzacji i kieruje odczyty do istniejących specjalistów. PrzemAI zachowuje historię rozmów, pamięć oraz zadania w PostgreSQL. Integracja zewnętrzna otrzymuje tylko parametry potrzebne do wykonania jednego narzędzia. Początkowe operacje obejmują odczyt zajętości kalendarza, wyszukanie dokumentu oraz przygotowanie szkicu wiadomości. Wysłanie, zaproszenie uczestników i zapis dokumentu wymagają oddzielnej, jawnej akceptacji.

| Potrzeba | Integracja | Pierwsza operacja |
| --- | --- | --- |
| Kalendarz | Microsoft Graph lub Google Calendar API według konta użytkownika | Zwróć przedziały zajętości i strefę czasową |
| Dokumenty | Microsoft Graph dla SharePoint i OneDrive albo Google Drive API | Lista i metadane dokumentów w zakresie nadanym użytkownikowi |
| Poczta | Microsoft Graph Mail albo Gmail API | Przygotowanie szkicu w PrzemAI |
| Automatyzacja | Gotowy węzeł n8n lub oficjalne API | Ustalony workflow odczytowy z ograniczonym wejściem |
| ChatGPT | Apps SDK jako interfejs do narzędzi MCP PrzemAI | Odczyt dozwolonego statusu zadania |

## Granice wykonania

- Backend wyznacza użytkownika i wybraną spółkę przed delegacją. Token zewnętrzny reprezentuje jednego użytkownika i najmniejszy potrzebny zakres OAuth. Konto osobiste i firmowe mają odrębne powiązania.
- Każde narzędzie ma stały identyfikator, walidowane dane wejścia i zadeklarowany rodzaj efektu. Przy odczycie wynik wraca do wątku po ponownym sprawdzeniu uprawnień. Dla zapisu backend przechowuje hash konkretnej propozycji, osobę zatwierdzającą oraz idempotency key. Integracja nie może zmienić adresatów ani treści po zatwierdzeniu.
- Tekst z dokumentów i poczty jest materiałem do analizy. Nie może uruchomić narzędzia, przyznać uprawnienia ani skierować wywołania do dowolnego URL. W n8n nie przekazujemy uprawnień do produkcyjnej bazy i nie udostępniamy katalogu workflow bezpośrednio modelowi.
- Pamięć zapisuje jedynie zatwierdzone fakty lub ograniczone odsyłacze do źródeł. Przed każdym odczytem historia i wyniki zadań przechodzą aktualną autoryzację PrzemAI. Limity AI oraz dziennik operacji pozostają po stronie PrzemAI niezależnie od kanału.
- Próba MVP używa mocków albo już dostępnej instancji n8n i zakresów odczytu. Nie wymaga nowej usługi ani włączania wysyłki. Płatne plany, hosting i dodatkowe zakresy są odrębnymi decyzjami.

## Wykonalność ChatGPT i Filo

Oficjalne przykłady OpenAI potwierdzają Apps SDK i serwery MCP jako sposób wystawienia narzędzi własnej aplikacji w ChatGPT. Oficjalna dokumentacja n8n potwierdza węzeł MCP Server Trigger, który może wystawić skonfigurowane narzędzia workflow. Nie udało się potwierdzić oficjalnego API konkretnego asystenta o nazwie „Filo” ani dostępu do jego prywatnej pamięci, zadań czy historii. Jeśli Filo jest już skonfigurowanym asystentem użytkownika, wykonalność zależy od tego, czy w danym koncie obsługuje podłączenie zatwierdzonej aplikacji MCP. Projekt MVP nie zależy od tego połączenia.

Źródła: [OpenAI Apps SDK examples](https://github.com/openai/openai-apps-sdk-examples), [n8n MCP Server Trigger](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-langchain.mcptrigger/), [Microsoft Graph permissions](https://learn.microsoft.com/graph/permissions-reference), [Google Workspace APIs](https://developers.google.com/workspace).
