# Authorization Design Studio – Cadrage (synthèse au 08/12/2026)

Copie de travail du dossier de conception tenu dans le projet claude.ai « Authorization Design Studio » (cadrage v0.8, licences v0.3, visualisation v0.3, analyse des extractions v0.7). **Recadrage du 08/12/2026 : la priorité absolue est la proposition de rôles métiers par persona à partir des templates SAP** (voir `CLAUDE.md`).

## Décisions actées
| # | Sujet | Décision |
|---|-------|----------|
| D1 | Livrable | POC, puis développement réel |
| D2 | Stack cible | SAP BTP + SAP HANA Cloud (CAP Node.js) |
| D3 | Données de référence SAP | Exports Excel de l'app IAM Information System (phase 1) |
| D4 | Intégration S/4 Public Cloud | Phase 1 : export de fichiers à importer dans SAP. Cible : API (IAM Business Role, Business User, SCIM) |
| D5 | Point de départ du design | Les Business Role Templates SAP (SAP_BR_*) |
| D6 | Source du scoping | Manage Your Solution |
| D7 | ~~BPMN Signavio~~ | Annulée (voir D17) |
| D8 | Principe | Moindre privilège : petits rôles ciblés |
| D9 | Fusion | Aucune fusion de rôles, ni par l'outil ni par l'IA |
| D10 | Rôle ↔ profil | N:N : un rôle peut servir plusieurs profils |
| D11 | Multi-dossiers | Un dossier par client du cabinet, cloisonné, avec DEV / TEST / PROD |
| D12 | Accès client | À terme, l'administrateur des autorisations du client accède à son dossier → multitenant (1 dossier = 1 tenant) |
| D13 | Launchpad | Module optionnel Spaces & Pages, dans les deux sens (rôle → launchpad, apps → rôle) |
| D14 | Langue des exports | Exports SAP en anglais obligatoires |
| D15 | Scoping | Borne haute ; chaque scope item qualifié par dossier : ACTIVATED / USED / NOT_USED / TO_CONFIRM ; seuls les USED alimentent les propositions |
| D16 | Licences | Modèle par dossier : FUE (pilote) ou PUPM (second client) |
| D17 | BPMN | Retirés des sources |
| D18 | Imports | Faits dans l'application web (dépôt de fichiers par type d'objet / dossier), pas par script |
| D19 | Priorité | Proposer des rôles métiers par persona à partir des templates SAP |

## Rôles applicatifs de l'outil (cible)
Administrateur cabinet · Consultant · Responsable dossier · Administrateur autorisations client (consultation et validation) · Auditeur (lecture seule).

## Modèle de données cible (domaines)
- **Portail cabinet** : dossiers clients, membres.
- **Dossier** : paramètres (modèle de licence), environnements (DEV / TEST / PROD, release, pays).
- **Bibliothèque partagée par release** : templates, catalogues (prix FUE, type PUPM, lecture seule, statut, composant), apps et IAM apps, restrictions, scope items, launchpad standard, règles de licences, règles SoD.
- **Scoping du dossier** : scope items, domaines, statut d'usage.
- **Design** : structure organisationnelle, profils / personas, rôles (type, maître, origine), catalogues de rôle, restrictions, profil ↔ rôle (N:N).
- **Design UX** : spaces, pages, sections, tuiles, apps demandées.
- **Assign** : utilisateurs, affectations, état par environnement, lots de déploiement.
- **Optimize** : licences (FUE / PUPM, catalogue déclencheur, simulation), SoD (règles, conflits, mesures compensatoires).
- **Traçabilité** : validations, journal des modifications.

## Règles métier clés
- Un rôle dérivé n'a pas de catalogues propres : il hérite de ceux de son maître ; seules les valeurs de restriction (structure organisationnelle) varient. Une modification du maître se propage aux dérivés.
- Un rôle garde le lien vers son template d'origine ; l'écart (catalogues ajoutés / retirés) est affiché.
- Un catalogue sans scope item est transverse (toujours disponible) — interprétation à confirmer.
- Catalogues obsolètes : exclus des propositions, motif affiché.
- À chaque release SAP : templates modifiés (« Different from Business Roles ») et catalogues obsolètes signalent les rôles à réaligner.
- Licence d'un utilisateur = catégorie la plus haute de ses catalogues (FUE). En PUPM, combinaison de types (ex. Finance Base + SCM Base = Combo Base) via un moteur de règles paramétrable.
- Le launchpad n'accorde aucun droit : l'accès vient des catalogues.

## Licences
- FUE : pondérations par défaut Advanced 1, Core 1/5, Self Service 1/30 (à confirmer par contrat). Add-on, Development Support et Test hors total, affichés à part.
- PUPM : types Self-Service, Operational, Developer, Finance Base / Premium, SCM Base / Premium, Combo Base… ; correspondance catalogue → type à trouver (export du second client).

## Visualisation (secondaire)
Schéma en colonnes Profils → Rôles → Catalogues → Apps par système (non déployé en pointillés), recherche multi-objets avec étiquettes, isolation du chemin au clic, comparaison entre systèmes / dans le temps / avec le standard SAP. Prototype dans `app/index.html`.

## Points ouverts
1. Source des personas (description libre, import, templates de référence, combinaison).
2. Livrable exact par persona en v1.
3. Règle de découpage et convention de nommage des rôles.
4. Release du tenant pilote (2608 probable).
5. Pondération FUE du contrat pilote ; correspondance PUPM.
6. Stockage côté dossier des attributs propres au tenant présents dans les exports « templates ».
