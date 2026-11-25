-- Journal de toutes les inscriptions à la liste d'attente.
-- Chaque soumission est écrite ici AVANT l'envoi à Flodesk : rien n'est perdu si Flodesk échoue.
CREATE TABLE IF NOT EXISTS waitlist_submissions (
  id              TEXT PRIMARY KEY,
  created_at      TEXT NOT NULL,
  first_name      TEXT NOT NULL,
  email           TEXT NOT NULL,
  why             TEXT,
  interests       TEXT NOT NULL DEFAULT '[]',   -- tableau JSON de clés (gestion, revenus, ...)
  consent_at      TEXT NOT NULL,
  utm             TEXT,                          -- objet JSON, seulement si la mesure d'audience est acceptée
  status          TEXT NOT NULL DEFAULT 'pending', -- pending | synced | failed | dead
  attempts        INTEGER NOT NULL DEFAULT 0,
  last_error      TEXT,
  next_attempt_at TEXT,
  synced_at       TEXT
);
CREATE INDEX IF NOT EXISTS idx_waitlist_due ON waitlist_submissions (status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_waitlist_email ON waitlist_submissions (email);

-- Mesure d'audience maison, alimentée uniquement après consentement. Aucune donnée personnelle.
CREATE TABLE IF NOT EXISTS events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ts           TEXT NOT NULL,
  name         TEXT NOT NULL,   -- pageview | scroll | cta_click | signup
  detail       TEXT,            -- ex. profondeur de défilement, emplacement du bouton
  path         TEXT,
  sid          TEXT,            -- identifiant aléatoire de visite (non persistant)
  referrer     TEXT,
  utm_source   TEXT,
  utm_medium   TEXT,
  utm_campaign TEXT,
  utm_content  TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events (ts);
