# Design de Praug

Notes de design tenues à jour à chaque passe, pour ne pas refaire deux fois la même chose.

## Sujet, public, tâche principale

- **Praug** : à la fois le prénom d’un assistant et un clin d’œil à « prog » (programmation).
- **Sujet** : un carnet d’entraînement de musculation, utilisé sur le plateau, téléphone en main, entre deux séries.
- **Public** : des athlètes suivis par un coach, et le coach qui prépare les programmes sur ordinateur.
- **Tâche principale** : noter une série en un geste, savoir quoi charger sur la barre et ce qui vient ensuite.

## Brief de Youri (passe 4)

- Salle idéale : un hangar brut mais propre, avec de belles machines.
- Références : Gymshark (fitness performance), Nike running performance.
- Fond foncé, ton entre sobre et brut/direct.
- Direction choisie : « Disques calibrés ».

## Inspirations de Youri (passe 9)

- **Menu « Главная »** : une plaque noire accrochée au bord de l'écran, aux jonctions creusées en arrondi (forme organique), icônes dans des anneaux de progression. C'est la référence du menu.
- **Dégradés lumineux** (carrousel et formes floues) : lueurs orange, rose, violet et bleu qui se lèvent sur un fond sombre, formes floues, étincelle à quatre branches.
- **Assistant virtuel** : grand titre d'accueil en deux graisses, tuiles arrondies de couleurs différentes (crème, couleur vive, sombre) imbriquées en grille, boutons noirs, barre du bas flottante.
- **Typographie Sora** : sans-serif géométrique pensée pour l'écran.
- On garde l'esprit, sans copier aucune marque.

## Palette « Aurore »

| Nom | Hex | Rôle |
| --- | --- | --- |
| Encre | `#09080F` | Fond, éclairé par deux aurores floues fixes (aube en haut à droite, nuit en bas à gauche) et un grain fin |
| Nuit | `#050408` | Plaque du menu, boutons noirs posés sur l'aurore |
| Verre | blanc 5 à 12 % | Cartes et tuiles sombres, flou 28 px, bord blanc 10 % |
| Crème | `#F4ECE4` | Tuile claire (poids de corps), bouton choisi de la bascule d'espace |
| Texte | `#F6F3FB` | Texte principal |
| Texte 2 | `#AAA5BB` | Texte secondaire |
| Ambre | `#FFC46B` | Début de l'aube |
| Corail | `#FF6A4D` | Accent principal (`--accent`) |
| Rose | `#EC4B8C` | Fin de l'aube |
| Corail clair | `#FFB08A` | Accent en texte sur l'encre (liens, étiquettes) |
| Violet, bleu, cyan | `#8D5CFF`, `#3F7CFF`, `#4FD6E8` | Lueurs d'ambiance et séance en cours, jamais pour l'action |

Le **dégradé d'aube** (125°, ambre → corail → rose) est réservé à l'action et à la progression : bouton principal, onglet Séance, anneaux, jauges, séries faites, jours entraînés, tuile du volume.
Sur une surface d'aurore (carte de la prochaine séance), l'action principale passe en **bouton noir** et le lien en encre, pour garder le contraste.
Les **objectifs des blocs** (programmation par blocs) ont chacun une teinte douce, utilisée seulement en liseré, jamais en surface pleine.
Les couleurs des disques calibrés restent **réservées aux charges** (schéma de barre) :
rouge 25 kg `#E23A2E`, bleu 20 kg `#2F6BF0`, jaune 15 kg `#F4C21B`, vert 10 kg `#23A55A`, blanc 5 kg `#E9E9E6`.

## Typographie

- **Sora** (variable, 100 à 800) pour tout. Titres en 600 à 700 très serrés (approche négative), grand titre d'accueil en deux graisses (« Bonjour » en 250, le prénom en 700), texte courant en 400, chiffres tabulaires.
- Police auto-hébergée (`@fontsource-variable/sora`), licence OFL.

## Motifs

1. **Le menu en bulle** : gélule noire qui flotte, détachée des bords par une marge. Téléphone : en bas de l'écran, icônes seules (le nom de chaque onglet reste lu par les lecteurs d'écran et s'affiche au survol), onglet Séance au centre en disque d'aube. Ordinateur (64rem et plus, coach comme athlète) : gélule verticale à 1rem du bord gauche, centrée verticalement, avec une lueur violette derrière.
2. **Les anneaux** : chaque icône du menu est dans un anneau ; l'onglet actif a son anneau plein en dégradé, et l'anneau de l'onglet Séance suit les séries cochées de la séance en cours.
3. **La carte aurore** (accueil) : la prochaine séance sur une carte sombre où une aurore se lève sous le bouton (aube ; nuit bleue et violette pour une séance en cours), avec une étincelle.
4. **Les tuiles imbriquées** : crème pour le poids de corps, aube pour le volume, verre sombre pour la régularité.
5. **Le calendrier en points** (accueil, Régularité) : les 4 dernières semaines en petit calendrier, une ligne par semaine du lundi au dimanche ; les jours d'entraînement deviennent un disque de barre en aube qui luit.
6. **La barre chargée** : schéma des disques à mettre de chaque côté pour les mouvements à la barre.
7. **Boutons en pilules** : verre pour le secondaire, aube lumineuse pour l'action principale, noir sur l'aurore. Les actions tertiaires restent du texte souligné corail. Supprimer : un rond en dégradé rouge-orange avec une croix blanche (libellé lu par les lecteurs d'écran et affiché au survol).
8. **Les sections dépliables** (Profil, Stats) : carte de verre dont tout le titre est un bouton, avec un résumé d'une ligne en dessous (lisible replié) et un chevron dans un anneau, plein en aube quand la section est ouverte. Choix gardé dans le navigateur. Pas de bouton « Tout déplier » : on ouvre chaque section d'un geste. Profil : Informations ouverte au départ.
9. **Le calendrier de l'historique** : un mois à la fois, jours d'entraînement en disques à lueur d'aube avec un point par séance (trois au plus), jour choisi en disque d'aube plein. Filtre par nom de séance dans un menu déroulant en pilule de verre à droite du titre « Dernières séances » (liseré corail quand une séance est choisie). Les 6 dernières séances en cartes repliables, un bouton rond « + » en verre pour en charger 6 de plus : nom et date (JJ/MM/AAAA) à gauche, nombre de séries en corail clair et durée en minutes à droite, chevron dans un anneau ; types, volume, RPE et bouton « Voir la séance » au dépliage.
10. Le point médian « · » sert seulement aux petites infos d'une ligne (marque · position, bloc · semaine · séance, RPE · RIR) ; jamais pour enchaîner des phrases ou des actions. Mouvement seulement en réponse à un geste, et coupé si l'utilisateur réduit les animations.

## Historique des passes

- **Passe 1** : Deep Forest + volt, police système, cartes bordées partout.
- **Passe 2** : Archivo, chiffres étroits, volt réservé à l’action, panneaux tonaux, lignes de série en grand format, minuteur avec jauge.
- **Passe 3** : palette graphite neutre, surbrillance blanc cassé. Jugé « trop IA, lisse, sans identité ».
- **Passe 4** : Praug. Disques calibrés, Big Shoulders et pochoir, schéma de barre chargée, piste de séries.
- **Passe 5** : encadrés, boutons et police jugés encore génériques. Coin coupé, angles vifs, boutons en capitales, champs soulignés, Familjen Grotesk, numéros de poste, bande moletée.
- **Passe 6** : d’après trois inspirations fournies par Youri. Outfit, noir et cuivre, verre dépoli, tuiles, anneaux, calendrier en points, barre d’onglets flottante, nouvelle icône.
- **Passe 7** : connexion et choix du mot de passe alignés sur l’app (marque avec point cuivre, titre en deux tons, barre chargée en signature, carte de verre). Menu coach en menu déroulant sur téléphone. Séances d’un programme et exercices d’une séance repliables. Encadré « Consignes » cuivré en séance.
- **Passe 8** : espace coach sur ordinateur (64rem et plus) avec menu latéral à libellés et programmation par blocs en pleine largeur : frise des blocs proportionnelle à leur durée, grille semaines × séances en cartes de verre, panneau de détail collant à droite.
- **Passe 9** : « Aurore », d'après quatre inspirations fournies par Youri. Sora, fond encre éclairé d'aurores floues et de grain, menu en plaque noire accrochée au bord (bas sur téléphone, gauche sur ordinateur) avec icônes dans des anneaux et libellés, anneau de séance qui suit les séries, accueil en grand titre deux graisses, carte aurore, tuiles crème et aube, nouvelle icône.
- **Passe 9 bis** : libellés retirés sous les icônes du menu, à la demande de Youri, pour un menu plus épuré ; menu et rail resserrés.
- **Passe 9 ter** : à la demande de Youri, le menu devient une bulle flottante qui ne touche plus le bord (gélule en bas sur téléphone, gélule verticale à gauche sur ordinateur, marge tout autour) ; les jonctions creusées disparaissent.
- **Passe 9 quater** : à la demande de Youri, les petits points orange lumineux deviennent de petites haltères en dégradé (marque Praug, date de l'accueil, jours entraînés de la régularité, repères du calendrier de l'historique).
- **Passe 9 quinquies** : les haltères deviennent de petits disques de barre (rond, rainure, trou central) pour garder le côté rond, aux mêmes endroits.
- **Passe 9 sexies** : à la demande de Youri, les boutons Supprimer deviennent un rond en dégradé rouge-orange avec une croix blanche, dans toute l'app (un essai de soulignement en barre olympique a été retiré). Bibliothèque sur une seule page : salles et machines (chaque salle en dépliant, nom seul ; toutes ses machines dans un seul dépliant), puis les exercices. La fiche exercice attache directement salles, marques et types de machine (dont machine assise, debout, allongée) en pastilles, et coche les machines qui correspondent.
- **Passe 9 septies** : à la demande de Youri, plus de boutons « Tout déplier / Tout replier » (Stats, Profil, programme, séance) ; Informations dépliée par défaut dans le Profil ; « Dernières séances » retirée de l'accueil (l'historique les garde) ; la régularité de l'accueil passe à un petit calendrier des 4 dernières semaines.
