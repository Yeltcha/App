# Praug : programmation et suivi d'entraînement coach / athlètes

Application web (PWA installable sur téléphone) pour construire des programmes de musculation, suivre les séances en direct et visualiser la progression.

## Fonctions

| Partie | Contenu |
| --- | --- |
| **Comptes et rôles** | Administrateur et coach : tous les droits. Athlète : ses propres données et les programmes qui lui sont attribués. Pas d'inscription publique : le coach invite ses athlètes par email. Le premier compte créé devient administrateur. |
| **Accueil athlète** | La date du jour et un menu en cercle : au centre, le prochain entraînement (nom du programme et de la séance, un appui pour démarrer ou reprendre) ; autour, Séance, Historique, Stats, Profil (et Programmes pour un athlète autonome). Onglet **Séance** : les séances disponibles en cartes empilées, la conseillée ouverte au départ ; un appui sort une carte de la pile pour la démarrer. |
| **Exercices** | Onglet **Exercices** : chaque fiche suit le même ordre : nom, muscle principal, muscles annexes, puis « Machine ? ». Oui : une ou plusieurs positions (assis, debout, allongé, ex. leg curl assis et allongé) et une ou plusieurs marques (ex. adducteurs Matrix et Technogym). Non : matériel (poulie, haltères, kettlebell, barre olympique, barre Z, poids du corps…). Un nom par exercice. Tous les exercices sont proposés partout, les machines rangées par marque. Le filtre et le tri par muscle, comme la recherche d'exercice en séance (nom, muscle, marque, position, matériel), tiennent compte des muscles annexes. |
| **Programmation** | Programmes attribués à un athlète (ou modèles), séances ordonnées formant un cycle, exercices avec séries, répétitions (fourchette), charge cible et repos. Duplication d'un programme. |
| **Programmation par blocs** | Sur ordinateur : blocs (mésocycles) avec objectif, durée en semaines, séances par semaine et consignes ; frise des blocs, grille semaines × séances, glisser-déposer (Ctrl ou Alt pour copier), duplication d'une semaine sur la suivante ou tout le bloc avec progression (+ kg, + RPE), duplication de bloc, date de début. L'athlète suit les séances bloc par bloc, semaine par semaine. |
| **Bloc Force** | Programme à séances fixes : les exercices bodybuilding se répètent (RPE 10, dernière perf préremplie) ; seuls les exercices en spécialité Force suivent des blocs séance par séance (séries, reps, % du 1RM ou RPE, back-off, tempo, consignes) : chaque séance faite qui contient l’exercice le fait avancer d’une étape. Côté coach, la grille « Bloc Force » du programme règle chaque séance ; sans réglage, le réglage de base s’applique. |
| **Échauffement et montée en gamme** | Sur un exercice, des séries de préparation facultatives avant les séries de travail : échauffement et montée en gamme, chacune avec ses répétitions et une charge en kg ou en % de la charge de travail (montée type 50 / 70 / 85 % en un clic). En séance, elles apparaissent au-dessus des séries de travail, repérées « Éch. » et « Mont. », et les charges en % suivent la charge réelle de la première série de travail. |
| **Cardio** | Disciplines et ergomètres dans la bibliothèque (rameur, SkiErg, BikeErg, Assault Bike, Echo Bike, vélo, tapis, course, stepper…). Un exercice en spécialité Cardio se programme en intervalles, chacun avec un ou plusieurs objectifs : temps, distance (m), calories, watts (ex. 8 × 500 m en 1:45, 10 × 30 s à 300 W). En séance, l'athlète voit l'objectif et saisit son réalisé, repris dans l'historique. |
| **Séance en cours** | Suggestion de la prochaine séance du cycle, ou séance libre (avec un nom au choix, modifiable pendant la séance). En séance libre, la recherche propose tous les exercices, avec ou sans machine. Charges préremplies (cible ou dernière charge), saisie des séries, minuteur de repos, intensité ressentie (RPE) en fin de séance. Schéma des disques à charger seulement pour les exercices de force à la barre libre. Menu « Options » sur chaque exercice : changer de position ou de marque de la machine (parmi celles de la fiche), changer d'exercice (les séries déjà faites restent à l'ancien), monter ou descendre dans la séance, commentaire, tempo, test 1RM, supprimer. |
| **Historique** | Calendrier mois par mois, jours d'entraînement allumés : on choisit un jour pour ouvrir ses séances ; sinon, les dernières séances, 6 par 6 (bouton + pour en charger plus). Menu déroulant à côté du titre pour filtrer sur le nom d'une séance (avec le nombre de fois où elle a été faite) ; les types (programme, bonus, libre, force, bodybuilding, cardio, test 1RM) restent en pastilles sur chaque séance. Séances en cartes repliables : nom, date, durée et séries visibles, le reste au dépliage. |
| **Statistiques** | Sections dépliables. Séances sur 30 jours, durée moyenne, intensité moyenne, volume moyen. Courbes par exercice (1RM estimé, charge max, volume), exercices mis en avant, progression vers l'objectif. |
| **Profil athlète** | Sections dépliables avec un résumé d'une ligne. Évolution du poids, 1RM testés, objectifs par mouvement (ex. squat à 150 kg). Le coach peut consulter le profil, l'historique et les stats de chaque athlète. |

## Stack

- **Front** : React 19, TypeScript, Vite, React Router, TanStack Query, Recharts, PWA (vite-plugin-pwa).
- **Back** : [Supabase](https://supabase.com) (PostgreSQL, authentification, règles RLS par rôle, une fonction serveur pour les invitations).
- Bonnes pratiques web suivies avec les guides [Modern Web Guidance](https://developer.chrome.com/docs/modern-web-guidance) de Chrome : `<dialog>` natif, thème clair/sombre avec `light-dark()`, cibles tactiles de 44 px, zones de sécurité des écrans, `Temporal` (avec polyfill chargé seulement si besoin), formulaires accessibles.

## Démarrer en local

Prérequis : Node 22+, Docker (pour Supabase en local).

```sh
npm install
npx supabase start          # base, auth, emails de test (http://127.0.0.1:54324)
cp .env.example .env.local  # puis colle l'URL API et la clé "anon" affichées par la commande précédente
npm run dev                 # http://127.0.0.1:5173
```

Crée ton compte administrateur dans Supabase Studio local (Authentication > Add user) ou avec l'API admin : le premier compte devient automatiquement administrateur.

## Tests

```sh
npm run typecheck   # TypeScript
npm run lint        # oxlint
npm test            # tests unitaires (Vitest)
npm run test:db     # règles de sécurité de la base (Supabase local démarré)
npm run build && npm run test:e2e   # parcours complet coach puis athlète dans Chromium (réinitialise la base locale)
npm run test:e2e:cardio             # programmation cardio, saisie en séance, historique
npm run test:e2e:seance-libre       # séance libre : recherche d’exercice (nom, muscle, marque, position), disques, menu Options
npm run test:e2e:echauffement       # échauffement et montée en gamme : programme, séance, charges en %
npm run test:e2e:historique         # séance libre renommée, historique en calendrier filtré par type, profil et stats dépliables
npm run test:e2e:muscles            # plusieurs muscles par exercice : fiche, bibliothèque (filtre, tri), recherche en séance
```

## Mise en production

1. **Supabase** : crée un projet sur [supabase.com](https://supabase.com) (offre gratuite).
2. Relie le dépôt et applique le schéma :
   ```sh
   npx supabase login
   npx supabase link --project-ref <ref-du-projet>
   npx supabase db push --remote
   npx supabase functions deploy invite-athlete
   ```
3. Dans le tableau de bord Supabase :
   - **Authentication > Sign In / Providers** : désactive « Allow new users to sign up ».
   - **Authentication > URL Configuration** : mets l'URL du site (ex. `https://app.<ton-compte>.workers.dev` ou ton domaine) dans *Site URL* et dans *Redirect URLs*.
   - **Authentication > Users > Add user** : crée ton compte. C'est le premier, il devient administrateur.
   - Pour envoyer de vrais emails d'invitation en volume, configure un SMTP (Authentication > Emails > SMTP Settings).
4. **Cloudflare Workers** : dans Cloudflare > *Workers & Pages* > *Create* > *Import a repository*, choisis ce dépôt.
   - Build command : `npm run build`
   - Deploy command : `npx wrangler deploy`
   - Variables de build : `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` (Supabase > Project Settings > API).

   `wrangler.jsonc` sert le dossier `dist` et renvoie les routes inconnues vers `index.html`. `public/_headers` empêche la mise en cache du service worker. Chaque fusion sur `main` redéploie le site ; chaque PR reçoit une adresse de prévisualisation. Pour déployer depuis ton poste : `npx wrangler login` puis `npm run deploy`.
5. **Migrations automatiques** : ajoute dans GitHub (*Settings > Secrets and variables > Actions*) les secrets `SUPABASE_ACCESS_TOKEN` (supabase.com > Account > Access Tokens), `SUPABASE_DB_PASSWORD` et `SUPABASE_PROJECT_REF`. Le workflow `Supabase` applique alors les migrations et redéploie `invite-athlete` à chaque fusion sur `main` qui touche `supabase/`.

Adresse de production : https://app.saillardyouri.workers.dev (à mettre dans Supabase > Authentication > URL Configuration, *Site URL* et *Redirect URLs*).

La clé « anon » est publique par conception : la sécurité repose sur les règles RLS de la base. Ne mets jamais la clé `service_role` dans le front.

## Organisation du code

```
src/
  pages/          un fichier par écran
  components/     dialogues, minuteur, graphique…
  lib/            client Supabase, authentification, requêtes, dates, nombres
supabase/
  migrations/     schéma, règles de sécurité, vues de statistiques, exercices de départ
  functions/      invite-athlete (invitation par email, réservée au staff)
  tests/          tests SQL des règles de sécurité
e2e/              parcours de bout en bout (Playwright)
```
