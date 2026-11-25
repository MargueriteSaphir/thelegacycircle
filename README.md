# The Legacy Circle — landing page

Landing page de liste d'attente, prévue pour `margueritesaphir.com/the-legacy-circle/`.

- **Pages** : Astro (HTML statique, aucun framework côté navigateur).
- **Formulaire** : un Worker Cloudflare (`worker/`) qui écrit chaque inscription dans une base D1, puis l'envoie à Flodesk.
- **Maquette** : `docs/maquette/desktop.jpg` et `docs/maquette/mobile.jpg`.

## Modifier le contenu (sans développement)

| Quoi | Où |
| --- | --- |
| Textes et ordre des 8 sections, FAQ | `src/content/landing.yaml` |
| Instagram, bouton, référencement, mentions légales, Pixel Meta | `src/content/site.yaml` |
| Photo de Marguerite, autres images | déposer dans `public/images/`, puis renseigner `photo:` |
| Police Genty (licence de Marguerite) | déposer `public/fonts/genty.woff2` : elle remplace automatiquement la police provisoire (Bagel Fat One) |
| Logo définitif | `src/components/Crown.astro` et `public/favicon.svg` (la couronne actuelle est une piste indicative) |

Ces fichiers se modifient directement sur GitHub (icône crayon). Un champ laissé vide s'affiche « À compléter » tant que
`showPlaceholders: true` ; avec `false`, il est masqué. Rien n'est inventé à la place d'un contenu manquant.

## Développement

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run preview        # construit le site puis lance le Worker sur http://localhost:8787/the-legacy-circle/
```

`npm run dev` suffit pour travailler le design (sans le formulaire). Après chaque `npm run build`, relancer `wrangler dev`.

```bash
npm test               # logique du formulaire (Flodesk en panne, rejeu, robots, validation)
node test/e2e.mjs      # bout en bout, serveur local lancé avec `npx wrangler dev --test-scheduled` : iPhone, Android, sans JavaScript
```

En local, `.dev.vars` dirige les envois vers un faux Flodesk : aucun contact réel n'est créé.

## Parcours d'une inscription

1. Validation, piège à robots (champ invisible et envoi trop rapide), sans captcha.
2. Écriture dans D1 (`waitlist_submissions`) **avant** tout appel à Flodesk.
3. Envoi à Flodesk (`POST /v1/subscribers`, création ou mise à jour) dans le segment « MS - Legacy Circle's waitlist »
   et les segments « MS – … » des centres d'intérêt cochés. Les identifiants sont dans `wrangler.jsonc` ;
   la liste « DB - Liste d'attente » (autre marque) n'y figure pas et ne doit jamais y être ajoutée.
4. Si Flodesk échoue : la visiteuse est confirmée, l'inscription reste en base, une alerte part par e-mail (Resend) et
   une tâche planifiée la rejoue toutes les 5 minutes (délais croissants, 10 essais, puis alerte « à saisir à la main »).
5. Si la base est indisponible, l'envoi à Flodesk a lieu quand même ; si les deux échouent, l'alerte contient l'inscription.

Suivi : `npx wrangler d1 execute legacy-circle --remote --command "SELECT created_at, email, status, attempts, last_error FROM waitlist_submissions WHERE status != 'synced'"`.
Pour rejouer une inscription abandonnée : `UPDATE waitlist_submissions SET status='failed', attempts=0, next_attempt_at='2000-01-01' WHERE id='…'`.

## Mesure d'audience

Rien n'est mesuré ni stocké avant le choix dans le bandeau (refus aussi simple que l'acceptation). Après accord : visites,
défilement, clics sur les boutons et inscriptions, avec les paramètres UTM, dans la table `events`. Exemple :

```sql
SELECT utm_campaign, utm_content, SUM(name='pageview') AS visites, SUM(name='signup') AS inscriptions
FROM events GROUP BY 1, 2 ORDER BY inscriptions DESC;
```

Le Pixel Meta n'est chargé qu'après accord, et seulement si `metaPixelId` est renseigné.

## Mise en ligne (à faire, rien n'est déployé)

1. `npx wrangler d1 create legacy-circle`, reporter l'identifiant dans `wrangler.jsonc`, puis `npm run db:migrate`.
2. Secrets : `npx wrangler secret put FLODESK_API_KEY` et `RESEND_API_KEY`. Variables `ALERT_FROM` (expéditeur d'un
   domaine vérifié dans Resend) et `ALERT_TO` dans `wrangler.jsonc`.
3. Créer le champ personnalisé « Pourquoi Circle » dans Flodesk et reporter sa clé dans `FLODESK_FIELD_WHY`
   (tant qu'il est vide, la réponse libre est conservée en base mais pas envoyée à Flodesk).
4. Activer les `routes` dans `wrangler.jsonc` (`margueritesaphir.com/the-legacy-circle*` et `/circle*`). Le Worker doit
   être déployé dans le compte Cloudflare qui gère la zone `margueritesaphir.com`.
5. `npm run deploy`, puis refaire les trois tests du brief (nouvelle adresse, adresse existante, faute volontaire) sur
   iPhone, Android et dans le navigateur d'Instagram, en vérifiant le segment dans Flodesk.
6. Ajouter `https://margueritesaphir.com/the-legacy-circle/sitemap.xml` au `robots.txt` du site principal.
