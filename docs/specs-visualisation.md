# Spécification – Visualisation des autorisations (secondaire)

_Copie du document du projet claude.ai (v0.3 du 30/11/2026). Fonctions validées par l'utilisateur sur prototype ; à développer après la priorité « proposition de rôles par persona »._

## Objectif
Dans chaque dossier client et pour chaque système (DEV, TEST, PROD, plus « Design cible »), rendre lisibles les associations Profil / Rôles / Catalogues / Applications, sous deux formes :
1. **Arborescence dépliable** à partir d'un point de départ : profil, rôle, application ou utilisateur.
2. **Schéma en colonnes** Profils → Rôles → Catalogues → Applications : chaque nœud n'apparaît qu'une fois, les liens N:N sont visibles.

## Règles d'affichage
- Chaque système montre son **état réel** (lots de déploiement, puis lecture API en phase 2) ; ce qui est conçu mais pas déployé apparaît **en pointillés**, avec un compteur (« 4 / 5 rôles déployés sur TEST »).
- **Clic sur un élément** : isole tout son chemin en amont et en aval, le reste est estompé (validé le 30/11/2026).
- Code couleur par couche, catégorie de prix et lecture seule affichées sur les catalogues, badges : type de rôle, partagé, risque SoD, statut de déploiement.

## Recherche multi-objets (validée)
- Un seul champ pour profils, rôles, catalogues, apps et utilisateurs, sur code et libellé, insensible à la casse et aux accents, résultats groupés par type.
- Sélection multiple en étiquettes colorées ; l'affichage se limite à l'**union des chemins** des éléments choisis ; filtres complémentaires (type de rôle, catégorie de prix, maître / dérivés, déploiement, SoD, scope item, origine).
- Filtrage calculé côté serveur (volumes : milliers d'apps).
- Plus tard : recherche en langage naturel (« qui peut créer une commande d'achat en PROD ? »).

## Arborescences par point de départ
- **Profil** : rôles (type, partagé) → catalogues (prix) → apps ; restrictions ; space / pages ; utilisateurs.
- **Rôle** : template d'origine ; maître ou dérivés ; catalogues → apps ; restrictions ; profils → utilisateurs.
- **Application** : catalogues → rôles → profils → utilisateurs (« qui peut y accéder, par quel chemin ? »).
- **Utilisateur** : licence et FUE, alertes SoD, profils → rôles → catalogues → apps.

## Comparaison (même moteur, trois usages)
- Entre systèmes (à déployer, écart non maîtrisé en PROD, différences de contenu).
- Dans le temps (photos datées, preuve d'audit).
- Avec le standard SAP (template d'origine, nouvelle release).

## Mise en œuvre
Fonctions CAP par point de départ et par système (`graph`, `search` existent déjà dans `srv/analysis-service.js`), UI5 Tree ou D3 / Network Graph en cible. Prototype actuel : `app/index.html` (et version statique via `scripts/export-static.js`). La version Copilot proposait aussi un graphe vertical Profil → Stratégie → rôles → catalogues → restrictions (`reference/copilot-v0.5.0/docs/role-graph-v01-reference.png`).
