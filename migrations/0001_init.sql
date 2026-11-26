-- Mesure d'audience maison, alimentée uniquement après consentement. Aucune donnée personnelle.
-- (Les inscriptions à la liste d'attente passent uniquement par le formulaire Flodesk.)
CREATE TABLE IF NOT EXISTS events (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ts           TEXT NOT NULL,
  name         TEXT NOT NULL,   -- pageview | scroll | cta_click
  detail       TEXT,            -- ex. profondeur de défilement, emplacement du bouton (« flodesk » = clic vers le formulaire)
  path         TEXT,
  sid          TEXT,            -- identifiant aléatoire de visite (non persistant)
  referrer     TEXT,
  utm_source   TEXT,
  utm_medium   TEXT,
  utm_campaign TEXT,
  utm_content  TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events (ts);
