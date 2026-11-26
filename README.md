# The Legacy Circle — landing page

Landing page de liste d'attente, prévue pour `margueritesaphir.com/the-legacy-circle/`.

- **Pages** : Astro (HTML statique, aucun framework côté navigateur).
- **Inscription** : un seul bouton vers le formulaire Flodesk « TLC - Liste d'attente » (`waitlistUrl` dans `site.yaml`). Aucune inscription ne passe par ce site : le workflow Flodesk reste la seule entrée.
- **Worker Cloudflare** (`worker/`) : sert la page, la redirection `/circle` et la mesure d'audience (base D1).
- **Maquette** : `docs/maquette/desktop.jpg` et `docs/maquette/mobile.jpg`.

## Modifier le contenu (sans développement)

| Quoi | Où |
| --- | --- |
| Textes et ordre des 8 sections, FAQ | `src/content/landing.yaml` |
| Instagram, bouton, référencement, mentions légales, Pixel Meta | `src/content/site.yaml` |
| Photo de Marguerite, autres images | déposer dans `public/images/`, puis renseigner `photo:` |
| Police des titres | déposer `public/fonts/titre.woff2` : elle remplace automatiquement Albert Sans dans les titres |
| Logo définitif | `src/components/Crown.astro` et `public/favicon.svg` (la couronne actuelle est une piste indicative) |

Ces fichiers se modifient directement sur GitHub (icône crayon). Un champ laissé vide s'affiche « À compléter » tant que
`showPlaceholders: true` ; avec `false`, il est masqué. Rien n'est inventé à la place d'un contenu manquant.

## Développement

```bash
npm install
npm run db:migrate:local
npm run preview        # construit le site puis lance le Worker sur http://localhost:8787/the-legacy-circle/
```

`npm run dev` suffit pour travailler le design. Après chaque `npm run build`, relancer `wrangler dev`.

## Mesure d'audience

Rien n'est mesuré ni stocké avant le choix dans le bandeau (refus aussi simple que l'acceptation). Après accord : visites,
défilement, clics sur les boutons (dont le clic vers le formulaire Flodesk), avec les paramètres UTM, dans la table `events`. Exemple :

```sql
SELECT utm_campaign, utm_content, SUM(name='pageview') AS visites, SUM(name='cta_click' AND detail='flodesk') AS clics_formulaire
FROM events GROUP BY 1, 2 ORDER BY clics_formulaire DESC;
```

Le Pixel Meta n'est chargé qu'après accord, et seulement si `metaPixelId` est renseigné.

## Mise en ligne (à faire, rien n'est déployé)

1. Renseigner `waitlistUrl` dans `src/content/site.yaml` avec le lien public du formulaire Flodesk.
2. `npx wrangler d1 create legacy-circle`, reporter l'identifiant dans `wrangler.jsonc`, puis `npm run db:migrate`.
3. Activer les `routes` dans `wrangler.jsonc` (`margueritesaphir.com/the-legacy-circle*` et `/circle*`). Le Worker doit
   être déployé dans le compte Cloudflare qui gère la zone `margueritesaphir.com`.
4. `npm run deploy`, puis tester le bouton sur iPhone, Android et dans le navigateur d'Instagram.
5. Ajouter `https://margueritesaphir.com/the-legacy-circle/sitemap.xml` au `robots.txt` du site principal.
