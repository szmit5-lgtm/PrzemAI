"use strict";

const failures = new Map([
  ["AI_ADMIN_DISABLED", [503, "Czat jest wyłączony"]],
  ["AI_DAILY_REQUEST_LIMIT", [429, "Dzienny limit żądań AI został wyczerpany. Spróbuj jutro."]],
  ["AI_MONTHLY_BUDGET_LIMIT", [429, "Miesięczny budżet AI został wyczerpany."]],
  ["AI_PRICE_UNAVAILABLE", [503, "Brak aktualnej wyceny modelu AI. Skontaktuj się z administratorem."]],
  ["AI_BUDGET_CONFIGURATION", [503, "Konfiguracja limitów AI wymaga sprawdzenia przez administratora."]],
  ["AI_CREDENTIAL_MISSING", [503, "Usługa AI wymaga konfiguracji przez administratora."]],
  ["AI_UNMETERED_REQUEST", [422, "Tego żądania AI nie można bezpiecznie wycenić. Skróć wiadomość lub wybierz obsługiwany model."]],
  ["AI_PROVIDER_AUTH", [503, "Dostęp do dostawcy AI wymaga sprawdzenia przez administratora."]],
  ["AI_PROVIDER_QUOTA", [503, "Limit u dostawcy AI został osiągnięty. Skontaktuj się z administratorem."]],
  ["AI_PROVIDER_UNAVAILABLE", [503, "Dostawca AI jest chwilowo niedostępny. Spróbuj ponownie później."]],
  ["CHAT_DATABASE_UNAVAILABLE", [503, "Baza rozmów jest chwilowo niedostępna. Spróbuj ponownie później."]],
  ["CHAT_DATABASE_SCHEMA", [503, "Baza rozmów wymaga sprawdzenia przez administratora."]]
]);

function describeFailure(error) {
  let code;
  for (let entry = error, depth = 0; entry && depth < 5; entry = entry.cause, depth++) {
    if (failures.has(entry.code)) { code = entry.code; break; }
    if (["P2021", "P2022"].includes(entry.code)) { code = "CHAT_DATABASE_SCHEMA"; break; }
    if (["P1001", "P1002", "P1008", "P1017", "P2024", "P2028"].includes(entry.code)) {
      code = "CHAT_DATABASE_UNAVAILABLE";
      break;
    }
  }
  if (!code && ["insufficient_quota", "billing_hard_limit_reached"].includes(error?.code))
    code = "AI_PROVIDER_QUOTA";
  if (!code && [401, 403].includes(error?.status) && Number.isInteger(error?.status) &&
      /^(?:Authentication|PermissionDenied)Error$/.test(error?.constructor?.name || ""))
    code = "AI_PROVIDER_AUTH";
  if (!code && (/^(?:APIConnection|APIConnectionTimeout|RateLimit|InternalServer)Error$/.test(error?.constructor?.name || "")))
    code = "AI_PROVIDER_UNAVAILABLE";
  if (!code) return null;
  const [status, message] = failures.get(code);
  return { code, status, message };
}

module.exports = { describeFailure };
