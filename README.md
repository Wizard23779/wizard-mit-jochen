# SHADOWTRICK – Das dunkle Stichspiel (PWA)

Eigenständige Web-App außerhalb von Muse, damit Mehrspieler über einen
Einladungslink auf mehreren Handys sauber läuft. Dunkler Stil,
72 Karten, alle Hausregeln (Bannkreis, Umkehr, Farbwechsel, Nebel,
Dieb, +1/−1-Regel, Stirn-Karten in Runde 1).
Spielmodi beim Spiel einrichten: Grunddeck (60 Karten, nur Magier & Gaukler),
Schattenpakt (67, 7 Sonderkarten), Das Große Ritual (72, alle 12) oder
Eigene Mischung der Sonderkarten; Rundenzahl passt sich der Deckgröße an.
Tischansicht wie am echten Kartentisch (oben/rechts/unten/links),
Spielansicht ohne Scrollen.

## Lokal starten

```bash
cd wizard-app
npm install   # nur für den QR-Code (Paket "qrcode"), App läuft auch ohne
npm start     # http://localhost:3000
npm test      # Engine- + HTTP-Tests
```

## Online bringen (kostenlos) – für Dennis in einfachen Worten

Die App braucht einen kleinen Server im Internet, damit alle Handys denselben
Spielstand sehen. Das kostet bei den folgenden Anbietern nichts (Gratis-Stufe),
du brauchst nur ein Konto dort. Jochen legt keine Konten für dich an und gibt
kein Geld aus – den Konto-Schritt machst du selbst, danach kann Jochen helfen.

### Weg 1: Render (empfohlen, `render.yaml` liegt schon bei)
1. Kostenloses Konto auf render.com anlegen (geht mit E-Mail oder GitHub).
2. Den Ordner `wizard-app` in ein GitHub-Repository hochladen
   (kostenloses GitHub-Konto nötig; Jochen kann die Dateien dafür vorbereiten).
3. Bei Render: „New“ → „Blueprint“ → Repository auswählen. Render liest
   `render.yaml` und baut die App automatisch.
4. Nach ein paar Minuten bekommst du eine Adresse wie
   `https://wizard-mit-jochen.onrender.com`. Die öffnest du auf dem Handy,
   deckst einen Tisch und teilst den Einladungslink per WhatsApp/Instagram/
   Mail oder lässt den QR-Code scannen.
5. Auf dem Handy: Browser-Menü → „Zum Startbildschirm hinzufügen“ –
   dann liegt die App mit eigenem Symbol wie eine echte App auf dem Handy.

Hinweis zur Gratis-Stufe: Der Server schläft nach längerer Pause ein, der
erste Aufruf dauert dann ca. 30–60 Sekunden. Danach läuft alles normal.
Spielstände liegen im Arbeitsspeicher: Startet der Server neu, sind laufende
Tische weg (neuen Tisch decken, weiter geht's).

### Weg 2: Railway / Fly.io / Koyeb
- Railway (railway.app): Konto anlegen, „Deploy from GitHub Repo“, Start-Befehl
  ist `npm start`, Port kommt automatisch aus der Umgebung.
- Fly.io (fly.io): braucht die Fly-CLI auf dem Rechner, etwas fummeliger.
- Koyeb (koyeb.com): Gratis-Stufe, Deploy aus GitHub-Repository ähnlich wie Render.

Alle drei brauchen wie Render ein (kostenloses) Konto und am einfachsten ein
GitHub-Repository mit diesem Ordner.

## Was noch fehlt / offene Punkte
- Hosting-Konto (Render o. ä.) + GitHub-Repository – Schritte oben.
- Spielstände (Tische) nur im RAM + Datei-Sicherung: für Spieleabende
  reicht das. Der Ranking-/Fortschritts-Store kann dagegen per
  `DATABASE_URL` Deploy-fest in Neon Postgres liegen (siehe unten).
- Kein Login: Wer den Einladungslink hat, kann Platz nehmen. Link nur an
  Mitspieler schicken.
- Name, Kartenbilder, Texte und Zusatz-Sonderkarten sind eigene
  Schöpfungen für dieses Spiel (siehe Anleitung in der App).

## Fortschritts-Sicherung & spätere Mail-Kopplung

Persönliche Fortschritte (EP/Level, Liga-Punkte, Statistiken, Erfolge,
Profil) hängen an der stabilen Profil-ID im Browser (localStorage,
`wiz-profile-id`) und werden dreifach gesichert:

1. **Server-Datei + Rotation:** Der Server speichert alles in
   `ranking-state.json` und legt beim Speichern rotierende Backups
   (`ranking-state.json.bak1` bis `.bak3`) daneben. Beim Laden gewinnt
   der erste Stand mit Profilen (Hauptdatei → Backups).
2. **Client-Snapshot:** Jede Server-Antwort enthält einen Fortschritts-
   Snapshot (`ranking.js: progressSnapshotOf`). Der Client sichert ihn
   lokal (`localStorage`, `wiz-progress-backup`, ohne Selfie-Bild) und
   überschreibt ihn nie mit einem schlechteren Stand (kein Downgrade).
3. **Wiederherstellung:** Meldet der Server weniger EP als die lokale
   Sicherung (z. B. nach Deploy auf Render Free, wo die Platte flüchtig
   ist), schickt der Client den Snapshot an `POST /api/profile/restore`.
   Der Server führt zusammen (`mergeProgressSnapshot`): je Feld der
   höhere Wert, Erfolge als Union – ein alter Snapshot kann einen
   neueren Serverstand nie zurücksetzen, und doppelt gezählt wird
   nichts (Spiel-IDs der genauen Ansagen wandern mit).

Grenze: Auf einem ganz neuen Gerät ohne lokale Sicherung und ohne
Server-Datei gibt es nichts zum Wiederherstellen – dafür ist die
Mail-Kopplung vorbereitet (und es gibt Stufe 4, die Datenbank):

4. **Externe Datenbank (Neon Postgres, Deploy-fest):** Ist die
   Umgebungsvariable `DATABASE_URL` gesetzt, liegt der komplette
   Ranking-Store (Fortschritt, Profile, Freunde, Einladungen,
   Lobby-Chat, private Nachrichten, Tages-Challenge) als JSON-Dokument
   in Postgres (Tabelle `shadowtrick_store`, siehe `db.js`) und
   überlebt damit Deploys und neue Instanzen. Beim Start legt der
   Server das Schema an, lädt den Stand aus der DB (sie ist dann
   führend) und migriert vorhandene Datei-Daten einmalig, wenn die DB
   noch leer ist. Ohne `DATABASE_URL` läuft alles wie bisher über die
   Datei; ist die DB nicht erreichbar, fällt der Server automatisch
   auf die Datei zurück. Einrichtung: kostenloses Projekt auf
   neon.tech anlegen → dort die Verbindungs-URL kopieren → im
   Render-Dashboard als Umgebungsvariable `DATABASE_URL` eintragen →
   Deploy abwarten, fertig. Die Spieltische selbst bleiben wie bisher
   im RAM/mit Datei-Sicherung (nur der Ranking-Store wandert in die DB).

**Mail-Kopplung (vorbereitet, noch keine Registrierung):** Ein Profil
kann optional eine E-Mail tragen (`email`, `linkedAt` am Profil,
Endpunkt `POST /api/profile/link-email`, Logik `linkEmail` /
`findProfileByEmail` in `ranking.js`). Spätere Registrierung läuft
dann so: Mail im Profil eintragen → bei der Registrierung Mail
verifizieren (Code/Link) → Login findet über die Mail exakt dasselbe
Profil samt Fortschritt wieder. Es wird nichts migriert oder kopiert,
die Profil-ID bleibt der Anker – jetzige Tester verlieren nichts.

## APK-Download im Browser (Wartung)

Im Hauptmenü gibt es im Browser einen festen Eintrag „📱 App herunterladen“,
der direkt auf `/SHADOWTRICK.apk` zeigt – die Datei liegt als
`public/SHADOWTRICK.apk` im Projekt und wird vom Spiel-Server selbst
ausgeliefert. Der Eintrag hängt an keiner PWA-/Installations-Bedingung
(der frühere „App installieren“-Button verschwand u. a. über den
Installiert-Merker `wiz-installed-app` im localStorage und den
Domainwechsel) und wird nur in der APK-Hülle selbst ausgeblendet
(Erkennung über `nativeAppInfo()`: ShadowtrickApp-User-Agent/NativeBridge).

**WICHTIG bei jedem APK-Update:** Sobald eine neue APK gebaut wird, muss
`public/SHADOWTRICK.apk` durch die neue APK ersetzt und die App neu
deployt werden – sonst laden Besucher die alte Version herunter. Der
Service Worker cached die APK bewusst nicht (Bypass in `public/sw.js`).

## Besucher-Statistik (verborgen, nur für Dennis)

Der Server führt ein Besuchs-Protokoll im Ranking-Store (`visits`,
höchstens 200 Einträge): Profil-Besuche entstehen aus dem Presence-
Heartbeat (höchstens ein Eintrag pro Tag und Profil), anonyme
Seitenaufrufe ohne Profil meldet der Client einmal pro Tab-Sitzung an
`POST /api/visit`. Gespeichert werden nur Zeitpunkt, ggf. Spielername
und die per GeoIP aufgelöste Region im Format „Bundesland · Stadt“
(z. B. „Hessen · Kassel“, ohne Stadt nur Bundesland/Land, sonst
„unbekannt“) – **nie die rohe IP**.

Anzeige über die nicht verlinkte Seite `/besucher.html?key=…`. Der
Schlüssel wird gegen die Umgebungsvariable **`STATS_KEY`** geprüft;
ist sie auf dem Render-Service nicht gesetzt, bleibt die Seite immer
gesperrt (403). Zum Aktivieren `STATS_KEY` in den Render-Einstellungen
des Services als Environment Variable setzen (beliebiger geheimer
Wert) und danach die Seite mit `?key=<derselbe Wert>` aufrufen.

## Spiel-Statistik (verborgen, nur für Dennis)

Für die Tester-Auswertung im Chat erfasst der Server zusätzlich
umfassende Statistiken im Ranking-Store – **keine Anzeige im Spiel**:

- **Sitzungen** (`statsSessions`, höchstens 500): aus dem Presence-
  Heartbeat abgeleitet – Spielername/Profil-ID oder Gast, Quelle
  (App-Hülle per `ShadowtrickApp`-User-Agent oder Browser), grobe
  Geräteklasse (Handy/Desktop), Region wie beim Besuchs-Protokoll,
  Start + letztes Lebenszeichen (neue Sitzung nach >30 Min. Pause)
  sowie Zähler für Verbindungsbalken und „Wiederverbinden“-Klicks
  (Client meldet sie an `POST /api/conn-event`). Dazu eine
  **Ereignisliste je Sitzung** (Trichter/Funnel, höchstens 40):
  Der Client meldet Schlüssel-Schritte an `POST /api/event` –
  Spiel geöffnet, Profil erstellt, Lobby erstellt/beigetreten,
  Spiel gestartet/beendet, Tages-Challenge gestartet, Tutorial
  gestartet/beendet, Regeln geöffnet, Rangliste angesehen
  (unbekannte Arten lehnt der Server ab, Doppel-Meldungen in
  kurzer Folge zählen einmal).
- **Partien** (`statsGames`, höchstens 500): je Tisch genau ein
  Eintrag – Dauer, Paket, Ansage-Modus, Twists (Einfarben-Fluch,
  Großmagier, Turnier …), Spielerzahl, echte Spieler, Bot-Stärke,
  Tages-Challenge (inkl. Variante), KI-Bewohner beteiligt
  (Gastgeber/Beitritt), Ergebnis **beendet** oder **abgebrochen**
  (mit Grund und gespielten von geplanten Runden) und Revanche-
  Vermerke (Partie ist Revanche / auf die Partie folgte eine).
  Dazu **Einzel-Stände je echtem Spieler**: Punkte und Platzierung
  (beim Abbruch der Stand in dem Moment), EP (nur bei regulärem
  Ende), Ansage-Trefferquote in % und der kumulative
  **Punkteverlauf pro Runde**; beim Abbruch außerdem, wer zuerst
  und zuletzt ging und in welcher Runde/Phase der letzte Mensch
  ging, sowie Punkte-Spannweite und Sieg-Vorsprung der Partie.
- **Tages-Zähler** (`statsDays`, bis 120 Tage) bleiben länger als
  die Roh-Listen erhalten – inklusive Funnel-Zählern je Tag und
  abgeschlossener Tages-Challenges. Simulierte KI-Partien
  untereinander und Dev-/Tutorial-Spiele werden nicht gezählt
  (Tutorial nur als Funnel-Ereignis). **Keine rohen IPs.**

Abruf als JSON über `GET /api/stats?key=…` (gleicher `STATS_KEY`-
Schutz wie die Besucher-Seite, ohne Schlüssel immer 403): fertige
Aggregate (Spiele/Sitzungen pro Tag, Ø-Dauern, Abbruch- und
Revanche-Quote, beliebteste Pakete/Modi/Stärken, App- vs.
Browser- und Gast- vs. Profil-Anteil, Wiederkehrer inkl.
Mehrtages-Anteil, Verbindungsprobleme, Ø Punkte-Spannweite/
Sieg-Vorsprung, Ø Ansage-Trefferquote, Spiele pro Sitzung und der
**Funnel**: Umwandlungsraten Besucher → Profil → Spielstart →
Spielende, Ø Zeit bis zum ersten Spielstart, Tages-Challenge
Start- vs. Abschluss-Quote und Tutorial-Abschlussquote – je Tag
und gesamt), die Tages-Zähler und die letzten Roh-Einträge.

## Entwickler-Test-Werkzeug (Dev-Tool)

Reines Prüf-Werkzeug, **kein Teil des Spiels**: Die Seite
`public/dev-test.html` ist nur über die direkte Adresse
`/dev-test.html` erreichbar und wird in der normalen App nirgendwo
verlinkt oder erwähnt. Damit lässt sich jede Karte gezielt prüfen:
Alle 14 Sonderkarten plus Magier/Gaukler sind wählbar, ein Testspiel
(`POST /api/dev/start`, Kartenliste `GET /api/dev/cards`) teilt über
die echte Engine gesteuert aus – die gewählte Karte landet sicher auf
der Hand von Sitz 0, der Trumpf kann vorgegeben werden (Farbe, keiner
oder Zufall), gespielt wird gegen einfache Bots. Dev-Tische tragen
`t.dev`: Sie werden **nie gewertet** (keine Rangliste/Liga/EP/
Erfolge), tauchen in keiner Lobby-/Online-Liste auf, werden nicht in
die Tisch-Sicherung geschrieben und laufen ohne die Lese-Pausen des
echten Spiels. Nach jeder Testrunde lässt sich direkt die nächste
Karte starten.

## Technik
- `engine.js` – komplette Spiel-Logik (Regeln, Bots), ohne Abhängigkeiten.
- `server.js` – Node-Server fast nur mit Standardbibliothek (+ optional
  `qrcode` für QR-Codes). Mehrere Tische gleichzeitig, Tisch-ID im Link
  (`?t=…`), Platz-Token im Browser (localStorage) für Wiedereinstieg,
  Polling alle 0,9 s, Bots im ruhigen 2,6-s-Takt auf dem Server.
- `db.js` – optionale Neon-Postgres-Anbindung für den Ranking-Store
  (nur mit `DATABASE_URL` aktiv, Treiber `@neondatabase/serverless`).
- `public/` – Frontend (Vanilla JS), PWA-Manifest + Service Worker,
  Kartenbilder als WebP (512 px, zusammen ca. 2 MB).
- Hände anderer Spieler werden nie an fremde Geräte geschickt
  (Ausnahme: Stirn-Karten in Runde 1, wie am echten Tisch).
