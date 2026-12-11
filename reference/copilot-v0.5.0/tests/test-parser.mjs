import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { File } from 'node:buffer';
import {
  parseSapReferenceXlsx, parseSystemRoleCatalogXlsx, parseSystemIamXlsx,
  parseBusinessCatalogMetadataXlsx, parseBusinessCatalogRestrictionsXlsx,
  buildClientSystemModel, buildObjectIndex, normalizeLicenseLevel, normalizePriceCategory, highestLicenseLevel
} from '../src/xlsx-parser.js';
import { parseScopeFile } from '../src/scope-parser.js';

const root=resolve(import.meta.dirname,'..');
const assert=(condition,message)=>{if(!condition)throw new Error(`FAIL: ${message}`);console.log(`PASS: ${message}`);};
const arrayBuffer=async path=>{const data=await readFile(path);return data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);};

const dataset=await parseSapReferenceXlsx(await arrayBuffer(resolve(root,'test-data/AppList_8.xlsx')),'AppList_8.xlsx');
assert(dataset.stats.rows===5868,'5 868 lignes de données SAP sont lues');
assert(dataset.stats.columns===74,'les 74 colonnes sont conservées');
assert(dataset.release==='2608','la release 2608 est détectée automatiquement');
assert(dataset.stats.roles===526,'526 SAP Role Templates sont reconstruits');
assert(dataset.stats.roleDescriptionMismatches===0,'chaque rôle est aligné par position avec sa description');
assert(buildObjectIndex(dataset,'role').every(role=>role.id.startsWith('SAP_')),'Rôle utilisateur est filtré sur le préfixe SAP_');
const glBanks=buildObjectIndex(dataset,'role').find(role=>role.id==='SAP_BR_GL_ACCOUNTANT_BANKS');
assert(glBanks?.name==='General Ledger Accountant - Banks','la désignation du rôle provient de Description du rôle utilisateur');

const f7320a=dataset.applications.find(app=>app.id==='F7320A');
assert(!!f7320a,'la recherche F7320A retourne une application');
assert(f7320a.catalogs.includes('SAP_FS_BC_GLE_ECS_PC'),'F7320A est reliée au Business Catalog attendu');
assert(f7320a.roles.includes('SAP_BR_GL_ACCOUNTANT_BANKS'),'F7320A est reliée au SAP Role Template attendu');
assert(f7320a.spaces.includes('SAP_FIN_SPT_GL_ACCOUNTING_BNK_PC'),'F7320A est reliée au Space attendu');
assert(f7320a.pages.includes('SAP_FIN_PGT_GL_ENH_ECS_BNK_PC'),'F7320A est reliée à la Page attendue');
assert(f7320a.status==='Available','le statut lifecycle de F7320A est Available');

const roleCatalog=await parseSystemRoleCatalogXlsx(await arrayBuffer(resolve(root,'test-data/System_Role_Catalog.xlsx')),'System_Role_Catalog.xlsx');
assert(roleCatalog.stats.rows===2246,'les 2 246 lignes Role Template → Catalog sont lues');
assert(roleCatalog.stats.relationships===2244,'les doublons exacts Role Template → Catalog sont normalisés');
assert(roleCatalog.stats.roles===140&&roleCatalog.stats.catalogs===1330,'le périmètre système contient 140 rôles et 1 330 catalogues');
assert(roleCatalog.stats.classifiedCatalogs===0,'un export sans colonne FUE reste lisible et signale 0 catalogue classifié');

const roleCatalogFue=await parseSystemRoleCatalogXlsx(await arrayBuffer(resolve(root,'test-data/System_Role_Catalog_FUE.xlsx')),'System_Role_Catalog_FUE.xlsx');
assert(roleCatalogFue.stats.classifiedCatalogs===1330,'le fichier de test FUE classifie les 1 330 catalogues uniques');
assert(normalizeLicenseLevel('Advanced User')==='Advanced'&&normalizeLicenseLevel('SelfService User')==='Self-Service'&&normalizeLicenseLevel('Core User')==='Core','les libellés FUE sont normalisés');
assert(highestLicenseLevel(['Self-Service','Advanced','Core'])==='Advanced','le niveau effectif retient le niveau FUE le plus élevé');
assert(normalizePriceCategory('Individual Pricing (Add on)').isAddOn===true&&normalizePriceCategory('Individual Pricing (Add on)').licenseLevel==='Unclassified','Individual Pricing est traité séparément de la hiérarchie FUE');

const iam=await parseSystemIamXlsx(await arrayBuffer(resolve(root,'test-data/System_Role_Catalog_IAM.xlsx')),'System_Role_Catalog_IAM.xlsx');
assert(iam.stats.rows===14036,'les 14 036 relations IAM sont lues');
assert(iam.stats.applications===6675,'6 675 IAM Apps système uniques sont détectées');
const clientModel=buildClientSystemModel(roleCatalog,iam);
assert(clientModel.stats.roles===140&&clientModel.stats.catalogs===1330,'le modèle client reste borné au contenu provisionné');
assert(clientModel.stats.applications===6675&&clientModel.stats.relationships===8291,'les relations catalogue/application sont dédupliquées pour le designer');
assert(clientModel.roleMap.get('SAP_BR_AA_ACCOUNTANT')?.name==='Comptable aux immobilisations','les libellés exacts du système sont prioritaires');
assert(clientModel.content.some(item=>item.roleIds.includes('SAP_BR_AA_ACCOUNTANT')&&item.appId==='ABAAL_TRAN'),'un rôle système donne accès à ses applications IAM provisionnées');

const clientModelFue=buildClientSystemModel(roleCatalogFue,iam);
assert(clientModelFue.stats.classifiedCatalogs===1330,'le modèle client propage la classification FUE des catalogues');
assert(clientModelFue.stats.advancedCatalogs===4,'les quatre relations Advanced du jeu de test sont identifiées comme License Drivers potentiels');
assert(clientModelFue.catalogs.every(catalog=>['Self-Service','Core','Advanced','Unclassified'].includes(catalog.licenseLevel)),'chaque catalogue expose toujours un niveau de licence affichable');
const aaLevels=clientModelFue.roleMap.get('SAP_BR_AA_ACCOUNTANT').catalogIds.map(id=>clientModelFue.catalogMap.get(id).licenseLevel);
assert(aaLevels.includes('Advanced')&&aaLevels.includes('Core'),'le rôle AA Accountant permet de tester une proposition Core / Advanced');

const catalogMetadata=await parseBusinessCatalogMetadataXlsx(await arrayBuffer(resolve(root,'test-data/Business_Catalogs_IAM_Apps.xlsx')),'Business_Catalogs_IAM_Apps.xlsx');
assert(catalogMetadata.stats.catalogs===1369,'1 369 Business Catalog IDs portent une Price Category autoritaire');
assert(catalogMetadata.stats.categoryCounts['Self-Service']===369&&catalogMetadata.stats.categoryCounts.Core===352&&catalogMetadata.stats.categoryCounts.Advanced===581,'les catégories Self-Service, Core et Advanced sont lues depuis Business Catalog Price Category');
assert(catalogMetadata.stats.categoryCounts['Individual Pricing (Add on)']===54,'les 54 catalogues Individual Pricing sont isolés comme add-ons');
const restrictions=await parseBusinessCatalogRestrictionsXlsx(await arrayBuffer(resolve(root,'test-data/Business_Catalogs_Restrictions.xlsx')),'Business_Catalogs_Restrictions.xlsx');
assert(restrictions.stats.relationships===16445,'les 16 445 liens Business Catalog → objets de restriction sont lus');
assert(restrictions.stats.restrictionObjects>0&&restrictions.stats.catalogs>0,'les objets de restriction sont indexés par Business Catalog ID');
const governedModel=buildClientSystemModel(roleCatalog,iam,catalogMetadata,restrictions);
assert(governedModel.stats.classifiedCatalogs>0&&governedModel.stats.advancedCatalogs>0,'la classification FUE réelle remplace la classification de démonstration');
assert(governedModel.catalogs.filter(catalog=>catalogMetadata.catalogMap.has(catalog.id)).every(catalog=>catalog.isAddOn||catalog.licenseLevel===catalogMetadata.catalogMap.get(catalog.id).licenseLevel),'Business Catalog Price Category écrase toute ancienne classification FUE de démonstration');
assert(governedModel.stats.addOnCatalogs>0,'les add-ons restent visibles sans relever artificiellement le niveau FUE');
assert(governedModel.catalogs.some(catalog=>catalog.restrictionObjects.length>0),'les restrictions sont propagées jusqu’aux catalogues du modèle client');

const pdf=await readFile(resolve(root,'test-data/WAGA_DEV_Dev_scope.pdf'));
const scope=await parseScopeFile(new File([pdf],'WAGA_DEV_Dev_scope.pdf',{type:'application/pdf'}));
assert(scope.count===247,'le PDF WAGA produit 247 Scope Items uniques');
assert(scope.ids.has('BD9')&&scope.ids.has('BKP')&&scope.ids.has('BD6'),'BD9, BKP et BD6 sont reconnus dans le scoping');
const scopedApps=dataset.applications.filter(app=>app.scopeItems.some(item=>scope.ids.has(item.id)));
assert(scopedApps.length>0&&scopedApps.length<dataset.applications.length,'Scope Related réduit effectivement le dataset SAP');

console.log(JSON.stringify({
  release:dataset.release,referenceRows:dataset.stats.rows,referenceRoles:dataset.stats.roles,
  systemRoles:clientModelFue.stats.roles,systemCatalogs:clientModelFue.stats.catalogs,
  systemIamApps:clientModel.stats.applications,systemContentRelations:clientModel.stats.relationships,
  fueClassifiedCatalogs:governedModel.stats.classifiedCatalogs,advancedCatalogs:governedModel.stats.advancedCatalogs,
  addOnCatalogs:governedModel.stats.addOnCatalogs,restrictionObjects:governedModel.stats.restrictionObjects,
  scopeItems:scope.count,scopedApps:scopedApps.length
},null,2));
