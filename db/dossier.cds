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

/**
 * Persona (profil métier) : regroupement HORS SAP, propre à l'outil.
 * Lien facilitateur entre la matrice utilisateurs (UserProfiles) et l'affectation des rôles (ProfileRoles) :
 * un utilisateur rattaché à un persona reçoit les rôles proposés pour ce persona.
 * Un persona n'est jamais exporté vers SAP : seuls les rôles métiers (BusinessRoles, Z*) y sont créés,
 * et l'affectation utilisateur -> rôle (UserRoles) se déduit des personas.
 */
entity BusinessProfiles : cuid, managed {
  name           : String(120);
  description    : String(1000);
  origin         : Origin default 'FREE';
  sourceTemplate : Association to lib.RoleTemplates;
  roles          : Composition of many ProfileRoles on roles.profile = $self;
  // Persona importé (fichier Excel / texte) : point d'entrée du moteur de proposition
  isPersona      : Boolean default false;
  country        : String(2);
  importSource   : String(255); // fichier d'origine
  importLine     : Integer;
  templates      : Composition of many PersonaTemplates on templates.profile = $self;
}

type TemplateLinkStatus : String(10) enum {
  PROPOSED;    // suggéré par l'outil, à valider
  VALIDATED;   // retenu par le consultant (ou fourni par le fichier)
  REJECTED;    // écarté par le consultant
}

/** Rapprochement persona → Business Role Template SAP. */
entity PersonaTemplates {
  key profile  : Association to BusinessProfiles;
  key template : Association to lib.RoleTemplates;
      origin   : String(10) enum { FILE; SUGGESTED; MANUAL };
      status   : TemplateLinkStatus default 'PROPOSED';
      score    : Decimal(4, 2);
      rank     : Integer;
      matched  : String(500);   // mots rapprochés, ex. « comptable→accountant, fournisseurs→payable »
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
      proposed       : Boolean default false; // créé par le moteur personas, non encore validé (régénérable)
      sourceTemplates: String(500);           // templates d'origine des catalogues (moteur personas)
}

entity RoleCatalogs {
  key role    : Association to BusinessRoles;
  key catalog : Association to lib.BusinessCatalogs;
      sourceTemplates : String(500);           // traçabilité : templates qui apportent ce catalogue
}

/** Catalogues retirés lors de la proposition d'un persona, avec leur motif (traçabilité). */
entity PersonaRemovedCatalogs {
  key profile   : Association to BusinessProfiles;
  key catalog   : Association to lib.BusinessCatalogs;
      reason    : String(20);  // DEPRECATED, SCOPE_NOT_USED
      detail    : String(500);
      templates : String(500);
}

entity RoleRestrictions : cuid {
  role            : Association to BusinessRoles;
  restrictionType : Association to lib.RestrictionTypes;
  field           : String(120);
  accessLevel     : String(10) enum { READ; WRITE; VALUE_HELP };
  unrestricted    : Boolean default false;
  values          : String(2000); // valeurs / intervalles, séparés par ","
}

/** Persona -> rôles proposés (N:N : un rôle commun est partagé entre personas, jamais fusionné). Hors SAP. */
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

/** Matrice utilisateurs : utilisateur -> persona. Hors SAP, sert à déduire UserRoles. */
entity UserProfiles {
  key user    : Association to Users;
  key profile : Association to BusinessProfiles;
}

/** Affectation utilisateur -> rôle : seule affectation qui existe dans SAP. */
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
