'use strict';
// Optionale Postgres-Anbindung (Neon) für den Ranking-/Fortschritts-
// Speicher. Hintergrund: Render Free hat eine flüchtige Platte – die
// bisherige ranking-state.json ist bei Deploy/neuer Instanz weg.
// Mit gesetzter Umgebungsvariable DATABASE_URL liegt der komplette
// Store (Profile/Fortschritt, Freunde, Einladungen, Lobby-Chat,
// private Nachrichten, Tages-Challenge) stattdessen als ein JSON-
// Dokument in einer schlanken Key/Value-Tabelle in Postgres und
// überlebt damit Deploys. Ohne DATABASE_URL bleibt alles wie bisher
// bei der Datei (Fallback, siehe server.js loadRanking/saveRanking).
//
// Bewusst ein JSON-Dokument statt vieler Einzeltabellen: Der Store
// wird auch in der Datei als Ganzes gelesen/geschrieben, ranking.js
// arbeitet auf dem geparsten Objekt – so bleibt die Spiellogik
// unverändert und die DB ist nur ein anderer, fester Ablageort.
const TABLE = 'shadowtrick_store';
const RANKING_KEY = 'ranking';

// sql ist eine Neon-Tagged-Template-Funktion (neon(url) aus
// @neondatabase/serverless). Über den Parameter ist die Schicht mit
// einem Stub testbar, ohne echte Datenbank.
function createDb(sql) {
  if (typeof sql !== 'function')
    throw new Error('db: sql-Funktion fehlt');
  return {
    // Schema beim Start anlegen (idempotent).
    async init() {
      await sql`CREATE TABLE IF NOT EXISTS shadowtrick_store (
        key TEXT PRIMARY KEY,
        doc JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`;
    },
    // Gespeicherten Ranking-Store lesen; null, wenn noch keiner da ist.
    async loadRankingDoc() {
      const rows = await sql`SELECT doc FROM shadowtrick_store WHERE key = ${RANKING_KEY}`;
      if (!rows || !rows.length) return null;
      const doc = rows[0] && rows[0].doc;
      if (doc === null || doc === undefined) return null;
      return typeof doc === 'string' ? JSON.parse(doc) : doc;
    },
    // Ranking-Store als Ganzes speichern (Upsert auf dem festen Key).
    async saveRankingDoc(doc) {
      const body = JSON.stringify(doc || {});
      await sql`INSERT INTO shadowtrick_store (key, doc, updated_at)
        VALUES (${RANKING_KEY}, ${body}::jsonb, now())
        ON CONFLICT (key) DO UPDATE
        SET doc = EXCLUDED.doc, updated_at = now()`;
    },
    // Beliebiges Dokument unter eigenem Key lesen (z. B. die Notfall-
    // Sicherung des Store-Stands vor dem Komplett-Reset); null, wenn
    // nichts unter dem Key liegt.
    async loadDoc(key) {
      const rows = await sql`SELECT doc FROM shadowtrick_store WHERE key = ${String(key)}`;
      if (!rows || !rows.length) return null;
      const doc = rows[0] && rows[0].doc;
      if (doc === null || doc === undefined) return null;
      return typeof doc === 'string' ? JSON.parse(doc) : doc;
    },
    // Beliebiges Dokument unter eigenem Key speichern (Upsert).
    async saveDoc(key, doc) {
      const body = JSON.stringify(doc || {});
      await sql`INSERT INTO shadowtrick_store (key, doc, updated_at)
        VALUES (${String(key)}, ${body}::jsonb, now())
        ON CONFLICT (key) DO UPDATE
        SET doc = EXCLUDED.doc, updated_at = now()`;
    },
  };
}

// Treiber lazy laden: Fehlt das Paket (z. B. npm install nicht
// gelaufen), startet der Server trotzdem im Datei-Fallback.
let driverOverride; // undefined = echten Treiber laden (nur für Tests)
function loadDriver() {
  if (driverOverride !== undefined) return driverOverride;
  try { return require('@neondatabase/serverless'); }
  catch { return null; }
}

// DB-Objekt aus der Umgebung bauen. Gibt null zurück, wenn keine
// DATABASE_URL gesetzt ist (Datei-Fallback) oder der Treiber fehlt.
function fromEnv(env = process.env, log = console) {
  const url = env && env.DATABASE_URL;
  if (!url) return null;
  const driver = loadDriver();
  if (!driver || typeof driver.neon !== 'function') {
    if (log && log.warn) log.warn('Shadowtrick: DATABASE_URL gesetzt, aber @neondatabase/serverless fehlt – Datei-Fallback aktiv.');
    return null;
  }
  return createDb(driver.neon(url));
}

module.exports = { createDb, fromEnv, TABLE, RANKING_KEY,
  _setDriverForTest(driver) { driverOverride = driver; } };
