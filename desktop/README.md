# PrzemAI Desktop — prototyp Windows

Dymek pozostaje na wierzchu, a panel otwiera się przy prawej krawędzi. Skrót to Ctrl+Shift+Spacja. Zamknięcie i minimalizacja chowają panel do zasobnika. W menu zasobnika jest polecenie zakończenia aplikacji.

Aplikacja korzysta z istniejącego HTTPS API `api.przemai.pl`. Użytkownik loguje się na to samo konto i widzi zapisane rozmowy WWW, w tym wiadomości jawnie dołączone przez Telegram i WhatsApp. Token pozostaje w pamięci procesu aplikacji i wygasa zgodnie z polityką API. Aplikacja nie odczytuje ciasteczek z przeglądarki i wymaga osobnego logowania.

Windows lokalnie wymaga Node.js, Rust MSVC, Visual Studio Build Tools i WebView2. W katalogu `desktop` uruchom `node --test tests/*.test.mjs`, potem `cargo test --manifest-path src-tauri/Cargo.toml` i `npx --yes @tauri-apps/cli@2.8.4 build --bundles nsis`. Instalator trafia do `src-tauri/target/release/bundle/nsis`. CI buduje niepodpisany artefakt do testów wewnętrznych bez łączenia z produkcją. Runtime UI i instalację sprawdza się osobno na Windowsie.
