# Apports de la présentation « Gouvernance et concept des autorisations – S/4HANA Public Cloud »

_11/12/2026 – présentation fournie par l'utilisateur (21 diapositives). Ce document liste ce qui en découle pour la conception de l'outil._

## 1. Les cinq piliers de la gouvernance (diapo 2)
| Pilier | Enjeu | Traduction dans l'outil |
|---|---|---|
| Licences | Maîtriser et éviter la surconsommation | Niveau de licence par rôle et par persona, catalogues déclencheurs, alternative moins chère |
| Ségrégation des tâches (SoD) | Conflits d'autorisations | Analyse SoD sur règles importées, intra-rôle et entre rôles d'un persona |
| Conformité et audit | Exigences réglementaires, contrôles | Traçabilité de chaque proposition (template, catalogues retenus / retirés, motif), historique |
| Cycle de vie | Arrivée, départ, mobilité | Plus tard (module Assign) : affectation par persona, changement de persona |
| Standardisation | Simplifier les montées de version SAP | Rôles construits depuis les templates, écart au template tracé, alerte « template modifié par SAP » |

## 2. Licences (diapos 3 à 6)
- **FUE, ratios confirmés** : Utilisation avancée (« Étendue ») **1:1**, Utilisation standard (« Central », Core) **1:5**, Self-Service **1:30**, **Accès développeur 2:1** (2 FUE). Digital Access couvre les accès indirects (interfaces), hors FUE.
- **Libellés SAP en français** à reprendre dans l'interface : Étendue (Advanced), Central (Core), Self-Service, Développeur.
- **SAP affiche une catégorie de prix au niveau du rôle** (diapo 19 : « Catégorie de prix : Étendue » pour SAP_BR_PURCHASING_MANAGER, « Central » pour SAP_BR_BILLING_CLERK). L'outil doit calculer et afficher la même chose pour chaque rôle proposé : la catégorie la plus haute de ses catalogues.
- **PUPM (nouveau modèle)**, modèle imbriqué confirmé : 1 FIN Base, 2 FIN Premium, 3 SCM Base, 4 SCM Premium, 5 Opérationnel, 6 Self-Service, 7 Développeur (à part), 8 Combo Base (= FIN Base + SCM Base). Une licence de niveau supérieur inclut les fonctionnalités des niveaux inférieurs ; Self-Service ⊂ Opérationnel ⊂ FIN Base / SCM Base ⊂ Premium ; Combo Base couvre FIN Base et SCM Base.

## 3. Concept IAM (diapos 9 à 12)
- Chaîne : Utilisateur métier → Rôle métier → Catalogues métiers → Applications (Fiori) → Autorisations. Le rôle **regroupe 1 à n catalogues** ; les **restrictions** complètent / affinent ce que le catalogue définit.
- Restrictions : objets d'autorisation types Société, Organisation commerciale ou d'achat, Division, Magasin… Exemple F0842A_TRAN : 12 types de restriction (BUKRS, EKORG, EKGRP, BSART, WERKS…), chacun avec accès écriture / lecture / aide à la saisie.
- Fiori : Rôle métier → Espace → Page avec sections → Tuiles, les tuiles venant des catalogues.

## 4. Rôles modèles SAP (diapo 15)
- **Périmètre** : selon les éléments activés dans la CBC (scoping).
- **Provisionnés** : créés automatiquement dans les systèmes.
- **Ne peuvent pas être attribués** : uniquement une référence pour créer les rôles Z*. → L'outil ne doit **jamais** proposer d'affecter un SAP_BR_* à un utilisateur.
- Création depuis un template (« Create Business Role from Template ») : nouvel ID (ex. ZM_BR_PURCHASER), description, **option des espaces launchpad** (« Create and Assign Spaces Based on Space Template »), **activation des IAM apps**. Ces champs sont la cible de l'export vers SAP.

## 5. Convention de nommage (diapos 16 et 17) – « règles à définir »
| Préfixe | Fonction |
|---|---|
| ZU_* | Sans restriction (starter) |
| ZM_* | Maître |
| ZD_* | Dérivé |
| ZS_* | Système / config / admin |
| ZR_* | Lecture seule |
Suffixes : pays, code société, organisation… Exemple : SAP_BR_PURCHASER → maître ZM_BR_PURCHASER → dérivés ZD_BR_PURCHASER_P100, ZD_BR_PURCHASER_FR, ZD_BR_PURCHASER_1000.
Référence SAP (« S4H_Accelerator – Naming Convention for Business Roles, Spaces and Pages ») : nom positionnel (type de rôle, produit, système cible, spécification organisationnelle, ligne métier, description, 2ᵉ spécification organisationnelle).
→ **Appliqué dans le prototype** : un rôle proposé naît `ZU_BR_<zone>` (ou `ZR_` si tous ses catalogues sont en lecture seule, `ZS_` s'il vient d'un template d'administration / configuration) ; décliné, il devient `ZM_` et ses dérivés `ZD_…_<org>`. La partie après le préfixe reste à fixer avec l'utilisateur.
Effet constaté sur la démonstration : 8 des 28 rôles proposés ne contiennent que des catalogues en lecture seule et deviennent des `ZR_`, ce qui sert directement le moindre privilège.

## 6. Maître / dérivés et catégories d'accès (diapos 17 à 19)
- Le dérivé hérite du maître ; il porte les autorisations propres à une structure organisationnelle (division, société, domaine d'activité).
- Attributs SAP d'un rôle à reprendre dans le modèle : « Est un rôle utilisateur principal » (maître), « Hériter espaces dans rôles utilisateurs dérivés », ID du rôle principal, ID du modèle d'origine.
- **Catégories d'accès au niveau du rôle**, pour chacun des trois niveaux (Écriture-Lecture-Aide à la saisie, Lecture-Aide à la saisie, Aide à la saisie) : **Unrestricted / Restricted / No Access**. C'est la base du réglage des restrictions. → À ajouter au modèle de rôle (trois attributs), avant les valeurs de restriction.

## 7. Scope items (diapo 14)
Exemple de périmètre type : 95+ scope items répartis en 9 lignes métier (Finance 15, Sales 14, Procurement 12, Projects & PMO 5, Manufacturing 18, Warehouse & Logistics 12, Quality 8, Maintenance 3, Compliance & Analytics 8). Peut servir de référentiel de regroupement par ligne métier.

## 8. Méthode SAP Activate (diapo 21)
La gestion des identités et des accès apparaît en Exploration (conception, ateliers Fit-to-Standard), en Réalisation (dans le système cible) et en Exploitation (cycles de mise à jour, activation d'un nouveau périmètre). → L'outil sert d'abord en Exploration, puis à chaque release et à chaque extension de périmètre.

## Actions pour le prototype
1. Afficher la catégorie de prix **de chaque rôle** proposé (libellés Étendue / Central / Self-Service / Développeur).
2. Pondération FUE par défaut : ajouter **Développeur 2** (vérifier quelle catégorie de catalogue y correspond : « Development Support » ?).
3. Ajouter au rôle les catégories d'accès Write / Read / Value Help (Unrestricted / Restricted / No Access).
4. Ne jamais proposer l'affectation directe d'un template SAP_BR_*.
5. Valider avec l'utilisateur la partie de l'ID après le préfixe et les suffixes organisationnels.
