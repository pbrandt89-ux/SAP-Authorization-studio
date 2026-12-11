# V0.5.0 Corrected Test — Release notes

## Consolidated baselines

- V0.1 : Business Profile / Persona Designer et référence visuelle préférée du Role Graph.
- V0.3.2 : périmètre client provisionné et relations Role Template → Catalog → IAM App.
- V0.4.x : Master + Derived / Standalone, FUE effectif, License Drivers et séparation Core/Advanced.
- V0.5.0 : workflow fonctionnel/IAM, audit, contrôle des IDs et export XML.

## Corrected — FUE and pricing

- La classification de démonstration n’est plus autoritaire.
- FUE basé sur `Business Catalog Price Category`, joint par `Business Catalog ID`.
- Hiérarchie stricte `Self-Service < Core < Advanced`.
- `Individual Pricing (Add on)` isolé de la hiérarchie FUE.
- Price Category réelle prioritaire sur toute ancienne valeur importée.

## Added — Business Profiles

- Nouvelle étape principale Business Profile Designer.
- Profil distinct des rôles SAP.
- Responsabilités métier et Scope Items.
- Association d’un profil à plusieurs rôles techniques.

## Changed — Business Role Designer

- Business Catalogs repliés par défaut.
- IAM Apps accessibles en drill-down.
- Price Category, FUE, License Drivers, add-ons et restrictions visibles.
- Split Core / Advanced / Add-on actionnable pour le même profil.

## Added — Catalog-driven restrictions

- Import Business Catalog → Restriction Objects.
- Derived Role alimenté par les catalogues sélectionnés.
- Saisie des valeurs et conservation des droits Read / Write / Value Help.
- Export XML de `RESTR_TYPE`, `VALUES` et catégories R/W/F sans inventer d’ID opaque.

## Changed — Role Graph

- La règle de stabilité V04 est levée conformément à la décision du 25/11.
- V01 conservée comme référence visuelle préférée.
- Nouveau flux dynamique : `Profil → Rôle → Stratégie → Master/Derived ou Standalone → Business Catalogs → Restrictions`.
- Variantes Core, Advanced et Add-on représentées lorsqu’elles existent.

## Preserved — Governance and XML

- Validation fonctionnelle puis IAM.
- Corrections, verrouillage, réouverture et piste d’audit.
- Contrôle et suggestion d’IDs.
- Export ABAP XML du modèle `BusinessRole_B6Z.xml`.

## Verification

- Tests des parseurs historiques et du scoping.
- Tests Price Categories, add-ons et priorité de la source réelle.
- Tests des relations de restriction.
- Tests profil/rôle, splits et modèle du Role Graph.
- Tests du contrat UI.
- Tests du workflow et de l’export XML.
- Build, smoke test HTTP, checksums et tests depuis l’archive finale.
