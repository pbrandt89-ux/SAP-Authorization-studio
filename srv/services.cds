using ads.lib as lib from '../db/library';
using ads from '../db/dossier';

/** Référentiel SAP partagé (lecture seule). */
@readonly
@path: '/library'
service LibraryService {
  entity SapReleases         as projection on lib.SapReleases;
  entity ScopeItems          as projection on lib.ScopeItems;
  entity PriceCategories     as projection on lib.PriceCategories;
  entity RoleTemplates       as projection on lib.RoleTemplates;
  entity TemplateCatalogs    as projection on lib.TemplateCatalogs;
  entity BusinessCatalogs    as projection on lib.BusinessCatalogs;
  entity Apps                as projection on lib.Apps;
  entity IamApps             as projection on lib.IamApps;
  entity CatalogApps         as projection on lib.CatalogApps;
  entity RestrictionTypes    as projection on lib.RestrictionTypes;
  entity CatalogRestrictions as projection on lib.CatalogRestrictions;
  entity ScopeItemCatalogs   as projection on lib.ScopeItemCatalogs;
  entity SodRules            as projection on lib.SodRules;
}

/** Données du dossier client : scoping, design, affectations. */
@path: '/design'
@impl: 'srv/design-service.js'
service DesignService {
  entity DossierSettings   as projection on ads.DossierSettings;
  entity FueWeights        as projection on ads.FueWeights;
  entity Environments      as projection on ads.Environments;
  entity DossierScopeItems as projection on ads.DossierScopeItems;
  entity BusinessProfiles  as projection on ads.BusinessProfiles;
  entity ProfileRoles      as projection on ads.ProfileRoles;
  entity BusinessRoles     as projection on ads.BusinessRoles;
  entity RoleCatalogs      as projection on ads.RoleCatalogs;
  entity RoleRestrictions  as projection on ads.RoleRestrictions;
  entity Users             as projection on ads.Users;
  entity UserProfiles      as projection on ads.UserProfiles;
  entity UserRoles         as projection on ads.UserRoles;
  entity EnvironmentRoles  as projection on ads.EnvironmentRoles;
  entity Deployments       as projection on ads.Deployments;

  /** Qualifie l'usage de tous les scope items d'un domaine (atelier). */
  action setDomainUsage(environment : String, domain : String, status : String) returns Integer;
}

/** Fonctions d'analyse : recherche, graphe, licences, propositions. */
@path: '/analysis'
@impl: 'srv/analysis-service.js'
service AnalysisService {

  type SearchHit {
    type  : String; // PROFILE, ROLE, CATALOG, APP, TEMPLATE, SCOPE_ITEM, USER
    id    : String;
    label : String;
    info  : String;
  }

  /** Recherche multi-objets sur le code et le libellé. */
  function search(q : String, types : String, top : Integer)                    returns array of SearchHit;

  /**
   * Graphe en colonnes Profils → Rôles → Catalogues → Apps.
   * roots : liste "TYPE:ID" séparée par des virgules (vide = tout le design).
   * environment : DEV / TEST / PROD, ou vide pour le design cible.
   * Retour : JSON { nodes, links, environment }.
   */
  function graph(roots : String, environment : String)                          returns LargeString;

  /** Licence et risques SoD d'un utilisateur, avec les catalogues déclencheurs (JSON). */
  function userAnalysis(user : String)                                          returns LargeString;

  /** Synthèse licences du dossier (JSON). */
  function licenseSummary()                                                     returns LargeString;

  /** Catalogues possibles pour une app, du moins cher au plus cher, avec effets de bord (JSON). */
  function catalogOptionsForApp(app : String)                                   returns LargeString;

  /** Templates candidats à partir des scope items « USED » (JSON). */
  function proposeProfiles(environment : String, minCoverage : Decimal)         returns LargeString;

  /** Crée un profil et des rôles granulaires à partir d'un template épuré. */
  action   applyProposal(template : String, environment : String, profileName : String) returns LargeString;
}

/**
 * Proposition de rôles métiers par persona (priorité du POC, cf. CLAUDE.md).
 * Les fichiers sont envoyés encodés en base64 ; commit = false renvoie un aperçu sans rien écrire.
 * Les retours sont en JSON (LargeString), comme AnalysisService.
 */
@path: '/personas'
@impl: 'srv/persona-service.js'
service PersonaService {
  entity Personas         as projection on ads.BusinessProfiles where isPersona = true;
  entity PersonaTemplates as projection on ads.PersonaTemplates;

  /** Personas importés, avec leurs templates (fournis, proposés, validés, rejetés). */
  function personas()                                                            returns LargeString;
  /** Import des personas (.xlsx, .txt) : aperçu (commit = false) puis import (remplace les personas existants). */
  action   importPersonas(fileName : String, content : LargeString, commit : Boolean) returns LargeString;
  /** Import des règles SoD (.xlsx) : aperçu puis import (remplace les règles existantes). */
  action   importSodRules(fileName : String, content : LargeString, commit : Boolean) returns LargeString;
  /** Règles SoD chargées. */
  function sodRules()                                                            returns LargeString;
  /** Recalcule les templates proposés d'un persona (ou de tous ceux sans template validé). */
  action   suggestTemplates(persona : String)                                    returns LargeString;
  /** Valide les templates d'un persona (liste d'ID séparés par « , ») ; les autres propositions sont écartées. */
  action   validateTemplates(persona : String, templates : String)               returns LargeString;
  /** Propose les rôles de tous les personas validés (régénère les propositions précédentes). */
  action   generate(environment : String)                                        returns LargeString;
  /** Rapport par persona : rôles et catalogues, licence, catalogues déclencheurs, SoD. */
  function report(environment : String)                                          returns LargeString;
}
