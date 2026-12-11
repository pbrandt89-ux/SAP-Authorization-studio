// Bibliothèques partagées : référentiel SAP par release, sans aucune donnée client.
// En cible multitenant, ces données sont livrées en lecture seule dans chaque tenant.
namespace ads.lib;

entity SapReleases {
  key ID          : String(10);   // ex. 2508
      description : String(255);
      importedAt  : Timestamp;
}

entity ScopeItems {
  key ID       : String(10);      // ex. J60
      name     : String(255);
      catalogs : Association to many ScopeItemCatalogs on catalogs.scopeItem = $self;
}

/** Catégories de prix des catalogues (modèle FUE). */
entity PriceCategories {
  key ID            : String(40); // Advanced, Core, Self Service, ...
      rank          : Integer;    // plus haut = plus cher
      inFueTotal    : Boolean;    // compte dans le total FUE ?
      defaultWeight : Decimal(9, 6);
}

entity RoleTemplates {
  key ID                : String(60);      // SAP_BR_*
      name              : String(255);
      country           : String(2);       // suffixe pays éventuel (_FR, _US...)
      changedOn         : Date;            // dernière modification SAP du template
      differsFromRoles  : Boolean;         // le template a changé depuis la génération des rôles du tenant
      businessRoleCount : Integer;         // rôles métier générés depuis ce template sur le tenant (0 = non provisionné)
      launchpadSpace    : String(60);
      catalogs : Composition of many TemplateCatalogs on catalogs.template = $self;
}

entity TemplateCatalogs {
  key template : Association to RoleTemplates;
  key catalog  : Association to BusinessCatalogs;
}

entity BusinessCatalogs {
  key ID            : String(60);
      name          : String(255);
      priceCategory : Association to PriceCategories;
      pupmUserType  : String(40); // type PUPM (à alimenter, cf. modele-licences.md)
      component     : String(60); // composant d'application SAP (ex. FI-AP-AP)
      readOnly      : Boolean;    // catalogue en lecture seule
      status        : String(20); // vide = actif, Deprecated = obsolète
      deprecationRelease : String(10);
      supportsIamApps    : Boolean;
      isCustom      : Boolean;    // catalogue créé par le client (hors SAP_*)
      apps          : Association to many CatalogApps on apps.catalog = $self;
      restrictions  : Association to many CatalogRestrictions on restrictions.catalog = $self;
      scopeItems    : Association to many ScopeItemCatalogs on scopeItems.catalog = $self;
      templates     : Association to many TemplateCatalogs on templates.catalog = $self;
}

/** Ce que voit l'utilisateur (ID d'app Fiori / code transaction). */
entity Apps {
  key ID       : String(60);
      name     : String(255);
      variants : Association to many IamApps on variants.app = $self;
}

/** Variante d'autorisation portée par les catalogues (IAM App). */
entity IamApps {
  key ID          : String(80);
      name        : String(255);
      app         : Association to Apps;
      appCategory : String(60);
      appType     : String(60);
      catalogs    : Association to many CatalogApps on catalogs.iamApp = $self;
}

entity CatalogApps {
  key catalog : Association to BusinessCatalogs;
  key iamApp  : Association to IamApps;
}

entity RestrictionTypes {
  key ID   : String(40);
      name : String(255);
}

entity CatalogRestrictions {
  key catalog         : Association to BusinessCatalogs;
  key restrictionType : Association to RestrictionTypes;
  key field           : String(120);
      write           : Boolean;
      read            : Boolean;
      valueHelp       : Boolean;
}

entity ScopeItemCatalogs {
  key scopeItem : Association to ScopeItems;
  key catalog   : Association to BusinessCatalogs;
}

/**
 * Règles SoD (conflit entre deux catalogues, ou entre deux IAM apps).
 * Une règle au niveau app est évaluée via les catalogues qui contiennent l'app.
 * À terme : règles propres au dossier, à déplacer côté dossier (cf. CLAUDE.md).
 */
entity SodRules {
  key ID       : String(40);
      name     : String(255);
      level    : String(10) enum { CATALOG; APP } default 'CATALOG';
      catalogA : Association to BusinessCatalogs;
      catalogB : Association to BusinessCatalogs;
      iamAppA  : String(80);
      iamAppB  : String(80);
      severity : String(10) enum { LOW; MEDIUM; HIGH; CRITICAL };
      importedAt : Timestamp;
      source     : String(255); // fichier d'origine
}
