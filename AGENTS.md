# Zasady ciągłości pracy w PrzemAI

- Przed rozpoczęciem przeczytaj dokumentację danego obszaru, ostatnie decyzje właściciela i stan wdrożenia. Dla P1 zacznij od [procedury wydania](docs/operations/railway-p1-candidate.md) oraz [stanu wdrożenia](docs/operations/p1-release-status.md).
- Wznów pracę od ostatniego potwierdzonego etapu. Powtórz zakończoną czynność tylko z uzasadnieniem, np. po zmianie SHA, konfiguracji lub ważności dowodu.
- Wykonuj samodzielnie dostępne czynności. Sprawdź dostępne źródła w GitHub, Railway, Vercel i Linear przed angażowaniem właściciela. Przekazuj pracę innemu agentowi tylko wtedy, gdy jest to potrzebne.
- Przed zmianą infrastruktury sprawdź bieżącą konfigurację i wcześniejsze ustalenia. Stosuj istniejące bramki bezpieczeństwa i zatwierdzenia operatorskie.
- Po istotnej zmianie kodu, konfiguracji, migracji lub wdrożenia uaktualnij właściwy dokument. Zapisz SHA, dowody i datę weryfikacji. Oznacz, co potwierdzono technicznie, co zgłosił właściciel, a co wymaga sprawdzenia.
- Zapisuj rzeczywiste blokady wraz z konkretną czynnością potrzebną do ich usunięcia. Sekrety, tokeny i hasła przechowuj wyłącznie w zatwierdzonym magazynie poświadczeń.
- Priorytetem jest działająca produkcja. Kontynuuj bezpieczne prace niezależne od aktualnej blokady.
