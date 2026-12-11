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

## Références de Youri (passe 10)

- **Verre dépoli sur un orbe orange** : une carte de verre aux bords clairs posée sur une grande forme floue orange, rouge et braise.
- **Affiche « Warp gradients »** : fond blanc, flous orange à cœur noir, typo géométrique très grasse, beaucoup d'air.
- **Nuancier « Natural »** : crème `#F4E5C2`, vert `#0B8457`, vert foncé `#096C47`, charbon `#323232`.
- **Menu radial** (lien Pinterest « Radial menu design ») : un bouton central, les autres entrées en rond autour.
- Fond clair. On garde l'esprit, sans copier aucune marque.

## Passe 11 « Lagon » (palette actuelle)

Brief de Youri : fond clair mais thème marin ; boutons et contrastes dans les teintes entre **Blue Lagoon `#0E6873`** et **Black Pearl `#1A2C30`** ; plus de petits disques « logo » ; le nom Praug revient en haut à gauche, sans disque ; boutons et barre de menu légèrement transparents ; plus de gris charbon.

| Nom | Hex | Rôle |
| --- | --- | --- |
| Écume | `#F2F7F7` | Fond, éclairé par des lueurs de lagon floues et un grain fin |
| Blue Lagoon | `#0E6873` | **L'action** (à 86 % d'opacité, flou derrière) : bouton principal, série faite, sélection |
| Entre-deux | `#12545D`, `#164048` | Survol, accent en texte, fin du dégradé |
| Black Pearl | `#1A2C30` | Texte principal ; plaque du menu et bascule d'espace à 80 % d'opacité avec flou |
| Texte 2 | `#4A6266` | Texte secondaire, gris bleuté (au moins 5,5:1 sur l'écume) |
| Eau claire | `#5FB0B6` | Début du dégradé de progression (anneaux, barres), anneau du menu |
| Écume foncée | `#D5EBEC` | Bouton choisi de la bascule d'espace, tuile claire |
| Rouge profond | dégradé `#E26252` → `#A02828` | Bouton Supprimer uniquement |

Ajustements (passe 11 b) : fond d'écume uni, sans halos dans les coins (seule la lueur du cercle de l'accueil reste) ; au centre de l'accueil, le nom de la séance seul (plus de « Prochain entraînement » ni de nom de programme) ; un bouton de verre « Mes programmes » sous le cercle ; cartes en pile (Wallet) translucides à 78-84 % avec flou.

Les variables historiques (`--vert`, `--charbon`, `--aube-*`, `--creme`) pointent vers ces teintes pour ne pas toucher aux composants. Les jours entraînés du calendrier sont de simples points ronds.

## Palette « Verre solaire » (passe 10, remplacée)

| Nom | Hex | Rôle |
| --- | --- | --- |
| Papier | `#FAF7F2` | Fond, éclairé par des soleils flous fixes (en haut à droite, en bas à gauche) et un grain fin |
| Verre | blanc 52 à 88 % | Cartes et tuiles, flou 24 px, bord blanc, ombre chaude très douce |
| Charbon | `#323232` | Texte principal, plaque du menu, bouton noir sur le soleil |
| Texte 2 | `#67625B` | Texte secondaire (au moins 5:1 sur le papier) |
| Crème | `#F4E5C2` | Carte et bouton choisi de la bascule d'espace |
| Vert | `#0B8457` | **L'action** : bouton principal, série faite, sélection, séance conseillée dans la fenêtre de démarrage |
| Vert foncé | `#096C47` | Survol du vert, accent en texte (étiquettes, liens, chiffres mis en avant) |
| Pêche, corail, terracotta | `#FFC2A6`, `#F28C6B`, `#E0533D` | **Le soleil** : dégradé de lumière et de progression. Corail plutôt qu'orange pur : c'est la teinte chaude qui répond le mieux à l'émeraude `#0B8457` (vers 10° pour un vert vers 158°) |
| Braise | `#2A1A12` | Cœur sombre des lueurs, jamais en surface |

**Arbitrage corail et verts** : le corail éclaire, le vert agit. Le dégradé corail (le « soleil ») sert à l'ambiance et à la progression : lueurs du fond, soleil de l'accueil, onglet Séance, anneaux, jours entraînés, minuteur de repos, séance conseillée dans la pile. Le vert sert à tout ce qu'on touche pour agir ou valider : bouton principal, case « série faite », option choisie, jour choisi. Le texte sur le soleil est brun très foncé, le texte sur le vert est blanc.
Les **objectifs des blocs** gardent chacun une teinte douce, en liseré seulement.
Les couleurs des disques calibrés restent **réservées aux charges** (schéma de barre) :
rouge 25 kg `#E23A2E`, bleu 20 kg `#2F6BF0`, jaune 15 kg `#F4C21B`, vert 10 kg `#23A55A`, blanc 5 kg `#D9D6CF` (assombri pour se voir sur le papier).

## Typographie

- **Sora** (variable, 100 à 800) pour tout : géométrique, comme la typo des références. Titres en 600 à 700 très serrés, jour de la semaine de l'accueil en 700 très grand, date en 300, texte courant en 400, chiffres tabulaires.
- Police auto-hébergée (`@fontsource-variable/sora`), licence OFL.

## Motifs

1. **L'accueil en cercle** (athlète) : la date du jour en grand (« Jeudi », puis « 10 décembre »), puis un disque de verre posé sur un soleil flou. Au centre : « Prochain entraînement », le nom du programme, le nom de la séance et une pastille verte « Démarrer » (ou « Reprendre » pour une séance en cours) ; un appui ouvre la confirmation. Autour, le reste du menu en ronds de verre, icônes seules (le nom reste lu par les lecteurs d'écran et s'affiche au survol) (Séance, Historique, Stats, tous en verre clair pour qu'aucun ne paraisse choisi d'avance, plus Programmes pour un athlète autonome). Pas de barre de menu sur cet écran.
2. **Les séances en cartes empilées** (onglet Séance) : chaque séance est une carte de couleur qui recouvre la précédente, on ne voit que son haut (numéro, nom). La conseillée est en soleil avec l'étiquette « Conseillée » et ouverte au départ ; les autres prennent tour à tour vert, charbon, crème et vert foncé. Un appui sort la carte de la pile (nombre d'exercices, bouton « Démarrer … »), une seule ouverte à la fois. Même pile pour les autres semaines et les séances bonus, et pour les membres de la page Athlètes (coach) : nom et coach visibles dans la pile, initiales dans la pastille ; une fois sortie, la carte montre le profil (type de compte, âge, taille, membre depuis, cases de profils et coach pour l'admin), trois pilules blanches Stats, Programmes, Profil et un lien « Historique des séances ». La pile est un composant partagé (`Wallet`, `WalletCard`).
3. **La barre du haut** : sans logo. À droite, la bascule d'espace (compte coach et athlète) puis les initiales du compte dans un anneau en dégradé : c'est le bouton du profil (anneau épaissi sur fond crème quand on y est). Le profil n'a plus d'entrée dans les menus.
4. **Le menu en bulle** (autres écrans) : gélule charbon qui flotte, icônes claires dans des anneaux, onglet Séance au centre en disque de soleil. Ordinateur : gélule verticale à gauche, avec un soleil derrière.
5. **Les anneaux** : l'onglet actif a son anneau plein en soleil, l'anneau de l'onglet Séance suit les séries cochées.
6. **La barre chargée** : schéma des disques à mettre de chaque côté pour les mouvements à la barre.
7. **Boutons en pilules** : verre clair pour le secondaire, vert plein pour l'action principale, charbon sur le soleil. Actions tertiaires en texte souligné vert. Supprimer : un rond en dégradé rouge-orange avec une croix blanche.
8. **Les sections dépliables** (Profil, Stats) : carte de verre dont tout le titre est un bouton, résumé d'une ligne, chevron dans un anneau, plein en soleil quand la section est ouverte. Profil : Informations ouverte au départ.
9. **Le calendrier de l'historique** : un mois à la fois, jours d'entraînement en disques à lueur de soleil avec un point par séance (trois au plus), jour choisi en vert plein. Filtre par nom de séance dans une pilule de verre. Séances en cartes repliables, bouton rond « + » pour en charger 6 de plus.
10. **Les programmes** (coach) : les actifs d'abord, en cartes de verre avec un liseré de soleil à gauche, le ou les noms des athlètes en grand puis le nom du programme en vert foncé ; les modèles à part ; les inactifs rangés dans un dossier crème replié « Programmes inactifs ». Un programme peut avoir plusieurs athlètes (cases à cocher, aucune = modèle).
11. **Bisets et trisets** : des exercices enchaînés gardent le liseré vert à gauche et l'étiquette « A1, A2… » ; leur nom suit leur nombre (biset, triset, série géante à partir de quatre). La **prise** (pronation, supination, neutre, mixte ; serrée, largeur d'épaules, large) s'affiche en pastille crème, pour distinguer les variantes d'un même exercice.
12. **Drop sets** : programmés sur une série de travail (nombre, baisse en % ou en kg, reps ou « échec »), en ligne de champs sous la série, séparée par un pointillé ; en réglage simple, un encadré « Drop sets » comme l'échauffement, avec « Après : la dernière série / chaque série ». En séance, lignes « ↳ Drop » sous leur série, baisse en petit, rappel du calcul en pastille de soleil comme le back-off.
13. Le point médian « · » sert seulement aux petites infos d'une ligne (marque · position, bloc · semaine · séance, RPE · RIR) ; jamais pour enchaîner des phrases ou des actions. Mouvement seulement en réponse à un geste (carte qui sort de la pile, pression des ronds), coupé si l'utilisateur réduit les animations.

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
- **Passe 10** : « Verre solaire », d'après les références de Youri (verre dépoli sur orbe orange, affiche « Warp gradients », nuancier « Natural », menu radial). Fond clair, verre blanc, soleils orange flous à cœur de braise, vert pour l'action, charbon pour le texte et le menu. Accueil athlète refait : la date du jour et un menu en cercle autour du prochain entraînement, sans barre de menu ; les tuiles (poids, volume, régularité) et le détail des exercices quittent l'accueil. Onglet Séance : séances en cartes empilées.
- **Passe 10 bis** : à la demande de Youri, le soleil passe de l'orange au corail (pêche, corail, terracotta) pour mieux répondre au vert ; le rond Séance de l'accueil perd son fond charbon, qui le faisait paraître sélectionné.
- **Passe 10 ter** : à la demande de Youri, les noms sous les ronds du menu de l'accueil disparaissent : icônes seules.
- **Passe 10 quater** : à la demande de Youri, plus de logo Praug (disque et nom) dans la barre du haut ; l'entrée Profil quitte les menus (bulle, menu coach, cercle de l'accueil) et les initiales du compte deviennent le bouton du profil. Le logo reste sur les pages de connexion.
- **Passe 10 quinquies** : à la demande de Youri, page Athlètes : « Inviter un athlète » devient un bouton vert qui ouvre le formulaire dans une fenêtre ; les membres passent en cartes empilées comme les séances.
- **Passe 10 sexies** : à la demande de Youri, un programme peut être attribué à plusieurs athlètes ; page Programmes en sections (actifs mis en avant avec le nom des athlètes, modèles, dossier des inactifs) et filtre par athlète depuis sa carte.
- **Passe 10 septies** : à la demande de Youri, bisets et trisets nommés selon le nombre d'exercices enchaînés, bouton « + Variante » pour enchaîner le même exercice avec une autre prise, prise en pastille crème en séance et dans l'historique.
- **Passe 10 octies** : à la demande de Youri, les drop sets se programment côté coach (nombre, baisse en % ou en kg, reps) et s'enchaînent en séance ; ils comptent dans le volume, pas dans le 1RM ni la dernière performance.
