# Astilla

PWA zum Erfassen von ETF-Käufen (SPYI.DE) mit Kursverlauf. Alles liegt in `index.html` (Vanilla-JS, kein Build).

- Daten der Nutzer: localStorage-Key `astilla.v1` (Objekt `S` mit `settings`, `cache`, `log`).
- Kurse: `.github/workflows/quotes.yml` startet `scripts/fetch-quotes.mjs` und schreibt `quotes.json`. Quellen: Yahoo (von GitHub oft gesperrt), Alpha Vantage (Verlauf, 1 Tag verzögert), justETF (aktueller Kurs).
- Die App lädt nur `quotes.json` aus dem Repo; der Knopf (Einstellungen → Kurse) „Abruf auf GitHub anstoßen“ startet den Workflow mit einem Token, das nur auf dem Gerät bleibt.

## Team

Agenten liegen in `.claude/agents/`, Aufruf über `/team <Auftrag>`:

| Agent | Modell | Wofür |
|---|---|---|
| `architekt` | opus | Analyse, Umbau-Pläne, Server-Fragen (ändert nichts) |
| `designer` | sonnet | Layout, Navigation, Farben, Screenshots |
| `entwickler` | sonnet | Funktionen bauen, Code aufräumen, Bugs |
| `pruefer` | haiku | Tests, Suchen, Status prüfen (ändert nichts) |

## Regeln

- Oberfläche auf Deutsch, kurz.
- Testen: `python3 -m http.server 8765` im Repo, dann Playwright (`require('playwright')`, `chromium.launch()`), Viewport 390×844, localStorage mit Beispieldaten füllen.
- Keine Geheimnisse in Commits oder Sicherungen.
- Commits, die Workflow-Dateien auf einem Arbeitszweig ändern, mit `[skip ci]` versehen.
