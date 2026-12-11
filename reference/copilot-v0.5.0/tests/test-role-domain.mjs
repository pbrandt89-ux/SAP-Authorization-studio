import { createBusinessProfile, partitionCatalogsForProfile, roleVariantIds, buildRoleGraphModel } from '../src/role-domain.js';
const assert=(condition,message)=>{if(!condition)throw new Error(`FAIL: ${message}`);console.log(`PASS: ${message}`);};

const profile=createBusinessProfile({id:'BP_SD_MANAGER',name:'Sales Manager'});
assert(profile.id.startsWith('BP_')&&profile.roleIds.length===0,'le profil métier existe indépendamment des rôles techniques');
const catalogs=[
  {id:'BC_SS',licenseLevel:'Self-Service',isAddOn:false},
  {id:'BC_CORE',licenseLevel:'Core',isAddOn:false},
  {id:'BC_ADV',licenseLevel:'Advanced',isAddOn:false},
  {id:'BC_ADDON',licenseLevel:'Unclassified',isAddOn:true}
];
const buckets=partitionCatalogsForProfile(catalogs);
assert(buckets.core.length===2&&buckets.advanced.length===1&&buckets.addOn.length===1,'Self-Service/Core, Advanced et Individual Pricing sont partitionnés séparément');
const variants=roleVariantIds({masterId:'ZM_SD_MANAGER',derivedId:'ZD_SD_MANAGER_FR',strategy:'MASTER_DERIVED',split:true,catalogs});
assert(variants.some(item=>item.id==='ZM_SD_MANAGER_CORE')&&variants.some(item=>item.id==='ZM_SD_MANAGER_ADV'),'un même profil peut recevoir des rôles Core et Advanced séparés');
assert(variants.some(item=>item.id==='ZM_SD_MANAGER_ADDON'),'Individual Pricing produit un traitement ADDON séparé');
assert(variants.filter(item=>item.kind==='DERIVED').every(item=>item.masterRoleId),'chaque rôle dérivé référence le Master de son niveau');
const graph=buildRoleGraphModel({profile,strategy:'MASTER_DERIVED',variants,catalogCount:4,restrictionCount:9,licenseDrivers:1,addOnCatalogs:1});
const edge=(from,to)=>graph.edges.some(item=>item.from===from&&item.to===to);
assert(edge('profile','role-design')&&edge('role-design','strategy'),'le Role Graph commence par Profil → Rôle → Stratégie');
assert(graph.nodes.some(item=>item.type==='MASTER')&&graph.nodes.some(item=>item.type==='DERIVED'),'le Role Graph représente Master et Derived');
assert(edge('catalogs','restrictions'),'le Role Graph relie Business Catalogs aux restrictions');
console.log(JSON.stringify({nodes:graph.nodes.length,edges:graph.edges.length,variants:variants.length},null,2));
