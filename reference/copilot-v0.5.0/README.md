# Role Engineering Studio — V0.5.0 Corrected Test

Release consolidée sur les baselines V0.1, V0.3.2, V0.4.x et V0.5.0. Elle réintroduit la définition des profils métier, corrige le modèle FUE avec les Price Categories SAP réelles, relie les Derived Roles aux objets de restriction, fait évoluer le Role Graph selon la décision du 25/11 et conserve le workflow de validation ainsi que l’export XML.

## Parcours fonctionnel

```text
Business Profile
→ Role Proposal
→ Master + Derived ou Standalone
→ Business Catalogs
→ Restrictions
→ Validation fonctionnelle
→ Validation IAM
→ Export XML SAP
```

## Principales capacités

### 1. Business Profile Designer

- Étape principale avant le Role Design.
- Responsabilités métier, département, owner et Scope Items.
- Distinction explicite entre le **profil métier** et le **rôle SAP technique**.
- Un profil peut recevoir plusieurs rôles, notamment Core, Advanced et Add-on.

### 2. Data Foundation gouvernée

Imports opérationnels :

1. Role Templates → Business Catalogs.
2. Role Templates → Business Catalogs → IAM Apps.
3. Business Catalogs avec `Business Catalog ID` et `Business Catalog Price Category`.
4. Business Catalogs → Restriction Objects.
5. Référentiel des Business Role IDs existants pour l’export.

La SAP AppList publique reste optionnelle et réservée à Release Impact.

### 3. Modèle FUE corrigé

- Jointure par **Business Catalog ID**.
- Source autoritaire : **Business Catalog Price Category**.
- Hiérarchie : `Self-Service < Core < Advanced`.
- `Individual Pricing (Add on)` est traité séparément et ne relève pas artificiellement le maximum FUE.
- Les catalogues responsables du niveau effectif sont marqués **License Driver**.
- Une séparation Core / Advanced est actionnable pour un même profil ; un groupe Add-on séparé est créé si nécessaire.

### 4. Business Catalogs et IAM Apps

- Les catalogues sont affichés sans leur liste d’applications par défaut.
- Un drill-down explicite ouvre les IAM Apps d’un catalogue.
- Chaque catalogue affiche Price Category, FUE, add-on, License Driver et nombre de liens de restriction.

### 5. Master + Derived et Standalone

- `ZM_*` : Master.
- `ZD_*` : Derived.
- `ZS_*`, `ZR_*`, `ZU_*` : Standalone.
- Un Derived hérite du contenu du Master ; seules ses restrictions sont configurables.
- Un Standalone n’a pas de Derived Role.

### 6. Restrictions pilotées par les catalogues

- Les objets sont proposés depuis le lien réel `Business Catalog ID → Restriction Type ID`.
- Les droits Read, Write et Value Help sont conservés.
- Les valeurs saisies peuvent être générées dans le XML.
- Aucun identifiant technique opaque n’est inventé.

### 7. Role Graph évolutif

La règle de stabilité V04 a été levée le 25/11. La V01 reste la référence visuelle préférée : canvas pointillé, flux vertical, nœuds interactifs et panneau de détail.

Le graph représente désormais dynamiquement :

```text
Profil → Rôle → Stratégie → Master/Derived ou Standalone → Business Catalogs → Restrictions
```

Les variantes Core, Advanced et Add-on apparaissent lorsque le split est activé. La capture historique est incluse sous `docs/role-graph-v01-reference.png` pour les comparaisons visuelles.

### 8. Validation et export XML

- Brouillon → validation fonctionnelle → validation IAM → prêt pour création.
- Checklists obligatoires, reviewers, commentaires, corrections, verrouillage et audit.
- Contrôle des IDs contre le référentiel SAP et les réservations de session.
- Export ABAP XML aligné sur `BusinessRole_B6Z.xml`.
- Export des catalogues, apps, Fiori Spaces, relations Master/Derived et restrictions configurées.

## Démarrage

### Windows

1. Décompresser l’archive.
2. Installer Node.js 20 ou plus récent.
3. Double-cliquer sur `START_WINDOWS.bat`.
4. Ouvrir `http://localhost:4173`.

### macOS / Linux

```bash
./START_MAC_LINUX.sh
```

Aucune installation npm n’est requise pour exécuter la build fournie.

## Parcours de test recommandé

1. Dans **Data Inputs**, importer :
   - `System_Role_Catalog.xlsx` ;
   - `System_Role_Catalog_IAM.xlsx` ;
   - `Business_Catalogs_IAM_Apps.xlsx` pour les Price Categories ;
   - `Business_Catalogs_Restrictions.xlsx` ;
   - `BusinessRole_B6Z.xml` comme petit registre d’IDs de démonstration.
2. Ouvrir **Business Profiles** et définir le profil.
3. Créer une proposition depuis **System Object Library**.
4. Vérifier que les Business Catalogs sont fermés par défaut, puis ouvrir un drill-down.
5. Vérifier Price Category, License Drivers et add-ons.
6. Activer la séparation Core / Advanced si proposée.
7. Pour Master + Derived, ouvrir **Derived Role Designer** et saisir des valeurs de restriction.
8. Ouvrir **Role Graph** et contrôler la chaîne Profil → Rôle → Stratégie → Catalogues → Restrictions.
9. Exécuter les validations fonctionnelle et IAM.
10. Télécharger le XML SAP et vérifier la piste d’audit.

## Données de validation observées

- 140 Role Templates.
- 1 330 Business Catalogs dans le périmètre client.
- 6 675 IAM Apps.
- 8 291 relations catalogue/application dédupliquées.
- 1 369 Business Catalog IDs tarifés dans l’export de référence.
- 54 catégories `Individual Pricing (Add on)` dans cet export complet ; 52 recoupent le périmètre client chargé.
- 16 445 relations catalogue/restriction.
- 350 Restriction Type IDs distincts recoupant le modèle client.

## Limites

- Données en mémoire jusqu’au rechargement de la page.
- Le contrôle d’unicité reflète la dernière photographie SAP importée, pas une API temps réel.
- Les valeurs organisationnelles doivent être fournies ou saisies ; le Studio ne les invente pas.
- Les IDs techniques opaques des restrictions restent vides.
- L’upload direct SAP/BTP reste futur ; cette release produit le fichier XML.
- Le ruleset SoD complet, la persistance et l’authentification restent hors périmètre.

Voir `IMPACT_ANALYSIS.md` et `RELEASE_NOTES.md` pour la traçabilité détaillée.
