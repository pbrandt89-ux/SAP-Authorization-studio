# Analyse des extractions IAM Information System et du scoping

_Version 0.7 – 08/12/2026 – Nouvel export complet en anglais (templates, catalogues, apps) + restrictions et scope items du 03/12 + scoping Manage Your Solution (PDF, dossier pilote WAGA). Décisions : exports en anglais obligatoires ; BPMN retirés des sources._

## Prérequis d'import (décision du 03/12/2026)
**Tous les exports doivent être réalisés avec la langue de connexion EN** dans le système SAP. L'outil n'accepte qu'un seul jeu d'en-têtes (anglais) ; un fichier dont les en-têtes ne sont pas reconnus est rejeté avec un message explicite (« Exportez ce fichier en anglais »).
- Pas de mapping FR / EN à maintenir, import plus simple et plus fiable.
- Libellés SAP stockés en anglais (pas de trous de traduction).
- La langue de l'interface de l'outil reste un sujet distinct (point ouvert n° 18).
- Fait le 08/12/2026 : tous les exports « templates » sont désormais reçus en anglais.

## Inventaire des fichiers
| Fichier | Langue reçue | Lignes | Contenu (relation) | Entité(s) CDS alimentée(s) |
|---------|--------------|--------|--------------------|-----------------------------|
| Business Catalogs – IAM Apps | EN | 8 414 (export du 08/12) | Catalogue → App IAM (+ catégorie de prix, code transaction, catégorie et type d'app) | BusinessCatalogs, Apps, IamApps, CatalogApps |
| Business Catalogs – Restrictions | EN | 16 445 | Catalogue → Type de restriction → Champ, avec indicateurs Écriture / Lecture / Aide à la saisie | RestrictionTypes, CatalogRestrictions |
| Business Catalogs – Scope Items | EN | 2 713 | Catalogue → Scope item (+ catégorie de prix) | ScopeItems, ScopeItemCatalogs |
| Business Role Templates (CSV) | EN | 141 | Liste des templates : date de modification SAP, écart avec les rôles générés, nombre de rôles générés, space | RoleTemplates |
| Business Catalogs | EN | 1 377 | Liste des catalogues : catégorie de prix, lecture seule, statut (obsolète), release d'obsolescence, support des apps IAM | BusinessCatalogs |
| Business Role Templates – Business Catalogs | EN | 2 249 | Template SAP_BR_* → Catalogue, avec le **composant d'application** du catalogue | RoleTemplates, TemplateCatalogs, BusinessCatalogs.component |
| Business Role Templates – IAM Apps | EN | 14 053 | Template → Catalogue → App IAM | Contrôle de cohérence uniquement (redondant, 100 % cohérent) |
| My Selected Scope (Manage Your Solution) | EN | PDF 7 pages | Scope items sélectionnés et activés, par domaine ; en-tête : workspace, pays, langues, date | DossierScopeItems, Environments (pays, langues) |

## Volumétrie du référentiel
- **141** templates de rôles SAP (SAP_BR_*), 2 249 liens template → catalogue. Médiane : 10 catalogues par template ; maximum : 284 (SAP_BR_BPC_EXPERT).
- **1 377** catalogues fonctionnels, dont 304 en lecture seule, 9 obsolètes et 1 créé par le client.
- **6 752** apps IAM (variantes d'autorisation), pour 6 240 codes transaction / ID d'app.
- **351** types de restriction, **945** catalogues portant des restrictions.
- **409** scope items liés à 899 catalogues.

## Clés et mapping
| Entité | Clé | Colonnes source |
|--------|-----|-----------------|
| RoleTemplate | Business Role Template ID | + libellé |
| BusinessCatalog | Business Catalog ID | + libellé, Business Catalog Price Category |
| IamApp | IAM App ID | + Application, Transaction Code, App Category, App Type |
| RestrictionType | Restriction Type ID | + libellé |
| CatalogRestriction | (Business Catalog ID, Restriction Type ID, Restriction Field) | Write, Read, Value Help (0/1) |
| ScopeItem | Scope Item ID | + libellé |
| DossierScopeItem | (Environnement, Scope Item ID) | + domaine(s) du PDF, statut d'usage |

Les noms exacts des colonnes anglaises des deux fichiers « templates » seront confirmés à réception des exports EN (l'import attend `Business Role Template ID` / `Business Role Template`).

**Règle d'import : toujours utiliser les ID comme clés, jamais les libellés.**
- 24 libellés de catalogues correspondent à plusieurs ID.
- 64 libellés de scope items correspondent à plusieurs ID (ex. « Asset Accounting » = J62 et O62).

## Constats sur le référentiel IAM

### C1 – App ≠ App IAM (variante d'autorisation)
Un même code transaction / ID d'app Fiori peut avoir plusieurs **variantes d'autorisation** (ex. F1338 → F1338_TRAN et F1338_03_TRAN, cette dernière en affichage seul ; F0842A → gérer, afficher, afficher les documents de modification). 310 codes sont dans ce cas.
→ Le modèle distingue **App** (ce que voit l'utilisateur, ce qu'on place sur le launchpad) et **IamApp** (variante d'autorisation portée par les catalogues). La conception par les apps recommande un catalogue **par variante** (implémenté dans le squelette).

### C2 – Une app est souvent dans plusieurs catalogues
898 apps IAM appartiennent à plusieurs catalogues (jusqu'à 92 pour SP01_SIMPLE_TRAN).
→ Confirme l'intérêt de la conception par les apps : choisir le catalogue le plus restreint et le moins cher, en affichant les effets de bord.

### C3 – Six catégories de prix, pas trois
Valeurs rencontrées : Advanced, Core, Self Service, **Individual Pricing (Add on)**, **Development Support**, **Test**. La catégorie est unique par catalogue (pas de conflit entre fichiers).
→ Traitement dans le calcul de licence : voir `modele-licences.md`.

### C4 – Catalogues sans scope item
470 catalogues n'ont aucun scope item, dont 454 font partie de templates (surtout SAP_CA_*, SAP_CORE_*, configuration et fonctions transverses).
→ Un catalogue sans scope item est **indépendant du scoping** (toujours disponible), à distinguer d'un catalogue lié à un scope item non utilisé. **Interprétation à confirmer** (appliquée dans le squelette).

### C5 – 39 catalogues hors de tout template
Ils ne sont utilisables que dans des rôles créés librement.

### C6 – Types de restriction multi-champs
Un type de restriction regroupe 1 à 5 champs (187 types ont plusieurs champs). Les niveaux d'accès se combinent : Lecture seule, Écriture + Lecture, Aide à la saisie seule, etc.
→ RoleRestriction se définit au niveau (type de restriction, champ, niveau d'accès), avec l'héritage maître → dérivé sur ces valeurs.

### C7 – Langue des exports (résolu)
Les exports reçus mélangeaient anglais et français, avec des libellés français vides (359 apps, 9 templates, 5 catalogues) faute de traduction.
→ **Résolu par le prérequis « exports en EN »** : un seul jeu d'en-têtes, libellés anglais complets.

### C8 – Fichier redondant
« Templates – IAM Apps » se déduit exactement de « Templates – Catalogues » + « Catalogues – IAM Apps » (100 % cohérent, contrôlé à l'import).
→ Conservé comme **contrôle de cohérence** à l'import, pas comme source.

### C9 – Qualité des données
Aucune ligne vide sur les clés ; 2 doublons dans « Templates – Catalogues », dédoublonnés à l'import. 1 catalogue présent dans « Restrictions » mais absent de « IAM Apps ».

### C10 – Release non tracée (release probable : 2608)
Les exports ne contiennent pas la version SAP.
→ À l'import, l'utilisateur **saisit la release** (paramètre obligatoire `--release`). Les catalogues déjà marqués obsolètes « en 2608 » et les dates de modification jusqu'au 20/11/2026 indiquent un tenant en **2608** (utilisé désormais), **à confirmer**.

### C11 – Les templates SAP rendent tout le monde « Advanced »
Les templates SAP contiennent presque tous au moins un catalogue Advanced. Un profil construit directement depuis un template coûte donc 1 FUE par utilisateur, même pour un usage marginal.
→ Argument fort pour le découpage granulaire et l'isolement des catalogues Advanced (implémenté dans la proposition de rôles).

### C12 – Conflit SoD dans un template standard
Avec les règles SoD d'exemple, le template SAP_BR_AP_ACCOUNTANT contient à lui seul le couple « saisir la facture fournisseur / exécuter les paiements ».
→ Le contrôle SoD doit s'appliquer dès la conception du rôle, pas seulement à l'affectation.

## Apports de l'export du 08/12/2026

### C13 – Templates provisionnés et templates modifiés par SAP
- Colonne « Business Roles » : **136 templates sur 141 ont généré au moins un rôle** sur le tenant ; 5 n'en ont pas (Oman, Slovénie, Vietnam, et les deux rôles de santé au travail), ce qui est cohérent avec les pays du scoping (CA, FR, US). SAP_BR_ADMINISTRATOR a généré 5 rôles, SAP_BR_CENTRAL_PURCHASER 2.
- Colonne « Different from Business Roles » : **59 templates ont été modifiés par SAP depuis la génération des rôles du tenant**. C'est la donnée attendue pour le suivi des releases : l'outil peut lister les rôles à réaligner sans comparer deux exports.
→ Stocké dans RoleTemplates (businessRoleCount, differsFromRoles, changedOn) et affiché dans les propositions de profils.

### C14 – Catalogues en lecture seule
304 catalogues sont en lecture seule (215 Self Service, 43 Core, 23 Advanced…).
→ Critère de moindre privilège : à prix égal, la conception par les apps recommande le catalogue en lecture seule.

### C15 – Catalogues obsolètes
9 catalogues ont le statut « Deprecated » (release 2508, 2605 ou 2608), dont 1 présent dans un template.
→ Un catalogue obsolète est exclu des propositions (motif affiché) et classé en dernier dans les options d'une app. L'export ne donne pas de catalogue successeur : à compléter si une source existe.

### C16 – Composant d'application SAP
Chaque catalogue a un composant (ex. FI-AP-AP, MM-PUR-GF, LO-MD-BP) dans l'export « Templates – Catalogues ».
→ Le découpage des rôles proposés utilise désormais le composant sur deux niveaux (FI-AP, MM-PUR, LO-MD…) au lieu d'une déduction depuis l'ID. Résultat sur la démonstration : 28 rôles pour 3 profils au lieu de 37.

### C17 – Catalogue créé par le client
ZBC_PR_MASSCREATION figure dans la liste des catalogues, sans app associée.
→ Les catalogues hors SAP_* sont marqués « catalogue client ».

### C18 – Écart entre exports
Par rapport aux exports du 03/12 : 1 template nouveau (SAP_BR_BILLING_CLERK_SI), 3 liens template → catalogue ajoutés, aucune catégorie de prix modifiée. Les fichiers « Restrictions » et « Scope Items » du 03/12 restent utilisés ; un export simultané de tous les fichiers est préférable.

## Analyse du scoping – dossier pilote WAGA (DEV)
En-tête du PDF : workspace « WAGA - DEV - Dev », secteur privé, date 20/11/2026, **pays : Canada, France, USA**, langues : anglais, français. Contrat de licence : **FUE**.

### S1 – Volumétrie
- **247 scope items uniques**, répartis dans 17 domaines (Finance, Sales, Manufacturing, Sourcing and Procurement, Supply Chain…). Plusieurs scope items apparaissent dans plusieurs domaines (ex. 6GD dans 9 domaines).
- Correction : la première analyse en comptait 243. L'extraction texte utilisée alors perdait la dernière ligne de certaines pages (BFH, 2QY, 1E1, 1MC). L'import du squelette les retrouve.
- **Le domaine est une donnée utile** (regroupement à l'écran, qualification d'usage par domaine) : il est conservé avec chaque scope item.

### S2 – Couverture du référentiel
- **171 scope items** du scoping ont des catalogues dédiés dans « Business Catalogs – Scope Items » ; **76 n'en ont pas** (ex. 1EG, 22Z, 2FM, BGC). Ils s'appuient sur des catalogues d'autres scope items ou transverses et n'ont pas d'effet direct sur les propositions.
- Les scope items du dossier couvrent la quasi-totalité des catalogues liés à un scope item (887 sur 899 lors de la première analyse).
- **121 templates sur 140** contiennent au moins un catalogue du scoping.

### S3 – Conséquence : le scoping filtre peu
Le scoping activé est une borne haute (« ce qui est possible »), pas la description de l'activité réelle.
→ **Qualification de l'usage** des scope items par dossier (décision D15). Exemple de démonstration : Finance + Sourcing and Procurement qualifiés « utilisés » → 103 scope items utilisés, 419 catalogues dans le périmètre, 51 templates candidats.

### S4 – Pays et variantes locales
Le scoping déclare 3 pays (CA, FR, US). Certains templates sont spécifiques à un pays (suffixe ISO : SAP_BR_AP_ACCOUNTANT_FR, SAP_BR_AP_MANAGER_CA…).
→ Les pays du dossier filtrent les templates locaux proposés (implémenté).

### S5 – Format PDF
Extraction par motif « libellé (ID) ». Une ligne est altérée dans le rendu texte (« Oihl Ct Billi (1MC) » = Omnichannel Convergent Billing) ; le parseur du squelette la lit correctement.
→ Import du PDF accepté ; un export Excel de Manage Your Solution sera préféré s'il existe.

## Qualification de l'usage des scope items (décision D15)
| Statut | Signification | Effet dans l'outil |
|--------|---------------|--------------------|
| Activé (par défaut) | Présent dans le scoping, usage non confirmé | Visible, n'alimente pas la proposition de profils |
| Utilisé | Usage confirmé par le métier | Alimente la proposition de profils et de rôles |
| Non utilisé | Activé mais pas exploité | Exclu des propositions ; tout rôle qui en dépend est signalé |
| À confirmer | Doute | Liste de questions pour l'atelier |

- Qualification par **domaine** puis par scope item (action `setDomainUsage` dans le squelette).
- L'IA peut pré-qualifier à partir des réponses d'atelier ou d'une description de l'activité du client ; le consultant valide.

## BPMN Signavio : retirés des sources (décision D17 du 07/12/2026)
Les BPMN publics des process accelerators ne sont **pas** utilisés : leur interprétation risquait de propager des erreurs. La proposition de profils et de rôles repose uniquement sur des données structurées : scoping qualifié, liens catalogue ↔ scope item et templates SAP.

## Encore manquant
- Confirmation de la release du tenant WAGA (2608 probable).
- Rôles **existants** du client (rôles métier, catalogues affectés, restrictions et valeurs) et **utilisateurs / affectations** : nécessaires pour l'état réel par système, le module Assign et la reprise de l'existant.
- Spaces / pages standard SAP par template.
- Scoping des autres systèmes (TEST, PROD) si différent du DEV.
- Les mêmes exports pour le second client (PUPM).
