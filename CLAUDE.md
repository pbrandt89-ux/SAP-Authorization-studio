# Authorization Design Studio – instructions pour Claude Code

Application web d'aide à la conception des autorisations **SAP S/4HANA Cloud Public Edition**, pour un cabinet de conseil qui gère plusieurs clients. Langue de travail : **français** (interface, commentaires, documentation). Les données SAP (codes, libellés) restent en anglais.

## PRIORITÉ ABSOLUE (recadrage du 08/12/2026)

> L'application doit **PROPOSER des rôles métiers (business roles) selon les profils (personas) et selon les templates SAP** (Business Role Templates SAP_BR_*).

Tout le reste (affectation des utilisateurs, déploiement, launchpad, licences, SoD, visualisation) est secondaire et ne doit avancer que s'il sert cette proposition. En cas de doute sur une priorité, demander.

### Entrée : les personas (décidé le 08/12/2026)
Les personas sont fournis par **import d'un fichier Excel** ou d'une **liste simple dans un fichier texte**, depuis l'application web.
Format proposé (à valider avec l'utilisateur avant de figer) :
- **Excel** : une ligne par persona. Colonnes : `Persona` (obligatoire), `Description` (facultatif), `Template` (facultatif, un ou plusieurs ID SAP_BR_* séparés par `,`), `Country` (facultatif, code ISO).
- **Texte** : une ligne par persona, `Persona` seul, ou `Persona;Template[,Template]` .
- Sans template fourni, l'outil **propose** le ou les templates les plus proches (rapprochement du libellé du persona avec les noms de templates, puis IA en option) ; le consultant valide avant toute proposition de rôles. Un persona non rapproché est signalé, jamais ignoré en silence.

### Sortie : livrables par persona (décidé le 08/12/2026)
1. **La liste des rôles métiers proposés, avec les catalogues qu'ils contiennent.**
2. **Le niveau de licence obtenu** (pour le persona et pour chaque rôle).
3. **L'analyse des catalogues qui font monter le niveau de licence** (catalogues « déclencheurs » : lesquels, dans quel rôle, et l'alternative moins chère si elle existe).
4. **L'analyse SoD (séparation des tâches)**, **uniquement si des règles SoD ont été importées** ; sans règles, l'outil l'indique clairement au lieu d'afficher « aucun conflit ».
   - Conflits **à l'intérieur d'un rôle** (le rôle lui-même porte les deux fonctions incompatibles) et conflits **entre rôles d'un même persona**.
   - Pour chaque conflit : règle, criticité, les deux catalogues (ou apps) en cause, les rôles qui les portent.
   - Remède proposé : **découpage** du rôle ou retrait du catalogue en cause, jamais une fusion.

### Entrée : les règles SoD (import, comme les personas)
Format proposé (à valider) : Excel, une ligne par règle. Colonnes `Rule ID`, `Description`, `Risk Level` (Low / Medium / High / Critical), puis le couple en conflit au niveau **catalogue** (`Business Catalog A`, `Business Catalog B`) ou **app** (`IAM App A`, `IAM App B`). Une règle au niveau app est évaluée via les catalogues qui contiennent l'app. Les 3 règles de `scripts/seed-demo.js` sont des exemples fictifs.
Plus tard : export pour recréer les rôles dans SAP (Maintain Business Roles), déclinaison maître / dérivés.

## Reprise de la version Copilot (11/12/2026)
Une version antérieure (« IAM Role Engineering Studio », Copilot, V0.5.0 corrected) est conservée **en référence**, pas comme base de code :
- `reference/copilot-v0.5.0/` : code navigateur et tests (tous verts), fixtures SAP (`BusinessRole_B6Z.xml` = export XML SAP de référence, AppList, registre de rôles). Ne pas l'exécuter en production ni le modifier : on **porte** les modules utiles dans CAP, avec leurs tests.
- `docs/copilot/` : exigences FR-001 à FR-035, décisions DEC-001 à DEC-015, backlog BL-001 à BL-020, dossier de conception.
- `docs/reprise-copilot.md` : ce qu'on prend, ce qu'on laisse, ce qu'on arbitre, et l'ordre de reprise.
Vocabulaire commun : **profil métier = persona** (Business Profile chez Copilot). License Driver = catalogue déclencheur.

**Ordre de travail validé par l'analyse** : (1) import des personas et rapprochement avec les templates ; (2) moteur de proposition avec deux granularités au choix (par palier de prix Core / Advanced / Add-on comme Copilot, ou par zone fonctionnelle × palier), stratégie Maître + dérivés ou Standalone, variante Add-on dédiée, License Drivers, analyse SoD ; (3) export XML SAP porté de `reference/copilot-v0.5.0/src/xml-export.js` avec contrôle des ID contre un registre importé ; (4) circuit de validation fonctionnelle puis IAM (`validation-workflow.js`) persisté avec piste d'audit.

## Principes non négociables
1. **Moindre privilège** : uniquement les accès nécessaires.
2. **Granularité** : plusieurs petits rôles plutôt qu'un gros rôle fourre-tout.
3. **Jamais de fusion de rôles** (ni par le code, ni par l'IA). Un besoin commun à plusieurs personas = **le même rôle partagé** entre personas (relation persona ↔ rôle N:N). L'IA peut proposer des **découpages**, jamais des fusions.
4. **Traçabilité** : chaque rôle proposé garde ses sources (template, catalogues, motif de chaque retrait).
5. **Sources fiables uniquement** : données structurées SAP + décisions du consultant. Les BPMN Signavio ont été **abandonnés** (risque de propager des erreurs).
6. **L'IA propose et explique, le consultant décide.**

## Vocabulaire
- **Dossier client** : un client du cabinet (pas une société de la structure organisationnelle). Chaque dossier a ses environnements **DEV / TEST / PROD**. Cible : 1 dossier = 1 tenant (multitenancy CAP), donc pas de colonne « dossier » dans les tables.
- **Persona / profil** : population métier (ex. comptable fournisseurs). Un persona combine des rôles granulaires.
  **Un persona est un regroupement HORS SAP** (décidé le 11/12/2026) : c'est un lien facilitateur entre la matrice utilisateurs (utilisateur → persona) et l'affectation des rôles (persona → rôles proposés). Il n'existe pas dans SAP et **n'est jamais exporté** : seuls les rôles métiers Z* sont créés dans SAP, et l'affectation utilisateur → rôle se déduit des personas.
- **Types de rôles** : Simple (standalone), Maître (leading : définit catalogues / apps), Dérivé (hérite des catalogues du maître, ne fait varier que les restrictions selon la structure organisationnelle), Administrateur / Expert, Key User.
- **App** (ce que voit l'utilisateur, ID Fiori / code transaction) ≠ **IAM App** (variante d'autorisation portée par les catalogues, ex. F0842A_TRAN = gérer, F0842A_08_TRAN = afficher).

## Stack
- SAP CAP Node.js (`@sap/cds` 9), SQLite en local, **SAP HANA Cloud sur SAP BTP** en cible. Multitenancy (`@sap/cds-mtxs`) après le POC : ne jamais écrire de requête qui croise des dossiers.
- IA cible : SAP AI Core / Generative AI Hub ; le contexte envoyé à l'IA est limité au dossier en cours.
- Front actuel : une page HTML/JS simple (`app/index.html`) ; cible Fiori Elements / UI5.

## Commandes
```bash
npm install
node scripts/import.js --reset --dir <dossier d'exports> --release 2608 --scope "<scope>.pdf" --env DEV --dossier WAGA
node scripts/seed-demo.js      # données FICTIVES : usage du scoping, 3 profils, maître/dérivés, 5 utilisateurs, 3 règles SoD
npm start                      # http://localhost:4004/personas.html (priorité) et /index.html
npm test                       # node --test (19 tests, dont 1 qui nécessite import + seed-demo)
node scripts/export-static.js  # version statique de l'interface dans dist/
```
`scripts/import.js` est un outil de développement : **en cible, les imports se font dans l'application web** (dépôt de fichiers, reconnaissance par en-têtes, aperçu, validation, historique).

## Arborescence
- `db/library.cds` : bibliothèque SAP partagée par release (templates, catalogues, apps / IAM apps, restrictions, scope items, catégories de prix, règles SoD).
- `db/dossier.cds` : données d'un dossier (paramètres, environnements, scoping qualifié, profils, rôles, restrictions, utilisateurs, état par système).
- `srv/services.cds` : `LibraryService` (lecture), `DesignService`, `AnalysisService`, `PersonaService`.
- `srv/analysis-service.js` : recherche, graphe, licences FUE + SoD, options de catalogue pour une app, **proposition de profils / rôles** (`proposeProfiles`, `applyProposal`) — point de départ du moteur prioritaire.
- `srv/persona-service.js` (`/personas`) et `srv/lib/persona-engine.js` (fonctions pures) : moteur personas, voir plus bas. Page `app/personas.html`.
- `db/data/` : catégories de prix SAP et pondérations FUE par défaut (chargées au déploiement).
- `exemples/` : fichiers d'exemple **fictifs** (personas .xlsx / .txt, règles SoD). `samples/` est ignoré par git : c'est là que restent les exports réels du client.
- `scripts/` : import, démo, export statique, `local-api.js` (réimplémentation navigateur pour la version statique).
- `docs/` : cadrage et analyses (lire `docs/cadrage.md`, `docs/analyse-extractions-iam.md`, `docs/gouvernance-iam-apports.md` et `docs/reprise-copilot.md` avant de modifier le modèle).
- `reference/copilot-v0.5.0/` : version Copilot en lecture seule (voir plus haut).

## Données sources (exports SAP, **en anglais obligatoirement**)
Reconnus par leurs en-têtes, jamais par le nom de fichier. Clés = ID, jamais les libellés (libellés non uniques).
| Fichier | En-têtes clés | Entités |
|---|---|---|
| Business Role Templates (CSV `;`) | Name, ID, Changed On, Different from Business Roles, Business Roles, Launchpad Space ID | RoleTemplates (+ attributs propres au tenant) |
| Business Role Templates – Business Catalogs | Business Role Template ID, Business Catalog ID, Business Catalog Component | TemplateCatalogs, composant du catalogue |
| Business Catalogs | Business Catalog ID, Read Only, Status, Deprecation Release, Supports IAM Apps, Price Category | BusinessCatalogs |
| Business Catalogs – IAM Apps | Business Catalog ID, IAM App ID, Transaction Code, App Category, App Type, Business Catalog Price Category | Apps, IamApps, CatalogApps |
| Business Catalogs – Restrictions | Business Catalog ID, Restriction Type ID, Restriction Field, Write, Read, Value Help | RestrictionTypes, CatalogRestrictions |
| Business Catalogs – Scope Items | Business Catalog ID, Scope Item ID | ScopeItems, ScopeItemCatalogs |
| Business Role Templates – IAM Apps | template, catalogue, IAM App ID | contrôle de cohérence uniquement |
| My Selected Scope (PDF, Manage Your Solution) | « libellé (ID) » par domaine ; pays, langues | DossierScopeItems |

Attention : certaines colonnes sont **propres au tenant du client** et non au standard SAP (nombre de rôles générés par template, « Different from Business Roles », catalogues client hors `SAP_*`, scoping). À terme elles doivent être stockées côté dossier / environnement, pas dans la bibliothèque partagée (à faire).

Volumes de référence (release 2608, à confirmer) : 141 templates, 1 377 catalogues (304 en lecture seule, 9 obsolètes), 6 752 IAM apps, 351 types de restriction, 409 scope items.

## Moteur personas (porté du prototype du 08/12/2026 le 11/12/2026)
- Page `app/personas.html`, service `PersonaService` (`/personas`, `srv/persona-service.js`), logique pure dans `srv/lib/persona-engine.js`, tests `test/personas.test.js`.
- Modèle : un persona est un `BusinessProfiles` avec `isPersona = true` (+ pays, fichier source) ; `PersonaTemplates` (FILE / SUGGESTED / MANUAL ; PROPOSED / VALIDATED / REJECTED), `PersonaRemovedCatalogs` (motif de chaque retrait), `BusinessRoles.proposed` (rôle régénérable), `RoleCatalogs.sourceTemplates`, `SodRules.level` + `iamAppA/B`. Persona ↔ utilisateurs : `UserProfiles` ; persona ↔ rôles : `ProfileRoles` (N:N). Rien de tout cela n'est exporté vers SAP, sauf les rôles.
- Par persona : union des catalogues des templates validés → épuration → `splitCatalogs` (même découpage que `applyProposal`) → réutilisation de tout rôle existant au contenu identique, y compris un maître ZM_ (partage, décidé le 11/12/2026), sinon création d'un rôle nommé `prefixOf` + `roleIdOf` : `ZU_BR_<zone>_<ADV|STD>`, `ZR_` si tous les catalogues sont en lecture seule, `ZS_` si tous les templates sources sont des templates d'administration.
- L'import des personas remplace les personas existants (et les rôles proposés devenus orphelins) ; « Proposer » régénère les liens persona → rôles.
- Scoping non qualifié (aucun « USED ») : pas de filtre de scoping, signalé dans la page.
- Déclencheurs de licence : catalogues de la catégorie la plus haute du persona (aucun au palier le plus bas) ; alternative = catalogue d'un palier inférieur, non obsolète, compté dans le total FUE, portant les mêmes IAM apps.
- Rapprochement persona → template par lexique français → anglais (`LEXICON`) ; IA en option plus tard.
- À faire : import de la matrice utilisateurs (utilisateur → persona) et déduction de l'affectation utilisateur → rôle ; règles SoD à déplacer côté dossier ; page personas absente de la version statique.

## Moteur de proposition par scoping (`proposeProfiles` / `applyProposal`)
1. Périmètre = catalogues des scope items qualifiés « USED » + catalogues sans scope item (transverses).
2. Templates candidats filtrés par pays (suffixe ISO `_FR`, `_US`…), score = part des catalogues du template dans le périmètre.
3. Épuration : retrait des catalogues liés seulement à des scope items non utilisés et des catalogues obsolètes, avec motif.
4. Découpage : zone = composant SAP sur 2 niveaux (FI-AP, MM-PUR, LO-MD…) × palier de prix (Advanced isolé) ; modules transverses (CA, CMD, CORE, A4C, BC) regroupés ; zones d'un seul catalogue regroupées en « divers » du module.
5. Partage : un rôle au contenu identique déjà existant est réutilisé (jamais de fusion).
6. Nommage (convention de la présentation de gouvernance, `docs/gouvernance-iam-apports.md`) : **ZU_** sans restriction, **ZM_** maître, **ZD_** dérivé, **ZS_** système / config / admin, **ZR_** lecture seule ; suffixes pays / société / organisation. Le prototype produit `ZU_BR_<zone>_<ADV|STD>` (ou `ZR_` si tous les catalogues sont en lecture seule, `ZS_` pour un template d'administration) ; la partie après le préfixe reste à valider.
Constats utiles : presque tous les templates contiennent un catalogue Advanced (tout utilisateur devient « Advanced ») ; un template standard peut contenir un conflit SoD à lui seul.

## Règles issues de la présentation de gouvernance (11/12/2026)
- Les templates SAP_BR_* **ne s'affectent jamais** aux utilisateurs : ce sont des références pour créer les rôles Z*.
- Chaque rôle a une **catégorie de prix** (la plus haute de ses catalogues), affichée avec les libellés SAP : Étendue (Advanced), Central (Core), Self-Service, Développeur.
- FUE : Étendue 1:1, Central 1:5, Self-Service 1:30, **Développeur 2:1** ; Digital Access hors FUE.
- Un rôle porte des **catégories d'accès** pour Écriture / Lecture / Aide à la saisie : Unrestricted / Restricted / No Access (à ajouter au modèle).
- Les cinq piliers de gouvernance (licences, SoD, conformité-audit, cycle de vie, standardisation) cadrent la feuille de route ; seuls licences, SoD et traçabilité concernent la priorité actuelle.

## Décisions et points ouverts
Décisions D1–D19 détaillées dans `docs/cadrage.md` (index de la documentation : `docs/README.md`). Points ouverts principaux :
- format exact des fichiers de personas et de règles SoD ;
- règle de découpage des rôles ; partie de l'ID après le préfixe ZU_ / ZM_ / ZD_ / ZS_ / ZR_ ;
- release réelle du tenant pilote (2608 probable) ;
- pondération FUE du contrat pilote (défaut 1 / 0,2 / 1/30) ; modèle PUPM (second client) ;
- interprétation « catalogue sans scope item = transverse ».

## Conventions
- Petites fonctions pures testables pour la logique de proposition ; tests `node --test` dans `test/`.
- Toute donnée inventée (démo) est marquée comme fictive dans l'interface.
- Ne jamais commiter de données client réelles (exports, PDF de scoping) : elles restent hors du dépôt.
