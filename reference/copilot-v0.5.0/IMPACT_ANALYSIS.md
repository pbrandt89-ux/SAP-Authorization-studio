# Analyse d’impact — V0.5.0 corrigée

Date : 26 novembre 2026

## 1. Baselines et décisions consolidées

| Source | Élément conservé ou réintroduit | Décision V0.5.0 corrigée |
|---|---|---|
| V0.1 | Persona Designer, distinction besoin métier / accès SAP, Role Graph vertical interactif avec canvas pointillé et panneau de détail | Réintroduire **Business Profile Designer** comme étape principale et utiliser la V01 comme référence visuelle préférée du graph |
| V0.3.2 | Modèle client borné aux exports provisionnés, relations Role Template → Business Catalog → IAM App, ajout/retrait de contenu | Conserver sans régression |
| V0.4.x | Stratégies Master + Derived et Standalone, préfixes, niveau FUE effectif, License Drivers, proposition Core/Advanced | Conserver, mais remplacer la classification FUE de démonstration par la source réelle **Business Catalog Price Category** |
| Décision du 25/11 | Levée de la stabilité graphique du Role Graph | Le graph peut évoluer ; ne pas revenir automatiquement au graph V04 figé |
| V0.5.0 | Workflow Business Process Owner → IAM Administrator, audit, contrôle des IDs et export ABAP XML | Conserver et étendre aux profils, splits de rôles et restrictions configurées |

## 2. Modèle fonctionnel cible

```text
Business Profile
    ↓
Role proposal
    ↓
Role Strategy
    ├─ Master + Derived
    │    ├─ Master role(s)
    │    └─ Derived role(s)
    └─ Standalone role(s)
          ↓
Business Catalogs
    ├─ FUE: Self-Service < Core < Advanced
    ├─ Individual Pricing (Add on): traitement séparé
    ├─ IAM Apps: drill-down fermé par défaut
    └─ Restriction objects
          ↓
Functional validation → IAM validation → SAP XML export
```

Le profil métier est un objet fonctionnel distinct. Il porte les responsabilités, le département et le propriétaire. Il peut être associé à plusieurs rôles techniques, notamment lors d’une séparation Core / Advanced / Add-on.

## 3. Impacts par composant

### Data Inputs et parsing

- Ajout de l’import **Business Catalog Price Categories**.
- Jointure autoritaire par `Business Catalog ID`.
- Hiérarchie FUE stricte : `Self-Service < Core < Advanced`.
- `Individual Pricing (Add on)` n’entre pas dans le maximum FUE ; il est compté et signalé séparément.
- Ajout de l’import **Business Catalog → Restriction Objects** avec `Restriction Type ID`, champ, Read, Write et Value Help.
- La Price Category importée écrase toute ancienne classification de démonstration.

### Business Profile Designer

- Nouvelle étape principale avant la proposition de rôle.
- Responsabilités sélectionnables, avec utilisation des Scope Items lorsqu’ils sont chargés.
- Profil et rôle possèdent leurs propres identifiants et cycles de vie.
- Les rôles exportés sont rattachés au profil dans le Studio, sans exporter le profil comme Business Role SAP.

### Business Role Designer

- Stratégies Master + Derived et Standalone préservées.
- Business Catalogs affichés sans applications par défaut.
- Drill-down explicite pour afficher les IAM Apps.
- Price Category, FUE, add-on, License Driver et nombre de restrictions visibles par catalogue.
- Séparation Core / Advanced actionnable ; un troisième groupe Add-on est créé lorsqu’Individual Pricing est présent.

### Derived Role Designer

- Suppression des restrictions de démonstration fixes.
- Proposition issue des relations réelles entre les Business Catalogs sélectionnés et les objets de restriction.
- Traçabilité du catalogue, du Restriction Type ID et des droits.
- Saisie de valeurs de restriction exportables.

### Role Graph

- La contrainte de stabilité V04 est levée.
- La V01 reste la référence visuelle : canvas pointillé, flux vertical, nœuds colorés, panneau de détail.
- Le modèle représenté devient dynamique : `Profil → Rôle → Stratégie → Master/Derived ou Standalone → Business Catalogs → Restrictions`.
- Les variantes Core, Advanced et Add-on apparaissent lorsqu’un split est actif.

### Validation et XML

- Workflow fonctionnel et IAM préservé.
- La signature de validation inclut désormais le profil, la stratégie, le split, les catalogues et les valeurs de restriction.
- L’export XML peut produire plusieurs rôles pour un même profil.
- Les restrictions configurées sont exportées avec `RESTR_TYPE`, `VALUES` et les catégories `R`, `W` ou `F`.
- Les identifiants techniques opaques des restrictions restent vides ; ils ne sont jamais inventés.

## 4. Risques et mesures

| Risque | Impact | Mesure |
|---|---|---|
| Ancienne classification FUE de démonstration toujours présente | Mauvais License Driver | Price Category réelle prioritaire et test d’écrasement |
| Individual Pricing traité comme Advanced | Surévaluation FUE | Bucket Add-on indépendant et tests dédiés |
| Explosion visuelle des IAM Apps | Designer illisible | Catalogues repliés par défaut, drill-down explicite |
| Restrictions non reliées au contenu | Derived Role incohérent | Filtrage exclusif par Business Catalog ID sélectionné |
| Split créant plusieurs profils | Perte de cohérence métier | Profil unique, plusieurs rôles techniques associés |
| Retour au graph V04 figé | Modèle fonctionnel incomplet | Test contractuel du chemin du graph et styles V01 |
| Collision d’IDs lors d’un split | Échec d’upload SAP | Contrôle de tous les IDs générés avant validation et export |
| XML contenant des IDs de restriction inventés | Rejet ou incohérence SAP | `<ID/>` vide et tests XML |

## 5. Stratégie de non-régression

- Parsing AppList et reconstruction des relations historiques.
- Périmètre client : 140 Role Templates, 1 330 Business Catalogs, 6 675 IAM Apps et 8 291 relations dédupliquées.
- Workflow complet de validation et demandes de correction.
- Contrôle et suggestion d’IDs.
- Export Master / Derived et enveloppe ABAP XML.
- Nouveaux tests : Price Categories réelles, add-ons, restrictions, profil/rôle, split, graph dynamique, contrat UI et export de restrictions.
- Build, contrôle syntaxique, smoke test HTTP, vérification SHA-256 et réexécution des tests depuis l’archive finale.
