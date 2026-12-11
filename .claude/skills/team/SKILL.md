---
name: team
description: Verteilt einen Auftrag an das Astilla-Team (Architekt, Designer, Entwickler, Prüfer) je nach Schwierigkeit. Aufruf mit /team <Auftrag>, Status mit /team status.
---

# Team-Auftrag

Auftrag: $ARGUMENTS

## Ablauf

1. **Einschätzen**, wie schwer der Auftrag ist:
   - einfach (Text ändern, Status prüfen, suchen) → nur `pruefer` oder direkt selbst erledigen
   - normal (eine Funktion, ein Bug) → `entwickler`, danach `pruefer`
   - Gestaltung (Layout, Navigation, Farben) → `designer`, danach `pruefer`
   - groß (Umbau, Architektur, Server) → erst `architekt` (Plan), dann `designer`/`entwickler`, dann `pruefer`
2. **Unabhängige Teile parallel** starten (mehrere Agenten in einer Nachricht).
3. Jedem Agenten einen vollständigen Auftrag geben: Ziel, Dateien, was schon feststeht.
4. Bei großen Aufträgen nach dem Plan des Architekten **beim Nutzer nachfragen**, bevor gebaut wird.
5. Am Ende kurz auf Deutsch berichten: was erledigt ist, was getestet ist, was offen ist.

Bei `/team status`: Liste laufende und fertige Agenten dieser Sitzung mit einem Satz zum Stand.

Pull Requests nur nach ausdrücklichem Ja des Nutzers anlegen oder mergen.
