// Données d'un dossier client. Cible multitenant : 1 dossier client = 1 tenant,
// donc aucune colonne "dossier" ici. Pour le POC, un second dossier = une seconde base.
namespace ads;

using {
  cuid,
  managed
} from '@sap/cds/common';
using ads.lib as lib from './library';

type UsageStatus : String(15) enum {
  ACTIVATED;   // présent dans le scoping, usage non confirmé (défaut)
  USED;        // usage confirmé : alimente les propositions
  NOT_USED;    // activé mais pas exploité
  TO_CONFIRM;  // doute : question d'atelier
}

type RoleType    : String(15) enum {
  STANDALONE;
  LEADING;
  DERIVED;
  ADMIN;
  KEY_USER;
}

type Origin      : String(15) enum {
  TEMPLATE;    // depuis un template SAP
  APPS;        // conception par les apps
  EXISTING;    // reprise de l'existant
  FREE;        // création libre
}

// ---------- Dossier & environnements ----------

entity DossierSettings {
  key ID           : String(10) default 'MAIN';
      name         : String(120);
      licenseModel : String(4) enum { FUE; PUPM } default 'FUE';
      fueWeights   : Composition of many FueWeights on fueWeights.settings = $self;
}

entity FueWeights {
  key settings : Association to DossierSettings;
  key category : Association to lib.PriceCategories;
      weight   : Decimal(9, 6);
}

entity Environments {
  key ID        : String(10);    // DEV, TEST, PROD
      name      : String(120);
      tenantUrl : String(255);
      release   : Association to lib.SapReleases;
      countries : String(60);    // ex. CA,FR,US
      languages : String(60);
}

entity DossierScopeItems {
  key environment : Association to Environments;
  key scopeItem   : Association to lib.ScopeItems;
      domains     : String(1000); // domaines du scoping, séparés par " | "
      usageStatus : UsageStatus default 'ACTIVATED';
      note        : String(1000);
}

// ---------- Design ----------

entity BusinessProfiles : cuid, managed {
  name           : String(120);
  description    : String(1000);
  origin         : Origin default 'FREE';
  sourceTemplate : Association to lib.RoleTemplates;
  roles          : Composition of many ProfileRoles on roles.profile = $self;
}

entity BusinessRoles : managed {
  key ID             : String(60);
      name           : String(255);
      roleType       : RoleType default 'STANDALONE';
      leadingRole    : Association to BusinessRoles;  // pour les dérivés
      origin         : Origin default 'FREE';
      sourceTemplate : Association to lib.RoleTemplates;
      catalogs       : Composition of many RoleCatalogs on catalogs.role = $self;    // vide pour un dérivé : hérité du maître
      restrictions   : Composition of many RoleRestrictions on restrictions.role = $self;
      derivedRoles   : Association to many BusinessRoles on derivedRoles.leadingRole = $self;
}

entity RoleCatalogs {
  key role    : Association to BusinessRoles;
  key catalog : Association to lib.BusinessCatalogs;
}

entity RoleRestrictions : cuid {
  role            : Association to BusinessRoles;
  restrictionType : Association to lib.RestrictionTypes;
  field           : String(120);
  accessLevel     : String(10) enum { READ; WRITE; VALUE_HELP };
  unrestricted    : Boolean default false;
  values          : String(2000); // valeurs / intervalles, séparés par ","
}

entity ProfileRoles {
  key profile : Association to BusinessProfiles;
  key role    : Association to BusinessRoles;
}

// ---------- Assign ----------

entity Users {
  key ID       : String(60);
      name     : String(120);
      email    : String(255);
      profiles : Composition of many UserProfiles on profiles.user = $self;
      roles    : Composition of many UserRoles on roles.user = $self;
}

entity UserProfiles {
  key user    : Association to Users;
  key profile : Association to BusinessProfiles;
}

entity UserRoles {
  key user : Association to Users;
  key role : Association to BusinessRoles;
}

/** État réel par système : rôle présent sur l'environnement. */
entity EnvironmentRoles {
  key environment : Association to Environments;
  key role        : Association to BusinessRoles;
      deployedAt  : Timestamp;
}

entity Deployments : cuid, managed {
  name        : String(120);
  environment : Association to Environments;
  status      : String(12) enum { DRAFT; EXPORTED; DEPLOYED } default 'DRAFT';
}
