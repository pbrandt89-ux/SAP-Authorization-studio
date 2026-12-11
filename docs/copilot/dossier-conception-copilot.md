**IAM ROLE  
ENGINEERING STUDIO**

Dossier complet de spécifications, développement et transfert

Baseline analysée : V0.5.0 corrected test  
Version applicative : 0.5.0-corrected.1  
Date de consolidation : 11 décembre 2026

**Objet : permettre à une nouvelle équipe IT de reprendre le produit,
ses décisions, son code, ses données et son backlog sans repartir de
zéro.**

| **Règle de lecture —** Les statuts « validé », « implémenté », « testé » et « homologué » sont volontairement séparés. Une fonctionnalité présente dans une archive n’est pas automatiquement acceptée pour la production. |
|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|

# Contrôle du document

| **Champ**                      | **Valeur**                                                                    |
|--------------------------------|-------------------------------------------------------------------------------|
| Propriétaire du dossier        | Pierre Brandt                                                                 |
| Produit                        | IAM Role Engineering Studio                                                   |
| Nature                         | Cahier des charges fonctionnel et technique + transfert de connaissance       |
| Baseline technique recommandée | role-engineering-studio-v0.5.0-corrected-test.zip                             |
| Intégrité baseline             | SHA-256 c1abc3afec5e0ece67b1ca79217ae3364ef519c50b6613bf5e766e7570223a4e      |
| Statut documentaire            | Baseline de reprise à confronter à l’homologation IT/SAP                      |
| Sources principales            | Archives V0.1 à V0.5.0, exports SAP/IAM, supports IAM, tests et release notes |

# Table des matières

1.  Résumé exécutif et périmètre

2.  Vision produit, acteurs et parcours

3.  Cahier des charges fonctionnel

4.  Données, règles métier et modèle conceptuel

5.  Cahier des charges technique et architecture

6.  État du développement et vérifications

7.  Registre des décisions et points à re-challenger

8.  Risques, sécurité et conformité

9.  Backlog priorisé et trajectoire de reprise

10. Stratégie de tests et critères de passage

11. Guide de transfert et runbook

12. Inventaire, traçabilité et limites du dossier

| **Mode d’emploi —** Commencer par le résumé et l’état du développement. Utiliser ensuite Functional_Requirements.csv, Decision_Register.csv et Backlog_Reprise.csv pour piloter la reprise. |
|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|

# 1. Résumé exécutif et périmètre

IAM Role Engineering Studio est un prototype de conception gouvernée de
rôles SAP S/4HANA Public Cloud. Il part d’un profil métier, propose une
stratégie de rôles, rattache les Business Catalogs et IAM Apps, calcule
l’impact FUE, configure les restrictions, orchestre deux validations et
produit un XML SAP.

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<thead>
<tr class="header">
<th>Business Profile<br />
-&gt; Role Proposal<br />
-&gt; Master + Derived | Standalone<br />
-&gt; Business Catalogs -&gt; IAM Apps<br />
-&gt; FUE / Add-on / License Drivers<br />
-&gt; Restrictions<br />
-&gt; Functional validation -&gt; IAM validation<br />
-&gt; SAP XML export</th>
</tr>
</thead>
<tbody>
</tbody>
</table>

## 1.1 Conclusion de l’audit

- La baseline V0.5.0 corrected est la plus complète et la seule qui
  consolide profils métier, FUE réel, restrictions, graphe, workflow et
  XML.

- Son archive est saine : 50 entrées, aucun CRC invalide et sommes
  SHA-256 internes vérifiées.

- Le 11 décembre 2026, les cinq suites de tests ont réussi, la build a
  abouti, les contrôles de syntaxe ont réussi et le serveur local a
  répondu HTTP 200.

- Le code observé est un prototype web Node.js/JavaScript sans
  dépendance npm d’exécution déclarée, servi localement sur le port
  4173.

- Il n’est pas prêt pour la production : données en mémoire, absence de
  SSO/RBAC/backend, contrôle d’IDs fondé sur une photographie importée,
  SoD complet et upload SAP non disponibles.

## 1.2 Périmètre inclus

- Conception des profils métier et des rôles SAP techniques.

- Imports SAP/IAM, scoping, calcul FUE et add-ons.

- Stratégies Master/Derived et Standalone, restrictions, graph et
  validations.

- Contrôle des identifiants et génération XML.

- Toutes les archives retrouvées V0.1 à V0.5.0 corrigée, données sources
  et supports de référence identifiés.

- Exigences, décisions, risques, backlog, tests et procédure de reprise.

## 1.3 Hors périmètre actuel

- Déploiement de production homologué.

- Authentification, autorisation et gestion des secrets.

- Persistance serveur et collaboration multiutilisateur.

- Ruleset SoD complet et gouvernance des mitigations.

- Création directe des rôles dans SAP/BTP.

- Support, SLA, supervision et exploitation 24/7.

# 2. Vision produit, acteurs et parcours

## 2.1 Objectifs

- Réduire l’écart entre besoin métier et construction technique des
  rôles.

- Rendre visibles les impacts licence/FUE et les catalogues
  responsables.

- Sécuriser les conventions de rôles, les restrictions et les
  validations.

- Produire un artefact XML traçable et contrôlable avant création SAP.

- Préserver une piste d’audit des décisions et corrections.

## 2.2 Acteurs

| **Acteur**                  | **Responsabilités**                                                              | **Droits cibles**                                                                  |
|-----------------------------|----------------------------------------------------------------------------------|------------------------------------------------------------------------------------|
| Business Process Owner      | Définit le profil, le périmètre, justifie les accès et valide fonctionnellement. | Créer/modifier avant soumission; approuver fonctionnellement; demander correction. |
| IAM Administrator           | Contrôle stratégie, noms, licences, restrictions et conformité.                  | Valider IAM; corriger/rejeter; exporter après gates.                               |
| SAP Security / Basis        | Homologue l’XML, le transport et l’intégration cible.                            | Lire, tester l’import, diagnostiquer.                                              |
| Product Admin               | Gère référentiels, versions de données et configuration.                         | Administrer sans contourner les approbations.                                      |
| Auditeur / Contrôle interne | Examine décisions, SoD, exceptions et preuves.                                   | Lecture seule et export d’audit.                                                   |
| Équipe de développement     | Maintient code, tests, build et sécurité.                                        | Accès technique selon SDLC.                                                        |

## 2.3 Parcours nominal

13. Charger et valider les référentiels SAP/IAM nécessaires.

14. Créer un Business Profile avec owner, département, responsabilités
    et Scope Items.

15. Sélectionner un rôle modèle ou composer le périmètre de catalogues.

16. Calculer FUE, License Drivers et add-ons; décider du split éventuel.

17. Choisir Master + Derived ou Standalone et réserver les identifiants.

18. Configurer les restrictions provenant des catalogues sélectionnés.

19. Contrôler le Role Graph et soumettre à validation fonctionnelle.

20. Après approbation fonctionnelle, soumettre et approuver IAM.

21. Générer l’XML, vérifier le diff et transmettre au processus SAP
    homologué.

# 3. Cahier des charges fonctionnel

La matrice complète de 35 exigences est fournie dans
Functional_Requirements.csv. Les exigences structurantes sont reprises
ci-dessous.

| **ID** | **Domaine**          | **Exigence**                                                                 | **Statut**                          |
|--------|----------------------|------------------------------------------------------------------------------|-------------------------------------|
| FR-001 | Profil métier        | Créer un Business Profile distinct du rôle SAP technique.                    | Implémenté et testé                 |
| FR-002 | Profil métier        | Associer un profil à un ou plusieurs rôles techniques.                       | Implémenté et testé                 |
| FR-003 | Profil métier        | Sélectionner des Scope Items comme responsabilités.                          | Implémenté et testé                 |
| FR-004 | Fondation de données | Importer Role Template vers Business Catalog.                                | Implémenté et testé                 |
| FR-005 | Fondation de données | Importer Role Template vers Catalog vers IAM App.                            | Implémenté et testé                 |
| FR-006 | Fondation de données | Importer Business Catalog Price Category.                                    | Implémenté et testé                 |
| FR-007 | Fondation de données | Importer Catalog vers Restriction Objects.                                   | Implémenté et testé                 |
| FR-008 | Fondation de données | Importer un registre de Business Role IDs SAP.                               | Implémenté et testé                 |
| FR-009 | Scoping              | Lire une AppList SAP et détecter la release.                                 | Implémenté et testé                 |
| FR-010 | Scoping              | Lire un PDF de périmètre et extraire les Scope Items.                        | Implémenté et testé                 |
| FR-011 | FUE                  | Calculer le FUE effectif Self-Service \< Core \< Advanced.                   | Implémenté et testé                 |
| FR-012 | FUE                  | Traiter Individual Pricing (Add on) séparément.                              | Implémenté et testé                 |
| FR-013 | FUE                  | Identifier les License Drivers.                                              | Implémenté et testé                 |
| FR-014 | Conception de rôle   | Proposer un split Core/Advanced/Add-on.                                      | Implémenté et testé                 |
| FR-015 | Conception de rôle   | Supporter Master + Derived.                                                  | Implémenté et testé                 |
| FR-016 | Conception de rôle   | Supporter Standalone.                                                        | Implémenté et testé                 |
| FR-017 | Nommage              | Appliquer les préfixes ZM\_, ZD\_, ZS\_/ZR\_/ZU\_.                           | Implémenté; convention à homologuer |
| FR-018 | Catalogues           | Replier les IAM Apps par défaut.                                             | Implémenté et testé                 |
| FR-019 | Restrictions         | Proposer uniquement les restrictions liées aux catalogues choisis.           | Implémenté et testé                 |
| FR-020 | Restrictions         | Saisir les valeurs organisationnelles.                                       | Implémenté partiellement            |
| FR-021 | Graphe               | Afficher Profil \> Rôle \> Stratégie \> rôles \> catalogues \> restrictions. | Implémenté et testé                 |
| FR-022 | Workflow             | Soumettre à validation fonctionnelle.                                        | Implémenté et testé                 |
| FR-023 | Workflow             | Soumettre ensuite à validation IAM.                                          | Implémenté et testé                 |
| FR-024 | Workflow             | Demander des corrections et rouvrir.                                         | Implémenté et testé                 |
| FR-025 | Audit                | Conserver l’historique des décisions.                                        | Implémenté en mémoire               |
| FR-026 | Export               | Générer un XML SAP ABAP.                                                     | Implémenté et testé                 |
| FR-027 | Export               | Ne jamais inventer l’ID opaque d’une restriction.                            | Implémenté et testé                 |
| FR-028 | Exploitation         | Exécuter la build fournie sans installation npm.                             | Implémenté et vérifié               |

## 3.1 Critères d’acceptation transverses

- Aucune donnée technique ne doit être inventée : une donnée absente est
  vide, bloquante ou explicitement à compléter.

- Toute proposition doit référencer les versions des imports qui ont
  servi au calcul.

- Les décisions de validation doivent être attribuées, horodatées,
  immuables et exportables.

- Un export ne peut être finalisé qu’après les deux gates et le contrôle
  d’unicité des IDs.

- Les erreurs d’import doivent indiquer fichier, feuille, ligne,
  colonne, valeur et règle violée.

- Les règles tarifaires, SoD et de nommage doivent être configurables et
  versionnées plutôt que codées en dur.

# 4. Données, règles métier et modèle conceptuel

## 4.1 Modèle conceptuel

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<thead>
<tr class="header">
<th>BusinessProfile 1 --- n RoleProposal 1 --- n TechnicalRole<br />
TechnicalRole n --- n BusinessCatalog n --- n IAMApp<br />
BusinessCatalog 1 --- n RestrictionObject<br />
RoleProposal 1 --- 1 ValidationWorkflow 1 --- n AuditEvent<br />
TechnicalRole 1 --- n RestrictionValue<br />
ImportSnapshot 1 --- n SourceRecord</th>
</tr>
</thead>
<tbody>
</tbody>
</table>

## 4.2 Sources et schémas attendus

| **Source**                             | **Clés/colonnes principales**                                   | **Usage**                                              |
|----------------------------------------|-----------------------------------------------------------------|--------------------------------------------------------|
| Role Templates \> Business Catalogs    | Business Role Template ID; Business Catalog ID                  | Proposition de contenu et scoping client.              |
| Role Templates \> Catalogs \> IAM Apps | Template ID; Catalog ID; IAM App ID; transaction; type          | Drill-down applicatif et reconstruction des relations. |
| Business Catalogs \> IAM Apps          | Catalog ID; Price Category; App ID                              | FUE autoritaire, apps et License Drivers.              |
| Catalogs \> Restrictions               | Catalog ID; Restriction Type ID; field; Read/Write/Value Help   | Restrictions proposées au Derived.                     |
| Business Role ID register              | Business Role ID                                                | Détection des collisions.                              |
| SAP AppList                            | Application, lifecycle, catalog, template, space, page, release | Analyse d’impact release optionnelle.                  |
| Scope PDF                              | Scope Item IDs                                                  | Réduction du périmètre aux processus retenus.          |
| SoD rules                              | Rule ID; objets/transactions incompatibles; criticité           | POC de détection, à remplacer par ruleset approuvé.    |

## 4.3 Règles métier

- FUE : Self-Service \< Core \< Advanced; le niveau effectif est le
  maximum des catalogues non add-on.

- Individual Pricing (Add on) est un bucket séparé et peut produire une
  variante dédiée.

- License Driver désigne un catalogue qui porte le niveau FUE effectif.

- Master : préfixe ZM\_; Derived : ZD\_; Standalone : ZS\_, ZR\_ ou ZU\_
  selon convention à homologuer.

- Un Derived hérite du contenu du Master; ses restrictions peuvent
  varier.

- Un Standalone ne produit pas de rôle dérivé.

- Les objets de restriction sont filtrés exclusivement par les
  catalogues retenus.

- Les IDs de restriction opaques ne sont jamais fabriqués; les
  catégories XML R/W/F dérivent des droits de l’objet.

- La soumission verrouille le design; une demande de correction ou
  réouverture invalide les approbations.

## 4.4 Volumétrie vérifiée dans les tests de la baseline

| **Indicateur**                               | **Valeur observée** |
|----------------------------------------------|---------------------|
| Lignes AppList de référence                  | 5 868               |
| Colonnes AppList conservées                  | 74                  |
| Role Templates de référence                  | 526                 |
| Rôles du périmètre système                   | 140                 |
| Business Catalogs du périmètre               | 1 330               |
| IAM Apps uniques                             | 6 675               |
| Relations catalogue/application dédupliquées | 8 291               |
| Catalogues FUE classifiés dans le périmètre  | 1 269               |
| Catalogues Advanced                          | 559                 |
| Catalogues Add-on dans le périmètre          | 52                  |
| Restriction Type IDs distincts               | 350                 |
| Scope Items extraits                         | 247                 |
| Apps après scoping du jeu de test            | 1 146               |

| **Attention —** Les valeurs ci-dessus décrivent le jeu de tests embarqué, pas une garantie de volumétrie de production. Les exports téléchargés comportent notamment 8 415 ou 14 054 lignes selon le référentiel. |
|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|

# 5. Cahier des charges technique et architecture

## 5.1 Architecture observée

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<thead>
<tr class="header">
<th>Browser<br />
| HTTP :4173<br />
Node.js static server (server.mjs)<br />
-&gt; dist/index.html + dist/*.js + dist/styles.css<br />
-&gt; in-browser ZIP/XLSX/PDF parsing<br />
-&gt; in-memory domain + workflow<br />
-&gt; client-side XML generation</th>
</tr>
</thead>
<tbody>
</tbody>
</table>

| **Composant**              | **Responsabilité observée**                                                      |
|----------------------------|----------------------------------------------------------------------------------|
| src/app.js                 | Navigation, pages, orchestration UI, chargement des données et notifications.    |
| src/xlsx-parser.js         | Lecture XLSX/ZIP/XML, normalisation des imports, FUE, relations et restrictions. |
| src/scope-parser.js        | Extraction de texte PDF et Scope Items.                                          |
| src/role-domain.js         | Profils, partition Core/Advanced/Add-on, IDs de variantes et modèle du graphe.   |
| src/validation-workflow.js | États, checklists, verrouillage, approbations, corrections et audit en mémoire.  |
| src/xml-export.js          | Contrôle/suggestion d’IDs et génération XML.                                     |
| src/zip-utils.js           | Décompression ZIP côté navigateur.                                               |
| scripts/build.mjs          | Copie/assemblage de src vers dist.                                               |
| server.mjs                 | Serveur statique local sur port 4173.                                            |
| tests/\*.mjs               | Tests parser, workflow, domaine, contrat UI et XML.                              |

## 5.2 Exigences techniques cibles

- Node.js 20+ au minimum pour la baseline; version LTS à figer pour la
  production.

- Build reproductible, artefact signé, SBOM et analyse des composants.

- Backend API séparé pour persistance, règles sensibles, réservations
  d’IDs et intégration SAP.

- Base relationnelle avec migrations, contraintes d’unicité et
  historique immuable.

- SSO OIDC/SAML, RBAC, MFA selon politique et séparation des tâches.

- Chiffrement TLS en transit, chiffrement au repos et gestion
  centralisée des secrets.

- Journal d’audit append-only, corrélation, rétention et export
  contrôlé.

- Validation stricte des fichiers : taille, format, schéma, formules,
  macros, contenu actif et malware.

- CI/CD avec tests unitaires, intégration, E2E, sécurité, performance et
  restauration.

- Configuration externalisée par environnement et aucun secret dans
  l’artefact.

## 5.3 Architecture cible recommandée à valider

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<thead>
<tr class="header">
<th>Web UI<br />
-&gt; API Gateway / Backend<br />
-&gt; Identity Provider / RBAC<br />
-&gt; Domain services (profiles, roles, validation, export)<br />
-&gt; Import service + schema validation<br />
-&gt; PostgreSQL + object storage<br />
-&gt; Audit log / monitoring<br />
-&gt; SAP/BTP connector (phase ultérieure)</th>
</tr>
</thead>
<tbody>
</tbody>
</table>

## 5.4 Sécurité spécifique

- Considérer les exports SAP, rôles, restrictions et commentaires comme
  données sensibles.

- Limiter les formules et liens externes dans les XLSX; prévenir
  CSV/Formula Injection dans les exports.

- Protéger le parsing ZIP contre Zip Slip, bombes de décompression et
  volumes excessifs.

- Valider l’XML contre un schéma et neutraliser les entités externes.

- Rendre atomique la réservation d’IDs et auditer toutes les décisions.

- Interdire l’export final à un auteur unique si la séparation des
  tâches l’exige.

# 6. État du développement et vérifications

## 6.1 Historique des versions

| **Version**       | **Apport principal**                                                                    | **Statut de reprise**                            |
|-------------------|-----------------------------------------------------------------------------------------|--------------------------------------------------|
| V0.1              | Persona/Business Profile initial, frontend TypeScript/React, graph visuel de référence. | Archive saine; référence visuelle, non baseline. |
| V0.2              | Prototype web consolidé et premières données/écrans.                                    | Archive saine; historique.                       |
| V0.3.0            | Données de release et analyse d’impact; artefacts CSV.                                  | Archive saine; historique.                       |
| V0.3.1 test       | Prototype JS testable, serveur local, données de test.                                  | Archive saine; historique.                       |
| V0.3.2 test       | Périmètre client et relations template/catalog/app.                                     | Archive saine; baseline de données.              |
| V0.4.0 test       | Master/Derived, Standalone, FUE et drivers.                                             | Deux copies identiques; historique.              |
| V0.4.1 test       | Correction/itération V0.4.                                                              | Archive saine; historique.                       |
| V0.5.0 test       | Workflow et gouvernance étendus.                                                        | Archive saine; supplantée.                       |
| V0.5.0 XML export | Export XML enrichi.                                                                     | Archive saine; supplantée.                       |
| V0.5.0 corrected  | Consolidation complète, FUE réel, profils, restrictions et tests.                       | Baseline recommandée pour audit.                 |

## 6.2 Résultats de vérification du 11 décembre 2026

| **Contrôle**                                   | **Résultat**                                                           |
|------------------------------------------------|------------------------------------------------------------------------|
| CRC des 16 archives téléchargées               | Aucune entrée corrompue détectée.                                      |
| SHA-256 interne de la baseline                 | Tous les fichiers déclarés OK.                                         |
| Tests parser                                   | Réussis, y compris AppList, FUE, add-ons, restrictions et scoping.     |
| Tests workflow                                 | Réussis, y compris gates, verrouillage, correction et audit.           |
| Tests domaine                                  | Réussis, y compris profil, splits et graph.                            |
| Tests contrat UI                               | 10 assertions réussies.                                                |
| Tests XML                                      | Réussis, y compris collision, Master/Derived, restrictions et ID vide. |
| Build                                          | Réussie; dist/ généré.                                                 |
| Syntaxe JavaScript                             | Contrôles Node réussis.                                                |
| Smoke test HTTP                                | HTTP 200; index servi localement.                                      |
| Taille du code applicatif/test/script inspecté | 1 657 lignes pour les fichiers ciblés.                                 |

## 6.3 Matrice de statut

| **Élément**                       | **Validé métier**   | **Implémenté** | **Test automatisé** | **Homologué production**  |
|-----------------------------------|---------------------|----------------|---------------------|---------------------------|
| Profil métier distinct            | Décision documentée | Oui            | Oui                 | Non                       |
| FUE par Price Category            | Décision documentée | Oui            | Oui                 | Non                       |
| Add-on séparé                     | Décision documentée | Oui            | Oui                 | Non                       |
| Master/Derived & Standalone       | Décision documentée | Oui            | Oui                 | Non                       |
| Restrictions liées aux catalogues | Décision documentée | Oui            | Oui                 | Non                       |
| Workflow fonctionnel/IAM          | Principe validé     | Oui            | Oui                 | Non                       |
| Export XML                        | Format de référence | Oui            | Oui                 | Non - import cible requis |
| Persistance                       | Non                 | Non            | Non                 | Non                       |
| SSO/RBAC                          | Non                 | Non            | Non                 | Non                       |
| SoD complet                       | Non                 | POC exemple    | Non                 | Non                       |
| Upload SAP/BTP                    | Non                 | Non            | Non                 | Non                       |

# 7. Registre des décisions et points à re-challenger

| **ID**  | **Statut**      | **Décision / question**                                                | **Suite**                                    |
|---------|-----------------|------------------------------------------------------------------------|----------------------------------------------|
| DEC-001 | Validé          | Distinguer le profil métier du rôle SAP technique.                     | Baseline V0.5 corrected; tests role-domain.  |
| DEC-002 | Validé          | Conserver Master + Derived et Standalone.                              | V0.4.x puis V0.5 corrected.                  |
| DEC-003 | Validé          | Utiliser Business Catalog Price Category comme source FUE autoritaire. | Impact analysis 26/11; tests parser.         |
| DEC-004 | Validé          | Isoler Individual Pricing (Add on) de la hiérarchie FUE.               | Tests parser et role-domain.                 |
| DEC-005 | Validé          | Relier les restrictions aux Business Catalog IDs sélectionnés.         | Tests parser/UI/XML.                         |
| DEC-006 | Validé          | Validation fonctionnelle puis IAM.                                     | Tests validation-workflow.                   |
| DEC-007 | Validé          | Ne pas inventer les IDs opaques de restriction.                        | Test XML dédié.                              |
| DEC-008 | Validé          | Lever la stabilité graphique V04; garder V01 comme référence visuelle. | Décision datée du 25/11 dans la release.     |
| DEC-009 | À homologuer    | Convention ZM\_/ZD\_/ZS\_/ZR\_/ZU\_ et longueurs finales.              | À confirmer avec standards SAP du client.    |
| DEC-010 | À re-challenger | Règles exactes de split Core/Advanced/Add-on.                          | Valider coûts, exploitabilité et seuils.     |
| DEC-011 | À re-challenger | Sémantique Read/Write/Value Help et conversion R/W/F dans le XML.      | Test d’import SAP cible requis.              |
| DEC-012 | Ouvert          | Architecture de production, persistance et identité.                   | Prototype actuel sans backend ni SSO.        |
| DEC-013 | Ouvert          | Source de vérité et fréquence de rafraîchissement des catalogues/IDs.  | Photographie importée, pas d’API temps réel. |
| DEC-014 | Ouvert          | Ruleset SoD officiel et processus de mitigation.                       | Fichier exemple uniquement.                  |
| DEC-015 | Ouvert          | Canal d’intégration SAP/BTP et responsabilités d’exploitation.         | Upload direct déclaré futur.                 |

## 7.1 Questions de reprise obligatoires

- Quelle convention de nommage et quelles longueurs SAP exactes sont
  autorisées par paysage et client ?

- Le split Core/Advanced/Add-on est-il obligatoire, recommandé ou
  dépendant d’un seuil économique ?

- Comment versionner et dater la source FUE, les catalogues, les apps et
  le ruleset SoD ?

- Quel objet SAP fait foi pour l’unicité des Business Role IDs et avec
  quelle latence ?

- Le XML généré correspond-il au mécanisme d’import cible et à sa
  version ?

- Qui peut réouvrir une proposition après validation et comment tracer
  l’exception ?

- Quelle donnée personnelle est autorisée dans owner, reviewer et
  commentaires ?

- Quelle architecture et quel modèle d’exploitation satisfont les
  standards IT internes ?

# 8. Risques, sécurité et conformité

| **Risque**                                     | **Probabilité**             | **Impact**  | **Mesure prioritaire**                                           |
|------------------------------------------------|-----------------------------|-------------|------------------------------------------------------------------|
| Utilisation directe du prototype en production | Moyenne                     | Critique    | Bloquer sans architecture, SSO, persistance et homologation.     |
| Mauvaise classification FUE                    | Moyenne                     | Élevé       | Versionner Price Category; tests de non-régression et revue IAM. |
| Collision d’IDs concurrente                    | Élevée sans backend         | Élevé       | Réservation transactionnelle et source SAP à jour.               |
| XML rejeté ou incorrect                        | Moyenne                     | Élevé       | Validation XSD/contrat et tests dans environnement cible.        |
| Restrictions incomplètes                       | Moyenne                     | Élevé       | Référentiel gouverné et contrôles de complétude.                 |
| SoD faux négatif                               | Élevée avec fichier exemple | Critique    | Ruleset officiel, ownership et tests de couverture.              |
| Perte de données au rechargement               | Certaine                    | Élevé       | Persistance et sauvegarde.                                       |
| Fichier malveillant ou surdimensionné          | Moyenne                     | Élevé       | Quotas, antivirus, sandbox et limites de décompression.          |
| Traçabilité modifiable côté client             | Élevée                      | Élevé       | Audit serveur immuable.                                          |
| Dérive des référentiels SAP                    | Élevée                      | Moyen/Élevé | Snapshots datés, diff et politique de rafraîchissement.          |

# 9. Backlog priorisé et trajectoire de reprise

| **Priorité** | **ID** | **Sujet**                                    | **Definition of Done**                                  |
|--------------|--------|----------------------------------------------|---------------------------------------------------------|
| P0           | BL-001 | Audit sécurité et architecture de production | Architecture approuvée et ADR signés.                   |
| P0           | BL-002 | Persistance et modèle de données             | Rechargement sans perte; migrations testées.            |
| P0           | BL-003 | Authentification et RBAC                     | Tests d’accès positifs/négatifs et journalisation.      |
| P0           | BL-004 | Homologation XML SAP                         | Import SAP accepté sur cas Master/Derived/Standalone.   |
| P0           | BL-005 | Fiabiliser unicité et réservation d’IDs      | Deux sessions concurrentes ne créent pas de collision.  |
| P0           | BL-006 | Jeu de tests de référence client             | Pack de tests approuvé par IAM et métier.               |
| P0           | BL-007 | CI/CD et contrôles de supply chain           | Build reproductible et artefact signé.                  |
| P1           | BL-008 | Connecteur d’import gouverné                 | Rapport d’import exploitable et aucun échec silencieux. |
| P1           | BL-009 | Moteur SoD complet                           | Couverture et faux positifs validés.                    |
| P1           | BL-010 | Gestion des valeurs organisationnelles       | Aucune valeur libre non gouvernée selon règle.          |
| P1           | BL-011 | Historique et comparaison                    | Diff lisible avant approbation.                         |
| P1           | BL-012 | Observabilité                                | Dashboard et alertes définis.                           |
| P1           | BL-013 | Tests E2E UI                                 | Exécution CI stable sur navigateurs cibles.             |
| P1           | BL-014 | RGPD et rétention                            | DPIA/registre et règles approuvées.                     |
| P1           | BL-015 | Accessibilité et internationalisation        | Aucune anomalie bloquante.                              |
| P2           | BL-016 | Intégration SAP/BTP                          | Mode dry-run, idempotence et reprise.                   |
| P2           | BL-017 | Catalogue de modèles métier                  | Publication et versioning gouvernés.                    |
| P2           | BL-018 | Analyse d’impact release                     | Rapport actionnable et traçable.                        |
| P2           | BL-019 | Performance gros volumes                     | SLA validés sur volumétrie cible.                       |
| P2           | BL-020 | Packaging et déploiement                     | Déploiement automatisé DEV/QA/PROD.                     |

## 9.1 Plan de reprise recommandé

| **Phase**                           | **Durée indicative** | **Résultat attendu**                                       |
|-------------------------------------|----------------------|------------------------------------------------------------|
| 0 - Handover et gel                 | 1 semaine            | Baseline, responsables, accès, décisions et données figés. |
| 1 - Audit et homologation           | 2 à 4 semaines       | Architecture, sécurité, XML et conventions décidés.        |
| 2 - Socle production                | 4 à 8 semaines       | Backend, persistance, SSO/RBAC, audit et CI/CD.            |
| 3 - Industrialisation fonctionnelle | 4 à 8 semaines       | Imports gouvernés, SoD, valeurs organisationnelles et E2E. |
| 4 - Intégration SAP                 | Selon stratégie      | Dry-run, API/BTP, idempotence et exploitation.             |
| 5 - Pilote puis généralisation      | 2 à 6 semaines       | Pilote contrôlé, métriques, retours et go/no-go.           |

| **Estimation —** Les durées sont des ordres de grandeur de planification, pas un engagement. Elles dépendent des standards internes, de l’accès SAP/BTP et de la disponibilité des responsables IAM, sécurité et métier. |
|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|

# 10. Stratégie de tests et critères de passage

## 10.1 Pyramide de tests

- Unitaires : normalisation, jointures, FUE, add-ons, restrictions, IDs
  et XML.

- Contrats : schémas de fichiers, erreurs de colonnes et compatibilité
  de versions.

- Intégration : persistance, identité, réservation d’IDs, audit et
  connecteur SAP.

- E2E : parcours BPO/IAM, correction, réouverture, export et
  comparaison.

- Non-régression de données : métriques attendues sur un jeu de
  référence figé.

- Sécurité : SAST, SCA, secrets, contrôle d’accès, uploads, ZIP/XML et
  journalisation.

- Performance : volumétrie cible, temps d’import, mémoire navigateur et
  concurrence.

- Reprise : sauvegarde/restauration, migration et rollback.

## 10.2 Cas minimum avant pilote

| **Cas**                                         | **Attendu**                                        |
|-------------------------------------------------|----------------------------------------------------|
| Master + 2 Derived avec restrictions distinctes | Héritage correct; XML complet; aucune collision.   |
| Standalone                                      | Aucun Derived; préfixe conforme; export accepté.   |
| Split Core/Advanced/Add-on                      | Un profil, variantes correctes et coût explicable. |
| Catalogue sans Price Category                   | Alerte; règle de blocage/exception décidée.        |
| Individual Pricing                              | Bucket séparé; pas de relèvement FUE.              |
| ID déjà présent                                 | Blocage immédiat et suggestion disponible.         |
| Deux réservations concurrentes                  | Une seule réussite; audit des deux tentatives.     |
| Fichier invalide/malveillant                    | Rejet propre sans fuite ni déni de service.        |
| Correction après validation fonctionnelle       | Design éditable; validations invalidées.           |
| Import SAP cible                                | Création conforme et lecture-retour vérifiée.      |

## 10.3 Gates

- Gate A : exigences et décisions ouvertes attribuées.

- Gate B : architecture et menace approuvées.

- Gate C : persistance/SSO/audit et CI/CD opérationnels.

- Gate D : tests E2E et sécurité sans défaut critique.

- Gate E : XML/import SAP homologué.

- Gate F : pilote métier avec critères de succès mesurés.

# 11. Guide de transfert et runbook

## 11.1 Démarrage de la baseline

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<thead>
<tr class="header">
<th>Prerequis: Node.js 20+<br />
Windows: double-cliquer START_WINDOWS.bat<br />
macOS/Linux: ./START_MAC_LINUX.sh<br />
URL: http://localhost:4173</th>
</tr>
</thead>
<tbody>
</tbody>
</table>

## 11.2 Vérification développeur

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<thead>
<tr class="header">
<th>cd Baseline_v0.5.0_corrected_extracted<br />
sha256sum -c SHA256SUMS.txt<br />
npm test<br />
npm run build<br />
npm start</th>
</tr>
</thead>
<tbody>
</tbody>
</table>

## 11.3 Parcours de démonstration

22. Charger System_Role_Catalog.xlsx, System_Role_Catalog_IAM.xlsx,
    Business_Catalogs_IAM_Apps.xlsx et
    Business_Catalogs_Restrictions.xlsx depuis test-data.

23. Charger BusinessRole_B6Z.xml pour le registre d’IDs de
    démonstration.

24. Créer un Business Profile et sélectionner des responsabilités.

25. Créer une proposition, ouvrir le drill-down des catalogues et
    vérifier FUE/drivers/add-ons.

26. Activer le split si proposé; configurer un Derived et ses
    restrictions.

27. Inspecter le graph, effectuer les deux validations puis exporter le
    XML.

28. Comparer le résultat à l’attendu et archiver les preuves.

## 11.4 Sessions de transfert recommandées

| **Session**                    | **Public**                   | **Contenu**                                                  |
|--------------------------------|------------------------------|--------------------------------------------------------------|
| KT1 - Vision et métier         | PO, BPO, IAM, dev            | Parcours, FUE, modèles de rôles, restrictions et décisions.  |
| KT2 - Données                  | IAM, data, dev               | Exports, schémas, jointures, scoping et qualité.             |
| KT3 - Code et tests            | Développeurs, QA             | Modules, build, suites de tests et debug.                    |
| KT4 - Sécurité et architecture | Architecte, sécurité, devops | Écarts prototype/production et backlog P0.                   |
| KT5 - SAP et XML               | SAP Security/Basis, IAM      | Contrat XML, import, IDs et exploitation.                    |
| KT6 - Reverse handover         | Équipe repreneuse            | Démonstration complète sans assistance et revue des lacunes. |

## 11.5 Definition of Ready de l’équipe repreneuse

- Accès aux sources et données non sensibles.

- Node.js et outils de build disponibles.

- Responsables métier, IAM, SAP, sécurité et architecture nommés.

- Décisions ouvertes avec owner et échéance.

- Environnement de test SAP disponible pour homologuer le XML.

- Critères de pilote et stratégie de données approuvés.

# 12. Inventaire, traçabilité et limites du dossier

## 12.1 Structure du ZIP

<table>
<colgroup>
<col style="width: 100%" />
</colgroup>
<thead>
<tr class="header">
<th>00_README_FIRST.txt<br />
01_Development_Archives/<br />
- archives V0.1 ... V0.5.0 corrected<br />
- Baseline_v0.5.0_corrected_extracted/<br />
02_SAP_Source_Data/<br />
03_Reference_Materials/<br />
04_Documentation/<br />
05_Audit_Reports/</th>
</tr>
</thead>
<tbody>
</tbody>
</table>

## 12.2 Sources de référence

- role-engineering-studio-v0.5.0-corrected-test.zip : baseline
  recommandée, README, impact analysis, release notes, code, tests et
  données de test.

- Archives V0.1 à V0.5.0 : historique technique conservé pour
  comparaison et récupération.

- Exports SAP/IAM : Business Role Templates, Business Catalogs, IAM
  Apps, Price Categories et exemple SoD.

- Supports : IAM Standard S4 Public Cloud, PR-AUTH-01 et PR-AUTH-02.

- Calendrier projet : série IA for IAM et réunion Outil Roles &
  Autorisations.

- Rapports : inventaire des archives, SHA-256, données XLSX, supports
  PPTX, code et validation exécutée.

## 12.3 Doublons conservés

Six paires d’archives étaient strictement identiques selon SHA-256 :
V0.1, V0.2, V0.3.0, V0.3.1, V0.3.2 et V0.4.0. Elles sont conservées dans
le ZIP pour respecter la demande d’exhaustivité; duplicate_archives.txt
permet de les identifier.

## 12.4 Limites et écarts de collecte

| **Limite de source —** Le fil Project joint, référencé par l’identifiant fourni dans la demande, n’était pas accessible comme chat Teams. L’objet sans extension « IAM Role engineering Studio-be7ad2e2 » a été identifié dans la recherche mais n’a pas pu être lu ou téléchargé (NotFound). Le ZIP contient donc tout le matériel projet identifié et récupérable avec les accès disponibles, mais ne prétend pas inclure un export impossible de ce fil/objet. |
|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|

- Les réunions IA for IAM ne disposent pas de résumé ou transcript
  accessible; seules les métadonnées de calendrier sont exportées.

- Les supports de référence décrivent le domaine IAM mais ne valent pas
  approbation de l’architecture applicative.

- Les données téléchargées peuvent contenir des informations internes;
  conserver le ZIP dans un espace contrôlé.

- Avant transfert externe, appliquer classification, revue de
  confidentialité et éventuelle anonymisation.

## 12.5 Checklist de clôture du handover

- Baseline officiellement acceptée et taguée.

- SHA-256 du ZIP et des sources vérifiés.

- Owners des décisions et du backlog confirmés.

- Reverse handover réussi.

- Accès transférés et anciens accès révoqués selon procédure.

- Risques P0 acceptés ou traités avant pilote.

**FIN DU DOSSIER**
