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
- Spielstände nur im RAM (keine Datenbank): für Spieleabende reicht das,
  nach Server-Neustart sind Tische weg.
- Kein Login: Wer den Einladungslink hat, kann Platz nehmen. Link nur an
  Mitspieler schicken.
- Name, Kartenbilder, Texte und Zusatz-Sonderkarten sind eigene
  Schöpfungen für dieses Spiel (siehe Anleitung in der App).

## Technik
- `engine.js` – komplette Spiel-Logik (Regeln, Bots), ohne Abhängigkeiten.
- `server.js` – Node-Server nur mit Standardbibliothek (+ optional `qrcode`
  für QR-Codes). Mehrere Tische gleichzeitig, Tisch-ID im Link (`?t=…`),
  Platz-Token im Browser (localStorage) für Wiedereinstieg, Polling alle
  0,9 s, Bots im ruhigen 2,6-s-Takt auf dem Server.
- `public/` – Frontend (Vanilla JS), PWA-Manifest + Service Worker,
  Kartenbilder als WebP (512 px, zusammen ca. 2 MB).
- Hände anderer Spieler werden nie an fremde Geräte geschickt
  (Ausnahme: Stirn-Karten in Runde 1, wie am echten Tisch).
