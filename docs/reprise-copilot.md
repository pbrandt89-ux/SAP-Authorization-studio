# Analyse du dossier « IAM Role Engineering Studio » (version Copilot) et plan de fusion

_11/12/2026 – dossier de transfert du 11/12/2026, baseline V0.5.0 corrected (0.5.0-corrected.1)._

## 1. Ce qui a été examiné
- Dossier de conception (docx, 12 chapitres), 35 exigences fonctionnelles (FR-001 à FR-035), registre de 15 décisions (DEC-001 à DEC-015), backlog de 20 lots priorisés (P0 à P2) avec « Definition of Done », rapports d'audit.
- Code de la baseline V0.5.0 corrected : 1 612 lignes (JavaScript navigateur sans dépendance, serveur statique Node, 5 suites de tests). **Les 5 suites de tests ont été relancées le 11/12 : toutes passent.**
- 16 archives V0.1 à V0.5.0 (dont des copies identiques), données SAP de test (AppList SAP de 5 868 lignes / 74 colonnes, registre de rôles, XML SAP de référence `BusinessRole_B6Z.xml`), trois présentations (dont deux nouvelles : PR-AUTH-01 et PR-AUTH-02).

## 2. Comparaison des deux projets
| Thème | Copilot (V0.5.0 corrected) | Notre POC (CAP) |
|---|---|---|
| Point de départ | Profil métier saisi à la main (id, département, owner, responsabilités, scope items) | Personas importés (Excel / texte) – décidé, à construire |
| Proposition de rôles | Un template ou un périmètre de catalogues → découpage **par palier de prix** (Core / Advanced / Add-on) → 1 à 3 rôles par profil | Templates épurés selon le scoping utilisé et les catalogues obsolètes → découpage **par composant SAP × palier** → rôles granulaires **partagés entre personas** |
| Stratégie | **Master + Derived ou Standalone**, au choix | Maître / dérivés en démo, pas de choix de stratégie |
| Licences | FUE par Price Category, **License Drivers**, **Add-on isolé dans un rôle dédié** | FUE, catalogues déclencheurs, Add-on hors total ; PUPM conçu |
| Restrictions | Filtrées par catalogues retenus, R / W / Value Help, valeurs saisies | Modèle prêt, pas d'écran |
| Gouvernance | **Workflow 2 validations** (fonctionnelle par le BPO, puis IAM), checklists, verrouillage, corrections, piste d'audit (en mémoire) | Absent |
| Export SAP | **XML ABAP importable dans SAP** (Maintain Business Roles), contrôle d'unicité et suggestion d'ID depuis un registre importé | Absent |
| Données | Parseurs XLSX / ZIP / PDF maison dans le navigateur ; en-têtes FR et EN | Import serveur, en-têtes EN (D14), bibliothèque partagée vs dossier |
| Architecture | Prototype local, pas de persistance ni d'authentification ; cible proposée générique (PostgreSQL) | CAP + SQLite → HANA Cloud / BTP (D2), multi-dossiers, multitenant en cible |
| Visualisation | Graphe vertical Profil → Rôle → Stratégie → rôles → catalogues → restrictions (référence visuelle V0.1) | Schéma en colonnes par système, recherche multi-objets, comparaison (validés) |
| Documentation projet | **Très complète** : exigences, décisions, risques, sécurité, backlog, tests | Cadrage, décisions D1–D19, analyses de données |

## 3. À prendre
1. **L'export XML SAP** (`xml-export.js` et son test) : format `asx:abap` calqué sur un export SAP réel, catalogues, apps, restrictions R/W/F, maître / dérivé, espaces Fiori ; contrôle des ID clients (`Z[MSDRU]_…`), détection des collisions avec un registre importé et suggestion du suffixe suivant ; règle « ne jamais inventer l'ID opaque d'une restriction ». C'est le livrable qui suit la proposition. À porter quasi tel quel côté serveur.
2. **Le choix de stratégie Master + Derived / Standalone** et la **variante Add-on dédiée** (règles du domaine `role-domain.js`).
3. **Le vocabulaire License Driver** et l'affichage par catalogue : Price Category, FUE, add-on, driver, nombre de restrictions ; apps repliées par défaut avec ouverture explicite.
4. **Le workflow de validation** (`validation-workflow.js`) : brouillon → validation fonctionnelle (BPO) → validation IAM → prêt pour création ; checklists, verrouillage à la soumission, corrections qui invalident les validations, historique. À reprendre comme entités CDS persistées.
5. **Le profil métier enrichi** : département, owner, responsabilités, scope items. → Colonnes facultatives à ajouter au fichier d'import des personas.
6. **Le parseur d'AppList SAP** (détection de la release, liens app / catalogue / template / **espace / page**) : source pour la release (point ouvert chez nous) et pour le futur module launchpad.
7. **Toute la documentation de gouvernance** : matrice FR, registre DEC, backlog avec DoD, acteurs et droits cibles, critères d'acceptation transverses, exigences de sécurité (Zip Slip, injection de formules, XML sans entités externes, réservation atomique des ID, journal append-only).
8. **Les fixtures de test** : `BusinessRole_B6Z.xml` (export SAP de référence), registre de rôles, AppList.

## 4. À laisser
1. Les parseurs XLSX / ZIP / PDF écrits à la main dans le navigateur : remplacés par des bibliothèques éprouvées côté serveur (exceljs, pdf-parse) avec les contrôles de sécurité du dossier Copilot.
2. L'état en mémoire, le serveur statique et l'UI monolithique `app.js` (541 lignes) : CAP fournit la persistance et les services.
3. La tolérance aux en-têtes français (décision D14 : exports en anglais).
4. Le profil de démonstration codé en dur et les archives en double.
5. L'architecture cible générique PostgreSQL : la décision D2 (BTP + HANA Cloud, CAP) est maintenue.

## 5. À arbitrer
| Sujet | Copilot | Nous | Proposition |
|---|---|---|---|
| Granularité des rôles | Palier de prix seulement (1 à 3 rôles par profil) | Composant SAP × palier (rôles plus fins, partagés) | **Paramètre de proposition à deux niveaux**, choisi par le consultant : « par palier » (simple) ou « par zone fonctionnelle » (moindre privilège fort). DEC-010 était de toute façon « à re-challenger ». |
| Signification de ZS_ | Variante de Standalone | Système / config / admin (présentation de gouvernance) | Suivre la présentation : ZU_ / ZR_ / ZS_ selon la nature du rôle. |
| Release | Détectée depuis l'AppList | Saisie à l'import | Détection via AppList quand elle est fournie, saisie sinon. |
| Catégories R/W/F dans le XML | Déduites des droits de l'objet | – | À valider par un import réel dans SAP (DEC-011, BL-004). |

## 6. Recommandation : repartir de notre base CAP et y porter les acquis Copilot
Une fusion fichier par fichier n'a pas de sens : les deux bases n'ont ni la même architecture ni le même langage d'exécution (navigateur seul contre CAP serveur). Notre base est alignée sur la cible BTP / HANA, gère plusieurs dossiers et lit les vrais exports en anglais ; le code Copilot est petit, bien testé et se porte facilement module par module.

Ordre de reprise dans le projet Claude Code « SAP roles engineering » :
1. **Socle documentaire unifié** : `CLAUDE.md` mis à jour (vocabulaire commun : profil métier = persona), décisions D1–D19 et DEC-001–015 réunies, matrice FR conservée pour la traçabilité, backlog fusionné.
2. **Import des personas** (Excel / texte, colonnes Copilot en facultatif) et **rapprochement avec les templates**.
3. **Moteur de proposition** avec les deux options de granularité, stratégie Master + Derived / Standalone, variante Add-on, License Drivers, analyse SoD sur règles importées.
4. **Export XML SAP** porté depuis Copilot, avec son test et la fixture `BusinessRole_B6Z.xml`, plus le registre de rôles pour les collisions d'ID.
5. **Workflow de validation** fonctionnelle puis IAM, persisté, avec piste d'audit.
6. Puis le backlog P0 Copilot qui reste pertinent : authentification et rôles (BL-003), homologation de l'import XML dans SAP (BL-004), réservation atomique des ID (BL-005), jeu de tests client (BL-006), CI (BL-007).
