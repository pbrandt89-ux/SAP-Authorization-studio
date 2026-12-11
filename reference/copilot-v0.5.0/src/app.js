import {
  parseSapReferenceXlsx, parseSystemRoleCatalogXlsx, parseSystemIamXlsx,
  parseBusinessCatalogMetadataXlsx, parseBusinessCatalogRestrictionsXlsx,
  buildClientSystemModel, buildObjectIndex
} from './xlsx-parser.js';
import { parseScopeFile } from './scope-parser.js';
import {
  VALIDATION_STATUS, VALIDATION_STEPS, FUNCTIONAL_CHECKS, IAM_CHECKS,
  createValidationWorkflow, statusLabel, statusTone, isDesignLocked, currentStepIndex,
  submitForFunctionalReview, approveFunctional, approveIam, requestChanges, reopenDraft
} from './validation-workflow.js';
import {
  extractBusinessRoleIds, checkRoleIdAvailability, suggestAvailableRoleId, generateBusinessRoleXml
} from './xml-export.js';
import { createBusinessProfile, partitionCatalogsForProfile, roleVariantIds, buildRoleGraphModel } from './role-domain.js';

const officialSource = 'https://pr.alm.me.sap.com/launchpad#FALApp-display&/apps?sap-iapp-state=ASG3A7DIOWENO3INAPUE73UVIKYYEDASXQE6IU4V';
const state = {
  page: 'dashboard', dataset: null, scope: null,
  clientRoleCatalog: null, clientIam: null, catalogMetadata: null, catalogRestrictions: null, clientModel: null, clientContext: null,
  businessRoleRegistry: { fileName: '', ids: new Set() }, reservedRoleIds: new Set(),
  progress: null, toast: '', objectCache: {},
  refType: 'app', query: '', domain: 'all', status: 'all', scopeFilter: 'all', scopeRelated: false, systemOnly: false,
  selected: null, profile: createBusinessProfile(), master: null,
  derived: { name: 'ZD_DERIVED_FR', restrictionValues: {} },
  expandedCatalogs: new Set(), graphSelected: 'profile', launchSpace: 0
};

const pages = {
  dashboard: ['Dashboard', 'Vue projet et préparation des données'],
  inputs: ['Data Inputs', 'Sources de données du projet'],
  profile: ['Business Profile Designer', 'Définition du besoin métier avant les rôles techniques'],
  reference: ['System Object Library', 'Recherche bornée aux objets réellement provisionnés'],
  master: ['Business Role Designer', 'Stratégie du rôle, contenu fonctionnel et impact FUE'],
  derived: ['Derived Role Designer', 'Restrictions uniquement - contenu hérité du rôle maître'],
  launchpad: ['Launchpad Designer', 'Aperçu Fiori des Spaces, Pages, Sections et Apps'],
  validation: ['Role Validation', 'Workflow fonctionnel, IAM et piste d’audit'],
  graph: ['Role Graph', 'Vue dynamique du rôle et de son statut de validation'],
  release: ['Release Impact Analysis', 'Comparaison de releases SAP'],
  sod: ['SoD Analysis', 'Contrôles de séparation des tâches']
};
const nav = [
  ['PROJECT', [['dashboard','◫','Dashboard'],['inputs','⇩','Data Inputs']]],
  ['DESIGN', [['profile','♙','Business Profiles'],['reference','⌕','System Object Library'],['master','▣','Business Role Designer'],['derived','◩','Derived Role Designer'],['launchpad','▦','Launchpad Designer'],['graph','◎','Role Graph']]],
  ['GOVERN', [['validation','✓','Role Validation']]],
  ['ANALYZE', [['release','⇄','Release Impact'],['sod','⚖','SoD Analysis']]]
];

const esc = value => String(value ?? '').replace(/[&<>'"]/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[char]));
const fmt = value => new Intl.NumberFormat('fr-FR').format(value || 0);
const uniq = values => [...new Set(values.filter(Boolean))];
const scopeSet = () => state.scope?.ids || new Set();
const isAppInScope = app => !!state.scope && app.scopeItems.some(s => s.id && scopeSet().has(s.id));
const systemReady = () => !!(state.clientRoleCatalog && state.clientIam && state.clientModel);
const governanceReady = () => !!(state.catalogMetadata && state.catalogRestrictions);
const licenseRank = { 'Unclassified': 0, 'Self-Service': 1, 'Core': 2, 'Advanced': 3 };
const licenseLevelForCatalog = catalogId => state.clientModel?.catalogMap.get(catalogId)?.licenseLevel || 'Unclassified';
const highestLicense = levels => levels.sort((a,b)=>(licenseRank[b]||0)-(licenseRank[a]||0))[0] || 'Unclassified';
const licenseBadge = level => `<span class="pill license ${String(level).toLowerCase().replace(/[^a-z]+/g,'-')}">${esc(level)}</span>`;
const catalogLicenseLine = catalogId => {
  const catalog=state.clientModel?.catalogMap.get(catalogId),level=catalog?.licenseLevel||'Unclassified';
  const price=catalog?.priceCategory||'Unclassified';
  return `<span class="catalog-license-line"><span class="catalog-license-label">Business Catalog Price Category</span>${catalog?.isAddOn?'<span class="pill addon">Individual Pricing (Add on)</span>':licenseBadge(level)}<small>${esc(price)}</small></span>`;
};

function idSources(currentRoleId = '') {
  const ownExports = new Set((state.master?.exportedIds || []).map(value => String(value).toUpperCase()));
  return {
    'référentiel Business Roles SAP': state.businessRoleRegistry.ids,
    'objets du système client': new Set(state.clientModel?.roles.map(role => role.id) || []),
    'réservations de la session': new Set([...state.reservedRoleIds].filter(id => !ownExports.has(id)))
  };
}
function roleIdCheck(id, peerIds = []) {
  return checkRoleIdAvailability(id, { ...idSources(id), 'rôles de la proposition': new Set(peerIds) });
}
function idStatusHtml(id, peerIds = []) {
  const result = roleIdCheck(id, peerIds);
  if (result.available) return `<div class="id-check good"><b>✓ ID disponible</b><small>Contrôlé contre le dernier référentiel SAP importé et les réservations de la session.</small></div>`;
  const reason = result.invalid ? 'Convention invalide' : `Conflit : ${result.conflicts.join(', ')}`;
  return `<div class="id-check bad"><b>✕ ID indisponible</b><small>${esc(reason)}</small></div>`;
}

function setPage(page) { state.page = page; state.selected = null; render(); }
function toast(message) { state.toast = message; render(); setTimeout(() => { state.toast = ''; render(); }, 2600); }
function navHtml() { return nav.map(([group, items]) => `<div class="navgroup">${group}</div>${items.map(([id,ico,label]) => `<button class="navbtn ${state.page===id?'active':''}" data-route="${id}"><span class="ico">${ico}</span><span>${label}</span>${id==='validation'&&state.master?`<small class="nav-state ${statusTone(state.master.validation.status)}">${currentStepIndex(state.master.validation.status)+1}/4</small>`:''}</button>`).join('')}`).join(''); }
function shell(content) {
  const [title] = pages[state.page];
  return `<div class="shell"><aside class="sidebar"><div class="brand"><div class="brandmark">RE</div><div><h1>Role Engineering Studio</h1><small>SAP Public Cloud</small></div></div>${navHtml()}</aside><main class="main"><header class="topbar"><div class="crumb">${esc(title)}</div><div class="actions"><span class="version">V0.5.0 CORRECTED TEST</span><span class="status ${systemReady()&&governanceReady()?'good':'warn'}"><span class="dot"></span>${systemReady()&&governanceReady()?'GOVERNED DATA READY':'Governed data required'}</span><span class="status ${state.clientModel?.stats.classifiedCatalogs?'good':'warn'}"><span class="dot"></span>${state.clientModel?.stats.classifiedCatalogs?`${fmt(state.clientModel.stats.classifiedCatalogs)} FUE · ${fmt(state.clientModel.stats.addOnCatalogs)} add-on`:'Price Category missing'}</span></div></header><section class="content">${content}</section></main>${state.toast?`<div class="toast">${esc(state.toast)}</div>`:''}${state.progress?progressModal():''}</div>`;
}
function progressModal() { return `<div class="modal-backdrop"><div class="modal"><h3>${esc(state.progress.title)}</h3><p class="muted">${esc(state.progress.label)}</p><div class="progress"><span style="width:${state.progress.percent}%"></span></div><p><b>${state.progress.percent}%</b></p></div></div>`; }
function pageHead(title, subtitle, actions='') { return `<div class="pagehead"><div><h2>${esc(title)}</h2><p>${subtitle}</p></div>${actions?`<div class="actions">${actions}</div>`:''}</div>`; }

function refreshClientModel() {
  state.clientModel = buildClientSystemModel(state.clientRoleCatalog, state.clientIam, state.catalogMetadata, state.catalogRestrictions);
  state.clientContext = null;
  state.objectCache = {};
  if (!state.clientModel || !state.dataset) return;
  const pairApps = new Map(), roleApps = new Map(), catalogApps = new Map();
  for (const app of state.dataset.applications) {
    app.systemAvailable = false;
    for (const roleId of app.roles) for (const catalogId of app.catalogs) {
      const key = `${roleId}::${catalogId}`;
      if (!state.clientModel.pairKeys.has(key)) continue;
      app.systemAvailable = true;
      if (!pairApps.has(key)) pairApps.set(key, []);
      pairApps.get(key).push(app);
      if (!roleApps.has(roleId)) roleApps.set(roleId, []);
      roleApps.get(roleId).push(app);
      if (!catalogApps.has(catalogId)) catalogApps.set(catalogId, []);
      catalogApps.get(catalogId).push(app);
    }
  }
  const cleanMap = map => new Map([...map].map(([key, apps]) => [key, uniq(apps)]));
  state.clientContext = { pairApps: cleanMap(pairApps), roleApps: cleanMap(roleApps), catalogApps: cleanMap(catalogApps) };
}
function isAppSystemAvailable(app) {
  if (!systemReady()) return true;
  if (typeof app.systemAvailable === 'boolean') return app.systemAvailable;
  return app.roles.some(role => app.catalogs.some(catalog => state.clientModel.pairKeys.has(`${role}::${catalog}`)));
}

function readiness() {
  const provisioned = systemReady();
  const items = [
    ['1','SAP Client Provisioning',provisioned?`${fmt(state.clientModel.stats.roles)} rôles · ${fmt(state.clientModel.stats.catalogs)} catalogues`:'2 exports système requis',provisioned,false],
    ['2','Catalog Price Categories',state.catalogMetadata?`${fmt(state.clientModel?.stats.classifiedCatalogs)} FUE · ${fmt(state.clientModel?.stats.addOnCatalogs)} add-on`:'Business Catalog Price Category requis',!!state.catalogMetadata,false],
    ['3','Catalog Restrictions',state.catalogRestrictions?`${fmt(state.clientModel?.stats.restrictionObjects)} objets`:'Lien Catalog → restrictions requis',!!state.catalogRestrictions,false],
    ['4','Business Profile',state.profile?`${state.profile.responsibilities.length} responsabilités · ${state.profile.roleIds.length} rôles`:'Profil métier requis',!!state.profile,false],
    ['5','Business Role IDs',state.businessRoleRegistry.ids.size?`${fmt(state.businessRoleRegistry.ids.size)} IDs contrôlables`:'Import requis avant export',!!state.businessRoleRegistry.ids.size,false]
  ];
  return `<div class="readiness">${items.map(([n,label,sub,ready,optional])=>`<div class="readyitem"><span class="status ${ready?'good':optional?'':'warn'}"><span class="dot"></span>${ready?'READY':optional?'OPTIONAL':'MISSING'}</span><strong>${n}. ${label}</strong><small>${esc(sub)}</small></div>`).join('')}</div>`;
}
function dashboardPage() {
  const cm = state.clientModel?.stats;
  return pageHead('Project Dashboard','Préparation du projet avant la conception des rôles SAP.') +
   `<div class="card"><h3>Project Data Readiness</h3>${readiness()}</div>
    <div class="grid five" style="margin-top:16px">${[
       ['Business Profiles',state.profile?1:0],['System Catalogs',cm?.catalogs],['FUE Catalogs classified',cm?.classifiedCatalogs],['Advanced Catalogs',cm?.advancedCatalogs],['Individual Pricing add-ons',cm?.addOnCatalogs]
    ].map(([l,v])=>`<div class="card kpi"><div class="label">${l}</div><div class="value">${v===undefined?'—':typeof v==='number'?fmt(v):esc(v)}</div><div class="label">${systemReady()?'Périmètre système exploitable':'En attente des exports système'}</div></div>`).join('')}</div>
     <div class="grid two" style="margin-top:16px"><div class="card"><h3>Hiérarchie de confiance</h3><div class="ruleband"><div class="rule"><b>Exports système client</b><br><small>Rôles, catalogues, IAM Apps et objets de restriction réellement provisionnés</small></div><div class="rule no"><b>Price Category par Business Catalog ID</b><br><small>Source autoritaire FUE ; Individual Pricing reste hors hiérarchie</small></div></div></div><div class="card"><h3>Modèle fonctionnel consolidé</h3><p><b>Profil métier ≠ rôle SAP</b> : un profil porte le besoin et peut recevoir plusieurs rôles.</p><p><b>Role Strategy</b> = Master + Derived ou Standalone.</p><p><b>FUE</b> = Self-Service &lt; Core &lt; Advanced ; add-ons signalés séparément.</p><p class="muted">Validation Business Process Owner puis IAM Administrator avant export XML.</p></div></div>`;
}

function sourceBlock(title, description, data, stats, inputId, buttonLabel) {
  return `<div class="source-block"><div><h4>${title}</h4><p>${description}</p>${data?`<div class="meta"><span class="status good"><span class="dot"></span>LOADED</span><span>${esc(data.fileName)}</span>${stats}</div>`:`<div class="notice warn">Import requis pour autoriser la conception des rôles Master.</div>`}</div><div class="actions"><label class="btn primary filelabel">${data?'Remplacer':buttonLabel}<input id="${inputId}" type="file" accept=".xlsx,.xlsm" /></label>${data?`<button class="btn danger" data-remove-system="${inputId}">Supprimer</button>`:''}</div></div>`;
}
function provisioningInputCard() {
  const rc = state.clientRoleCatalog, iam = state.clientIam, prices=state.catalogMetadata, restrictions=state.catalogRestrictions;
  return `<div class="card input-card"><div class="step">1</div><div><h3>SAP Client Provisioning & Catalog Governance <span class="status ${systemReady()&&governanceReady()?'good':'warn'}">${systemReady()&&governanceReady()?'AUTHORITATIVE':'REQUIRED'}</span></h3><p>Les relations système restent la preuve de provisioning. Les Price Categories et objets de restriction sont joints exclusivement par <b>Business Catalog ID</b>.</p><div class="source-stack">${sourceBlock('Role Templates → Business Catalogs','Libellés et relations exactes du système client. La classification FUE n’est plus déduite de ce fichier.',rc,rc?`<span>${fmt(rc.stats.roles)} templates</span><span>${fmt(rc.stats.catalogs)} catalogues</span>`:'','system-role-catalog','Importer rôles/catalogues')}${sourceBlock('Role Templates → Business Catalogs → IAM Apps','Applications IAM et variantes d’autorisation réellement provisionnées.',iam,iam?`<span>${fmt(iam.stats.applications)} IAM Apps</span><span>${fmt(iam.stats.relationships)} relations</span>`:'','system-iam','Importer applications IAM')}${sourceBlock('Business Catalog Price Categories','Source FUE autoritaire : Business Catalog ID + Business Catalog Price Category. Hiérarchie Self-Service < Core < Advanced ; Individual Pricing (Add on) traité séparément.',prices,prices?`<span>${fmt(prices.stats.catalogs)} catalogues tarifés</span><span>${fmt(prices.stats.categoryCounts?.['Individual Pricing (Add on)'])} add-ons</span>`:'','catalog-metadata','Importer Price Categories')}${sourceBlock('Business Catalog → Restriction Objects','Restriction Type ID, champ et droits Read / Write / Value Help utilisés pour les Derived Roles.',restrictions,restrictions?`<span>${fmt(restrictions.stats.relationships)} relations</span><span>${fmt(restrictions.stats.restrictionObjects)} objets</span>`:'','catalog-restrictions','Importer restrictions')}</div></div><div></div></div>`;
}
function refInputCard() {
  const ds = state.dataset;
  return `<div class="card input-card"><div class="step">2</div><div><h3>SAP Reference Library</h3><p>Source SAP publique complémentaire. Les 74 colonnes sont conservées ; l’interface ne montre que les données utiles.</p><a class="source-link" href="${officialSource}" target="_blank" rel="noreferrer">↗ Bibliothèque de références d’applications SAP Fiori - SAP Public ALM</a>${ds?`<div class="meta"><span class="status good"><span class="dot"></span>LOADED</span><span>${esc(ds.fileName)}</span><span>Release <b>${esc(ds.release)}</b></span><span>${fmt(ds.stats.rows)} lignes × ${fmt(ds.stats.columns)} colonnes</span></div><div class="statsline"><span><b>${fmt(ds.stats.applications)}</b> Apps</span><span><b>${fmt(ds.stats.catalogs)}</b> Catalogues</span><span><b>${fmt(ds.stats.roles)}</b> Templates SAP</span><span><b>${fmt(ds.stats.roleDescriptionMismatches)}</b> écarts rôle/libellé</span></div>`:`<div class="notice warn" style="margin-top:12px">Aucune référence SAP publique chargée.</div>`}</div><div class="actions"><label class="btn primary filelabel">${ds?'Remplacer':'Importer AppList'}<input id="ref-file" type="file" accept=".xlsx,.xlsm" /></label>${ds?'<button class="btn danger" id="remove-ref">Supprimer</button>':''}</div></div>`;
}
function scopeInputCard() {
  const sc = state.scope;
  return `<div class="card input-card"><div class="step">2</div><div><h3>Project Scoping</h3><p>Liste des Scope Items client conservée pour définir les responsabilités du profil et la traçabilité métier.</p>${sc?`<div class="meta"><span class="status good"><span class="dot"></span>LOADED</span><span>${esc(sc.fileName)}</span><span><b>${fmt(sc.count)}</b> Scope Items uniques</span></div><div class="pillrow">${sc.items.slice(0,12).map(x=>`<span class="pill scope">${esc(x.id)} · ${esc(x.name)}</span>`).join('')}${sc.count>12?`<span class="pill">+${sc.count-12}</span>`:''}</div>`:`<div class="notice warn">Chargez le PDF SAP Selected Scope, ou un fichier CSV/TXT/JSON contenant les codes.</div>`}</div><div class="actions"><label class="btn primary filelabel">${sc?'Remplacer':'Importer Scoping'}<input id="scope-file" type="file" accept=".pdf,.csv,.txt,.json" /></label>${sc?'<button class="btn danger" id="remove-scope">Supprimer</button>':''}</div></div>`;
}
function businessRoleRegistryCard() {
  const registry=state.businessRoleRegistry;
  return `<div class="card input-card"><div class="step">3</div><div><h3>SAP Business Role ID Registry <span class="status ${registry.ids.size?'good':'warn'}">${registry.ids.size?'CONTROL ACTIVE':'REQUIRED FOR EXPORT'}</span></h3><p>Importez la dernière photographie des Business Roles existants. Formats acceptés : export XML SAP, CSV ou TXT. Le Studio bloque les collisions avec les IDs importés et ceux déjà réservés pendant la session.</p>${registry.ids.size?`<div class="meta"><span class="status good"><span class="dot"></span>LOADED</span><span>${esc(registry.fileName)}</span><span><b>${fmt(registry.ids.size)}</b> IDs uniques</span></div>`:`<div class="notice warn">Le design reste possible, mais l’export XML est bloqué sans référentiel SAP.</div>`}</div><div class="actions"><label class="btn primary filelabel">${registry.ids.size?'Remplacer':'Importer les IDs'}<input id="business-role-registry" type="file" accept=".xml,.csv,.txt" /></label>${registry.ids.size?'<button class="btn danger" id="remove-business-role-registry">Supprimer</button>':''}</div></div>`;
}
function placeholderInput(n,title,optional,description) { return `<div class="card input-card"><div class="step">${n}</div><div><h3>${title} ${optional?'<span class="status">OPTIONAL</span>':''}</h3><p>${description}</p><span class="status ${optional?'':'warn'}"><span class="dot"></span>${optional?'NOT LOADED':'MISSING'}</span></div><div><button class="btn" disabled>À venir</button></div></div>`; }
function inputsPage() { return pageHead('Data Inputs','La Data Foundation sépare provisioning, gouvernance des catalogues, scoping et contrôle des IDs.') + `<div class="stack">${provisioningInputCard()}${scopeInputCard()}${businessRoleRegistryCard()}${placeholderInput(4,'Organizational Values',true,'Valeurs proposées pour les objets de restriction des Derived Roles.')}${placeholderInput(5,'SoD Rules',true,'Ruleset client pour les conflits et actions critiques.')}</div>`; }

function profilePage() {
  const p=state.profile,scopeItems=(state.scope?.items||[]).slice(0,60),locked=!!state.master&&isDesignLocked(state.master.validation);
  const responsibilities=scopeItems.length?scopeItems.map(item=>({id:item.id,label:`${item.id} · ${item.name}`})):['Order Management','Delivery Management','Billing & Returns','Business Analytics'].map((label,index)=>({id:`R${index+1}`,label}));
  return pageHead('Business Profile Designer','Étape principale : définir le besoin métier avant de sélectionner une stratégie ou un rôle SAP.',`<button class="btn primary" data-route="reference">Generate Role Proposal</button>`)+`${locked?`<div class="notice workflow-lock"><b>🔒 Profil verrouillé.</b> Il fait partie de la signature de validation du rôle actif.</div>`:''}`+
    `<div class="profile-principle"><div><span class="profile-icon">♙</span><div><b>Profil métier</b><p>Responsabilités, population et ownership. Un profil peut recevoir plusieurs rôles.</p></div></div><span class="profile-arrow">→</span><div><span class="role-icon">▣</span><div><b>Rôle SAP</b><p>Objet technique : stratégie, catalogues, restrictions, validation et XML.</p></div></div></div>
    <div class="profile-layout"><aside class="card profile-summary"><span class="status good">ACTIVE BUSINESS PROFILE</span><h3>${esc(p.name)}</h3><span class="id">${esc(p.id)}</span><dl class="kv"><dt>Department</dt><dd>${esc(p.department)}</dd><dt>Owner</dt><dd>${esc(p.owner)}</dd><dt>Responsibilities</dt><dd>${fmt(p.responsibilities.length)}</dd><dt>Assigned roles</dt><dd>${fmt(p.roleIds.length)}</dd></dl><div class="detail-section"><h4>Rôles associés</h4>${p.roleIds.map(id=>`<div class="profile-role-link"><span class="mono">${esc(id)}</span></div>`).join('')||'<p class="muted">Aucun rôle technique généré.</p>'}</div></aside>
    <section class="card profile-workspace"><div class="grid two"><div class="field"><label>Business Profile ID</label><input id="profile-id" value="${esc(p.id)}" ${locked?'disabled':''}/></div><div class="field"><label>Profile name</label><input id="profile-name" value="${esc(p.name)}" ${locked?'disabled':''}/></div><div class="field"><label>Department</label><input id="profile-department" value="${esc(p.department)}" ${locked?'disabled':''}/></div><div class="field"><label>Business owner</label><input id="profile-owner" value="${esc(p.owner)}" ${locked?'disabled':''}/></div></div><div class="field" style="margin-top:14px"><label>Description</label><textarea id="profile-description" ${locked?'disabled':''}>${esc(p.description)}</textarea></div><div class="responsibility-head"><div><h3>Business responsibilities</h3><p>Sélectionnez le besoin métier ; le rôle technique sera proposé ensuite.</p></div><span>${fmt(p.responsibilities.length)} selected</span></div><div class="responsibility-grid">${responsibilities.map(item=>`<label class="responsibility-card ${p.responsibilities.includes(item.label)?'selected':''}"><input type="checkbox" data-profile-responsibility="${esc(item.label)}" ${p.responsibilities.includes(item.label)?'checked':''} ${locked?'disabled':''}/><span><b>${esc(item.label)}</b><small>${scopeItems.length?'Project Scope Item':'Business responsibility'}</small></span></label>`).join('')}</div><div class="actions profile-actions"><button class="btn" id="save-profile" ${locked?'disabled':''}>Save Profile</button><button class="btn primary" data-route="reference">Continue to Role Proposal</button></div></section></div>`;
}

function filteredApps() {
  if (!state.dataset) return [];
  const q = state.query.trim().toLowerCase();
  return state.dataset.applications.filter(app => {
    if (state.systemOnly && !isAppSystemAvailable(app)) return false;
    if (state.scopeRelated && !isAppInScope(app)) return false;
    if (state.domain !== 'all' && !app.domains.includes(state.domain)) return false;
    if (state.status !== 'all' && app.status !== state.status) return false;
    if (state.scopeFilter !== 'all' && !app.scopeItems.some(s => s.id === state.scopeFilter)) return false;
    return !q || [app.id,app.name,app.subtitle,app.description,...app.catalogs,...app.roles,...app.spaces,...app.pages,...app.scopeItems.map(s=>`${s.id} ${s.label}`)].join(' ').toLowerCase().includes(q);
  });
}
function publicAppsForRole(roleId) { return state.clientContext?.roleApps.get(roleId) || []; }
function publicAppsForCatalog(catalogId) { return state.clientContext?.catalogApps.get(catalogId) || []; }
function publicAppsForIam(app) {
  const list = [];
  for (const content of state.clientModel?.content.filter(x => x.appId === app.id) || []) for (const roleId of content.roleIds) list.push(...(state.clientContext?.pairApps.get(`${roleId}::${content.catalogId}`) || []));
  return uniq(list);
}
function systemIndex(type) {
  if (!systemReady()) return null;
  if (type === 'role') return state.clientModel.roles.map(role => ({ ...role, type, apps: publicAppsForRole(role.id), catalogs: role.catalogIds, roles: [role.id], systemApps: role.appIds.length }));
  if (type === 'catalog') return state.clientModel.catalogs.map(cat => ({ ...cat, type, apps: publicAppsForCatalog(cat.id), catalogs: [cat.id], roles: cat.roleIds, systemApps: cat.appIds.length }));
  if (type === 'iam') return state.clientModel.applications.map(app => ({ ...app, type, apps: publicAppsForIam(app), catalogs: app.catalogIds, roles: app.roleIds, systemApps: 1 }));
  return null;
}
function indexFor(type) {
  let list = systemIndex(type) || buildObjectIndex(state.dataset,type);
  const q = state.query.trim().toLowerCase();
  return list.map(item => {
    const scopeIds = uniq(item.apps.flatMap(app => app.scopeItems?.map(s=>s.id) || []));
    const domains = uniq(item.apps.flatMap(app => app.domains || []));
    return { ...item, scopeIds, domains };
  }).filter(item => {
    if (state.systemOnly && !['role','catalog','iam'].includes(type) && !item.apps.some(isAppSystemAvailable)) return false;
    if (state.scopeRelated && !item.apps.some(isAppInScope)) return false;
    if (state.domain !== 'all' && !item.domains.includes(state.domain)) return false;
    if (state.status !== 'all' && !item.apps.some(a => a.status === state.status)) return false;
    if (state.scopeFilter !== 'all' && !item.scopeIds.includes(state.scopeFilter)) return false;
    return !q || [item.id,item.name,...item.catalogs,...item.roles,...item.scopeIds,...item.apps.flatMap(a=>[a.id,a.name])].join(' ').toLowerCase().includes(q);
  });
}
function filterOptions() {
  const ds = state.dataset, domains = uniq(ds?.applications.flatMap(a=>a.domains) || []).sort(), statuses = uniq(ds?.applications.map(a=>a.status) || []).sort(), scopes = new Map();
  ds?.applications.forEach(a=>a.scopeItems.forEach(s=>s.id && !scopes.has(s.id) && scopes.set(s.id,s.label)));
  return {domains,statuses,scopes:[...scopes.entries()].sort((a,b)=>a[0].localeCompare(b[0]))};
}
function toolbarHtml() {
  const {domains,statuses,scopes} = filterOptions();
  return `<div class="toolbar"><div class="field searchbox"><label>Search</label><input id="search" value="${esc(state.query)}" placeholder="App, catalogue, rôle SAP, IAM App…" /></div><div class="field"><label>System Available</label><div class="toggle-wrap"><button id="system-toggle" class="toggle ${state.systemOnly?'on':''}" ${systemReady()?'':'disabled'} aria-pressed="${state.systemOnly}"><span></span></button><b>${state.systemOnly?'ON':'OFF'}</b></div></div><div class="field"><label>Scope Related</label><div class="toggle-wrap"><button id="scope-toggle" class="toggle ${state.scopeRelated?'on':''}" ${state.scope?'':'disabled'} aria-pressed="${state.scopeRelated}"><span></span></button><b>${state.scopeRelated?'ON':'OFF'}</b></div></div><div class="field"><label>Business Domain</label><select id="domain-filter"><option value="all">All</option>${domains.map(v=>`<option ${state.domain===v?'selected':''}>${esc(v)}</option>`).join('')}</select></div><div class="field"><label>Scope Item</label><select id="scope-filter"><option value="all">All</option>${scopes.map(([id,label])=>`<option value="${esc(id)}" ${state.scopeFilter===id?'selected':''}>${esc(id)} · ${esc(label)}</option>`).join('')}</select></div><div class="field"><label>Status</label><select id="status-filter"><option value="all">All</option>${statuses.map(v=>`<option ${state.status===v?'selected':''}>${esc(v)}</option>`).join('')}</select></div></div>`;
}

function systemToolbarHtml() {
  return `<div class="toolbar system-toolbar"><div class="field searchbox"><label>Search provisioned objects</label><input id="search" value="${esc(state.query)}" placeholder="Role Template, Business Catalog, IAM App…" /></div><div class="notice"><b>Operational perimeter</b><br>Only objects found in the SAP client exports are displayed.</div></div>`;
}
function appResult(app,index) {
  const inScope=isAppInScope(app), available=isAppSystemAvailable(app);
  return `<div class="result ${state.selected?.kind==='app'&&state.selected.index===index?'selected':''}" data-select-kind="app" data-select-id="${index}"><div><span class="id">${esc(app.id)}</span><h4>${esc(app.name)}</h4><div class="subline">${esc(app.catalogs[0]||'No Business Catalog')} · ${esc(app.technology||'UI technology not specified')}</div><div class="pillrow">${systemReady()?`<span class="pill ${available?'scope':'out'}">${available?'SYSTEM AVAILABLE':'REFERENCE ONLY'}</span>`:''}<span class="pill ${inScope?'scope':'out'}">${inScope?'IN PROJECT SCOPE':'OUT OF SCOPE'}</span>${app.status?`<span class="pill">${esc(app.status)}</span>`:''}</div></div><div>›</div></div>`;
}
function objectLabel(type) { return type==='role'?'SAP Role Template':type==='catalog'?'Business Catalog':type==='iam'?'IAM Application':type==='space'?'Space':'Page'; }
function objectResult(item,index) {
  const inCount=item.apps.filter(isAppInScope).length, relevance=item.apps.length?Math.round(inCount/item.apps.length*100):0;
  const relationSummary = state.refType==='iam'
    ? `${fmt(item.catalogs.length)} Catalogues · ${fmt(item.roles.length)} Templates`
    : state.refType==='catalog'
      ? `${fmt(item.roles.length)} Role Templates · ${fmt(item.systemApps||0)} IAM Apps système`
      : `${fmt(item.catalogs.length)} Catalogues · ${fmt(item.systemApps||0)} IAM Apps système`;
  return `<div class="result ${state.selected?.kind===state.refType&&state.selected.index===index?'selected':''}" data-select-kind="${state.refType}" data-select-id="${index}"><div><span class="id">${esc(item.id)}</span><h4>${esc(item.name||objectLabel(state.refType))}</h4><div class="subline">${relationSummary}</div>${state.refType==='catalog'?catalogLicenseLine(item.id):`<div class="pillrow">${item.domains.slice(0,2).map(v=>`<span class="pill">${esc(v)}</span>`).join('')}</div>`}</div><div>›</div></div>`;
}
function detailApp(app) {
  return `<div class="card detail"><span class="id">${esc(app.id)}</span><h3>${esc(app.name)}</h3><div class="pillrow"><span class="status ${app.status==='Available'?'good':app.status==='Deprecated'?'warn':''}"><span class="dot"></span>${esc(app.status||'Unknown')}</span>${systemReady()?`<span class="status ${isAppSystemAvailable(app)?'good':'warn'}">${isAppSystemAvailable(app)?'SYSTEM AVAILABLE':'REFERENCE ONLY'}</span>`:''}</div><div class="detail-section"><h4>Role Engineering</h4><dl class="kv"><dt>Business Catalog</dt><dd>${app.catalogs.map(v=>`<div class="catalog-relation"><span class="mono">${esc(v)}</span>${systemReady()?catalogLicenseLine(v):''}</div>`).join('')||'—'}</dd><dt>Scope Item</dt><dd>${app.scopeItems.map(v=>`${esc(v.id)} · ${esc(v.label)}`).join('<br>')||'—'}</dd><dt>SAP Role</dt><dd>${app.roleRelations.map(v=>`<div><span class="mono">${esc(v.id)}</span><br><small>${esc(v.name)}</small></div>`).join('')||'—'}</dd></dl></div><div class="detail-section"><h4>Launchpad</h4><dl class="kv"><dt>Space</dt><dd>${app.spaces.map(esc).join('<br>')||'—'}</dd><dt>Page</dt><dd>${app.pages.map(esc).join('<br>')||'—'}</dd></dl></div><div class="detail-section"><h4>Release</h4><b>${esc(app.release||state.dataset.release)}</b></div></div>`;
}
function detailObject(item) {
  const inCount=item.apps.filter(isAppInScope).length;
  const relatedCatalogs = (state.refType==='catalog' ? [item.id] : item.catalogs).slice(0,30);
  const catalogLevels = relatedCatalogs.map(id=>{const catalog=state.clientModel?.catalogMap.get(id);return {id,level:catalog?.licenseLevel||'Unclassified',isAddOn:catalog?.isAddOn===true,priceCategory:catalog?.priceCategory||'Unclassified'};});
  const effectiveLicense = highestLicense(catalogLevels.map(x=>x.level));
  const catalogSection = relatedCatalogs.length ? `<div class="detail-section"><h4>Business Catalogs · Price Categories</h4><div class="catalog-license-list">${catalogLevels.map(x=>`<div class="catalog-license-row"><span class="mono">${esc(x.id)}</span>${x.isAddOn?'<span class="pill addon">ADD-ON</span>':licenseBadge(x.level)}</div>`).join('')}</div>${(state.refType!=='catalog'&&item.catalogs.length>30)?`<p class="footer-note">${fmt(item.catalogs.length-30)} catalogues supplémentaires.</p>`:''}</div>` : '';
  return `<div class="card detail"><span class="id">${esc(item.id)}</span><h3>${esc(item.name||objectLabel(state.refType))}</h3>${state.refType==='catalog'?catalogLicenseLine(item.id):`<div class="catalog-license-line effective"><span class="catalog-license-label">Niveau FUE effectif</span>${licenseBadge(effectiveLicense)}</div>`}<div class="detail-section"><h4>System Relations</h4><dl class="kv"><dt>Applications IAM</dt><dd>${fmt(item.systemApps||0)}</dd><dt>Catalogues</dt><dd>${fmt(item.catalogs.length)}</dd><dt>Niveau de licence FUE</dt><dd><b>${esc(state.refType==='catalog'?licenseLevelForCatalog(item.id):effectiveLicense)}</b></dd></dl></div>${catalogSection}<details class="detail-section provisioned-drill"><summary>Drill-down IAM Apps · ${fmt(item.apps.length)}</summary>${item.apps.slice(0,15).map(a=>`<div class="subline"><span class="id">${esc(a.id)}</span> ${esc(a.name)}</div>`).join('')||'<p class="muted">Aucune application publique reliée.</p>'}</details>${state.refType==='role'?`<div class="detail-section"><button class="btn primary" data-use-role="${esc(item.id)}">Create Role Proposal</button></div>`:''}</div>`;
}
function referencePage() {
  if (!systemReady()) return pageHead('System Object Library','Les recherches opérationnelles dépendent uniquement des exports système client.')+`<div class="empty"><div class="big">⌕</div><h3>No provisioned system data</h3><p>Importez d’abord les deux exports SAP client.</p><button class="btn primary" data-route="inputs">Open Data Inputs</button></div>`;
  if (!['role','catalog','iam'].includes(state.refType)) state.refType='role';
  const list=indexFor(state.refType), max=60;
  const selectedItem=state.selected?.kind===state.refType?list[state.selected.index]:null;
  const governanceNotice=!governanceReady()?'<div class="notice warn"><b>Role proposal blocked.</b> Importez Business Catalog Price Categories et Business Catalog Restrictions dans Data Inputs.</div>':'';
  const distribution = state.refType==='catalog' ? [...['Self-Service','Core','Advanced','Unclassified'].map(level=>{const count=list.filter(item=>!state.clientModel.catalogMap.get(item.id)?.isAddOn&&licenseLevelForCatalog(item.id)===level).length;return `<div class="license-summary-item"><span>${esc(level)}</span>${licenseBadge(level)}<b>${fmt(count)}</b></div>`;}),`<div class="license-summary-item addon"><span>Individual Pricing</span><span class="pill addon">ADD-ON</span><b>${fmt(list.filter(item=>state.clientModel.catalogMap.get(item.id)?.isAddOn).length)}</b></div>`].join('') : '';
  return pageHead('System Object Library','Le système client définit l’intégralité du périmètre exploitable pour le Role Design.','<span class="status good"><span class="dot"></span>System perimeter enforced</span>')+governanceNotice+systemToolbarHtml()+
    `<div class="tabs">${[['role','SAP Role Templates'],['catalog','Business Catalogs'],['iam','IAM Apps']].map(([id,l])=>`<button class="tab ${state.refType===id?'active':''}" data-ref-type="${id}">${l}</button>`).join('')}</div>${distribution?`<div class="card license-summary"><div><h3>Business Catalog Price Categories</h3><p>Hiérarchie FUE : Self-Service &lt; Core &lt; Advanced. Individual Pricing est affiché séparément et ne modifie pas le maximum FUE.</p></div><div class="license-summary-grid">${distribution}</div></div>`:''}<div class="library-layout"><div><div class="result-head"><span><b>${fmt(list.length)}</b> résultats</span><span>${state.refType==='catalog'?'Price Category par Business Catalog ID':'Provisioned objects only'}</span></div><div class="results">${list.slice(0,max).map((x,i)=>objectResult(x,i)).join('')||'<div class="empty">Aucun résultat avec les filtres actuels.</div>'}</div>${list.length>max?`<p class="footer-note">Affichage des ${max} premiers résultats. Affinez la recherche.</p>`:''}</div><div>${selectedItem?detailObject(selectedItem):`<div class="card detail"><h3>Object details</h3><p class="muted">Sélectionnez un résultat ; les IAM Apps restent en drill-down fermé par défaut.</p></div>`}</div></div>`;
}

function useRole(roleId) {
  if (!state.profile) return toast('Définissez d’abord un profil métier.');
  if (!systemReady()||!governanceReady()) return toast('Les exports système, Price Categories et restrictions sont requis avant la création d’une proposition.');
  const role=state.clientModel.roleMap.get(roleId);
  if (!role) return toast('SAP Role Template introuvable dans le système client.');
  const base=roleId.replace(/^SAP_BR_/,'').replace(/[^A-Z0-9]+/gi,'_').toUpperCase();
  const keys=state.clientModel.content.filter(item=>item.roleIds.includes(roleId)).map(item=>item.key);
  const standalone=/ADMIN|EXPERT|CONFIG/i.test(`${roleId} ${role.name}`);
  const masterName=suggestAvailableRoleId(`${standalone?'ZS':'ZM'}_${base}`,idSources());
  const derivedName=suggestAvailableRoleId(`ZD_${base}_FR`,{...idSources(),proposition:new Set([masterName])});
  state.master={referenceRole:roleId,referenceName:role.name,name:masterName,strategy:standalone?'STANDALONE':'MASTER_DERIVED',selectedCatalogIds:new Set(role.catalogIds),selectedKeys:new Set(keys),addMode:false,addQuery:'',licenseProposal:false,licenseSplit:false,createdAt:new Date().toISOString(),validation:createValidationWorkflow(),exportedIds:[]};
  state.derived.name=derivedName; state.page='master'; state.selected=null; render();
  toast(`${fmt(keys.length)} relations IAM proposées · stratégie ${standalone?'Standalone':'Master + Derived'}.`);
}
function roleDesignSignature() {
  if (!state.master) return '';
  return [state.profile.id,state.master.name,state.derived.name,state.master.strategy,state.master.licenseSplit?'SPLIT':'UNSPLIT',...[...(state.master.selectedCatalogIds||[])].sort(),...[...state.master.selectedKeys].sort(),...Object.entries(state.derived.restrictionValues).filter(([,value])=>String(value).trim()).sort().map(([key,value])=>`${key}=${value}`)].join('|');
}
function validRoleName() {
  if (!state.master) return false;
  return state.master.strategy==='MASTER_DERIVED'?/^ZM_[A-Z0-9_]+$/.test(state.master.name):/^Z[SRU]_[A-Z0-9_]+$/.test(state.master.name);
}
function editableDesign() { return !!state.master && !isDesignLocked(state.master.validation); }
function masterRows() { return state.master&&state.clientModel?state.clientModel.content.filter(item=>state.master.selectedKeys.has(item.key)):[]; }
function masterPublicApps() {
  const apps=[];
  for (const row of masterRows()) for (const roleId of row.roleIds) apps.push(...(state.clientContext?.pairApps.get(`${roleId}::${row.catalogId}`)||[]));
  return uniq(apps);
}
function masterSnapshot() {
  const rows=masterRows(), catalogs=uniq([...(state.master?.selectedCatalogIds||[]),...rows.map(x=>x.catalogId)]), iamApps=uniq(rows.map(x=>x.appId)), publicApps=masterPublicApps();
  const catalogLevels=catalogs.map(id=>{const catalog=state.clientModel?.catalogMap.get(id);return {id,level:catalog?.licenseLevel||'Unclassified',priceCategory:catalog?.priceCategory||'Unclassified',isAddOn:catalog?.isAddOn===true};});
  const effectiveLicense=highestLicense(catalogLevels.map(x=>x.level));
  const licenseDrivers=catalogLevels.filter(x=>!x.isAddOn&&x.level===effectiveLicense&&effectiveLicense!=='Unclassified');
  const addOnCatalogs=catalogLevels.filter(x=>x.isAddOn);
  const restrictionObjects=uniq(catalogs.flatMap(id=>(state.clientModel?.catalogMap.get(id)?.restrictionObjects||[]).map(item=>item.key))).map(key=>catalogs.flatMap(id=>state.clientModel?.catalogMap.get(id)?.restrictionObjects||[]).find(item=>item.key===key)).filter(Boolean);
  return {rows,catalogs,iamApps,publicApps,catalogLevels,effectiveLicense,licenseDrivers,addOnCatalogs,restrictionObjects,unclassifiedCatalogs:catalogLevels.filter(x=>!x.isAddOn&&x.level==='Unclassified')};
}
function xmlRoleDefinitions() {
  const m=state.master,snap=masterSnapshot();
  const fioriSpaces=uniq(snap.publicApps.flatMap(app=>app.spaces||[]));
  const catalogObjects=snap.catalogs.map(id=>state.clientModel.catalogMap.get(id)).filter(Boolean);
  const variants=roleVariantIds({masterId:m.name,derivedId:state.derived.name,strategy:m.strategy,split:m.licenseSplit,catalogs:catalogObjects});
  const validationNote=`Business profile ${state.profile.id} (${state.profile.name}). Validated by ${m.validation.functionalReviewer || 'Business Process Owner'} and ${m.validation.iamReviewer || 'IAM Administrator'}. Generated by Role Engineering Studio V0.5.0 CORRECTED TEST.`;
  return variants.map(variant=>{
    const catalogIds=variant.catalogs.map(catalog=>catalog.id),catalogSet=new Set(catalogIds);
    const apps=snap.rows.filter(row=>catalogSet.has(row.catalogId)).map(row=>({id:row.appId,catalogId:row.catalogId}));
    const restrictions=variant.kind==='DERIVED'?snap.restrictionObjects.filter(item=>catalogSet.has(item.catalogId)&&String(state.derived.restrictionValues[item.key]||'').trim()).map(item=>({...item,value:state.derived.restrictionValues[item.key]})):[];
    return {id:variant.id,description:`${m.referenceName || m.referenceRole} - ${variant.kind} ${variant.tier}`,longText:`${validationNote} Pricing treatment: ${variant.pricingTreatment}.`,catalogs:catalogIds,templateId:variant.kind==='DERIVED'?'':m.referenceRole,isMaster:variant.kind==='MASTER',masterRoleId:variant.masterRoleId||'',fioriSpaces,apps,restrictions};
  });
}
function exportIdResults() {
  if (!state.master) return [];
  const snap=masterSnapshot(),catalogs=snap.catalogs.map(id=>state.clientModel.catalogMap.get(id)).filter(Boolean);
  const ids=roleVariantIds({masterId:state.master.name,derivedId:state.derived.name,strategy:state.master.strategy,split:state.master.licenseSplit,catalogs}).map(item=>item.id);
  return ids.map((id,index)=>roleIdCheck(id,ids.filter((_,peerIndex)=>peerIndex!==index)));
}
function exportReadinessHtml() {
  const registryReady=state.businessRoleRegistry.ids.size>0,checks=exportIdResults(),idsReady=checks.every(check=>check.available);
  return `<div class="export-readiness"><h4>Export XML SAP</h4><div class="export-checks"><span class="status ${registryReady?'good':'warn'}">${registryReady?'✓':'!'} Référentiel SAP ${registryReady?'chargé':'manquant'}</span><span class="status ${idsReady?'good':'bad'}">${idsReady?'✓':'✕'} ${fmt(checks.length)} IDs ${idsReady?'disponibles':'en conflit'}</span><span class="status good">✓ Validation terminée</span></div><p>Format ABAP XML aligné sur <b>BusinessRole_B6Z.xml</b>. Le profil reste un objet fonctionnel du Studio ; les rôles, catalogues, applications, espaces, relations Master/Derived et valeurs de restriction configurées sont exportés. Les IDs techniques opaques restent vides plutôt que d’être inventés.</p>${registryReady?'':`<div class="notice warn">Importez d’abord la dernière liste des Business Roles SAP dans Data Inputs pour activer l’export.</div>`}${checks.map(check=>idStatusHtml(check.id,checks.filter(other=>other.id!==check.id).map(other=>other.id))).join('')}<div class="actions review-actions"><button class="btn" data-route="inputs">Open ID Registry</button><button class="btn primary" id="download-sap-xml" ${registryReady&&idsReady?'':'disabled'}>Download SAP XML</button></div></div>`;
}
function contentRow(row,selected=true,disabled=false) {
  return `<label class="content-row ${disabled?'locked-row':''}"><input type="checkbox" data-content-key="${esc(row.key)}" ${selected?'checked':''} ${disabled?'disabled':''}/><span><b>${esc(row.appId)}</b><br><small>${esc(row.appName||'IAM Application')}</small></span><span class="mono">${esc(row.transactions?.[0]||'')}</span></label>`;
}
function licenseProposalHtml(m,snap,locked=false) {
  if (snap.effectiveLicense!=='Advanced'&&!snap.addOnCatalogs.length) return '';
  const advanced=snap.catalogLevels.filter(x=>x.level==='Advanced').map(x=>x.id);
  const base=snap.catalogLevels.filter(x=>!x.isAddOn&&x.level!=='Advanced').map(x=>x.id);
  const addOn=snap.addOnCatalogs.map(x=>x.id);
  const stem=m.name.replace(/_(CORE|ADV|ADDON)$/,'').replace(/^Z[MSRU]_/,m.strategy==='MASTER_DERIVED'?'ZM_':'ZS_');
  return `<div class="card license-plan"><div class="pagehead compact"><div><h3>Profile-to-role license separation</h3><p>Le profil métier reste unique ; seuls les rôles techniques sont séparés.</p></div><button class="btn ${m.licenseSplit?'danger':'primary'}" id="apply-license-split" ${locked?'disabled':''}>${m.licenseSplit?'Cancel split':'Apply Core / Advanced split'}</button></div><div class="license-variants" style="margin-top:16px"><div class="role-variant core"><span class="status good">CORE POPULATION</span><h3>${esc(stem)}_CORE</h3><p>${fmt(base.length)} Self-Service/Core catalogs</p></div><div class="role-variant advanced"><span class="status bad">SELECTED USERS ONLY</span><h3>${esc(stem)}_ADV</h3><p>${fmt(advanced.length)} Advanced catalogs</p><div class="pillrow">${advanced.map(id=>`<span class="pill license-driver">${esc(id)}</span>`).join('')}</div></div>${addOn.length?`<div class="role-variant addon"><span class="status warn">INDIVIDUAL PRICING</span><h3>${esc(stem)}_ADDON</h3><p>${fmt(addOn.length)} add-on catalogs hors hiérarchie FUE</p><div class="pillrow">${addOn.map(id=>`<span class="pill addon">${esc(id)}</span>`).join('')}</div></div>`:''}</div><p class="footer-note"><b>${m.licenseSplit?'Split actif':'Proposition uniquement'}.</b> Le même profil <span class="mono">${esc(state.profile.id)}</span> reste associé à tous les rôles générés.</p></div>`;
}
function masterPage() {
  if (!state.master) return pageHead('Business Role Designer','Chaque rôle porte sa stratégie technique, son niveau de licence et son statut de validation.')+`<div class="ruleband"><div class="rule"><b>Role Strategy</b><br><small>Master + Derived ou Standalone</small></div><div class="rule no"><b>Validation gates</b><br><small>Fonctionnel puis IAM avant création</small></div></div><div class="empty"><div class="big">▣</div><h3>Aucun SAP Role Template sélectionné</h3><p>Choisissez un template présent dans les exports système client.</p><button class="btn primary" data-route="reference">Browse SAP Role Templates</button></div>`;
  const m=state.master,snap=masterSnapshot(),refRole=state.clientModel.roleMap.get(m.referenceRole);
  if (!m.validation) m.validation=createValidationWorkflow();
  const workflow=m.validation,locked=isDesignLocked(workflow);
  const catalogIds=snap.catalogs;
  const addQuery=m.addQuery.trim().toLowerCase();
  const additions=state.clientModel.content.filter(row=>!m.selectedKeys.has(row.key)&&(!addQuery||[row.appId,row.appName,row.catalogId,row.catalogName].join(' ').toLowerCase().includes(addQuery))).slice(0,60);
  const strategyLabel=m.strategy==='MASTER_DERIVED'?'Master + Derived':'Standalone';
   const warning=snap.effectiveLicense==='Advanced'?`<div class="notice license-warning"><b>⚠ Advanced license level detected.</b> ${fmt(snap.licenseDrivers.length)} Business Catalog(s) sont License Drivers. <button class="btn primary" id="toggle-license-proposal" ${locked?'disabled':''}>${m.licenseProposal?'Hide':'Analyze'} Core / Advanced split</button></div>`:'';
   const addOnNotice=snap.addOnCatalogs.length?`<div class="notice addon-notice"><b>Individual Pricing (Add on).</b> ${fmt(snap.addOnCatalogs.length)} catalogue(s) sont signalés séparément et ne relèvent pas le niveau FUE effectif.</div>`:'';
  const unclassified=snap.unclassifiedCatalogs.length?`<div class="notice warn"><b>Incomplete FUE classification:</b> ${fmt(snap.unclassifiedCatalogs.length)} selected catalog(s) have no recognized license level.</div>`:'';
  const validationNotice=locked?`<div class="notice workflow-lock"><b>🔒 Conception verrouillée — ${esc(statusLabel(workflow.status))}.</b> Les éléments soumis ne peuvent plus être modifiés. Utilisez Role Validation pour décider ou rouvrir le brouillon.</div>`:workflow.status===VALIDATION_STATUS.CHANGES_REQUESTED?`<div class="notice changes"><b>Corrections demandées.</b> Modifiez la proposition puis soumettez-la de nouveau.</div>`:'';
  const workflowActions=locked
    ? `<button class="btn primary" data-route="validation">Open Role Validation</button>`
    : `<button class="btn" id="save-master">Save Draft</button><button class="btn primary" id="submit-validation" ${snap.iamApps.length?'':'disabled'}>${workflow.status===VALIDATION_STATUS.CHANGES_REQUESTED?'Resubmit':'Submit for Validation'}</button><button class="btn" data-route="validation">Validation details</button>`;
  return pageHead('Business Role Designer','Construction d’un rôle métier à partir du contenu réellement provisionné.',`${workflowActions}<button class="btn" data-route="launchpad">Open Launchpad Designer</button>`)+
   `<div class="validation-strip"><span class="status ${statusTone(workflow.status)}"><span class="dot"></span>${esc(statusLabel(workflow.status))}</span><span>Profil : <b>${esc(state.profile.name)}</b></span><span>Gate 1 : Business Process Owner</span><span>Gate 2 : IAM Administrator</span></div>${validationNotice}<div class="ruleband"><div class="rule"><b>✓ Role Strategy</b><br><small>${strategyLabel}</small></div><div class="rule no"><b>FUE Effective Level</b><br><small>${esc(snap.effectiveLicense)} · ${fmt(snap.licenseDrivers.length)} License Driver(s)</small></div></div>${warning}${addOnNotice}${unclassified}${m.licenseProposal?licenseProposalHtml(m,snap,locked):''}<div class="designer"><aside class="card"><span class="status good">ROLE FOR BUSINESS PROFILE</span><h3 style="margin-top:12px">${esc(state.profile.name)}</h3><span class="id">${esc(state.profile.id)}</span><div class="field" style="margin-top:14px"><label>Role Strategy</label><select id="role-strategy" ${locked?'disabled':''}><option value="MASTER_DERIVED" ${m.strategy==='MASTER_DERIVED'?'selected':''}>Master + Derived</option><option value="STANDALONE" ${m.strategy==='STANDALONE'?'selected':''}>Standalone</option></select></div><div class="field" style="margin-top:14px"><label>Business Role Name</label><input id="master-name" value="${esc(m.name)}" ${locked?'disabled':''}/></div>${idStatusHtml(m.name,m.strategy==='MASTER_DERIVED'?[state.derived.name]:[])}${!locked&&!roleIdCheck(m.name,m.strategy==='MASTER_DERIVED'?[state.derived.name]:[]).available?'<button class="btn id-suggest" id="suggest-master-id">Proposer un ID disponible</button>':''}<p class="naming-help"><b>${m.strategy==='MASTER_DERIVED'?'Préfixe obligatoire : ZM_':'Préfixes Standalone : ZS_, ZR_ ou ZU_'}</b><br>Le profil exprime le besoin ; la stratégie appartient au rôle technique.</p><p class="muted">Reference</p><div class="mono">${esc(m.referenceRole)}</div><small>${esc(m.referenceName)}</small><div class="detail-section"><dl class="kv"><dt>Strategy</dt><dd><b>${strategyLabel}</b></dd><dt>FUE Level</dt><dd>${licenseBadge(snap.effectiveLicense)}</dd><dt>Add-ons</dt><dd>${fmt(snap.addOnCatalogs.length)}</dd><dt>Catalogs</dt><dd>${fmt(snap.catalogs.length)}</dd><dt>Validation</dt><dd><b>${esc(statusLabel(workflow.status))}</b></dd></dl></div>${m.strategy==='MASTER_DERIVED'?'<button class="btn" data-route="derived">Open Derived Role</button>':'<div class="notice"><b>Standalone:</b> no derived role is required.</div>'}</aside><div class="stack"><div class="card"><div class="pagehead compact"><div><h3>Business Catalogs</h3><p>Les applications sont masquées par défaut. Ouvrez un catalogue pour le drill-down IAM App.</p></div>${locked?'':'<button class="btn primary" id="toggle-add-content">'+(m.addMode?'Close':'Add Content')+'</button>'}</div></div>${catalogIds.map(catalogId=>{
     const cat=state.clientModel.catalogMap.get(catalogId), candidates=state.clientModel.content.filter(row=>row.catalogId===catalogId&&(row.roleIds.includes(m.referenceRole)||m.selectedKeys.has(row.key))), selectedCount=candidates.filter(row=>m.selectedKeys.has(row.key)).length;
     const level=cat?.licenseLevel||'Unclassified', driver=snap.licenseDrivers.some(x=>x.id===catalogId),expanded=state.expandedCatalogs.has(catalogId);
     const priceBadge=cat?.isAddOn?'<span class="pill addon">INDIVIDUAL PRICING · ADD-ON</span>':licenseBadge(level);
     return `<div class="card catalog ${driver?'license-driver-card':''} ${expanded?'expanded':''}"><div class="catalog-head"><button class="catalog-drill" data-toggle-catalog="${esc(catalogId)}" aria-expanded="${expanded}"><span class="drill-icon">${expanded?'−':'+'}</span><span><span class="id">${esc(catalogId)}</span><h4>${esc(cat?.name||'Business Catalog')}</h4><div class="pillrow">${priceBadge}${driver?'<span class="pill license-driver">LICENSE DRIVER</span>':''}<span class="pill">${fmt(cat?.restrictionObjects?.length)} restrictions</span></div><div class="subline">Business Catalog Price Category: ${esc(cat?.priceCategory||'Unclassified')} · ${fmt(selectedCount)} IAM Apps selected</div></span></button>${locked?'':`<button class="btn danger" data-remove-catalog="${esc(catalogId)}">Remove</button>`}</div>${expanded?`<div class="catalog-drilldown"><div class="drilldown-head"><b>IAM Apps</b><span>${fmt(selectedCount)} selected / ${fmt(candidates.length)} available</span></div><div class="content-list">${candidates.slice(0,100).map(row=>contentRow(row,m.selectedKeys.has(row.key),locked)).join('')}</div>${candidates.length>100?`<p class="footer-note">${fmt(candidates.length-100)} applications supplémentaires — utilisez Add Content pour une recherche précise.</p>`:''}</div>`:''}</div>`;
   }).join('')}${m.addMode&&!locked?`<div class="card add-panel"><h3>Add provisioned content</h3><div class="field"><label>Search system catalog or IAM App</label><input id="add-query" value="${esc(m.addQuery)}" placeholder="Catalog ID, IAM App ID or description" /></div><div class="add-results">${additions.map(row=>`<div class="add-result"><div><span class="id">${esc(row.catalogId)}</span><b>${esc(row.appId)}</b><small>${esc(row.appName)}</small></div><button class="btn" data-add-content="${esc(row.key)}">Add</button></div>`).join('')||'<div class="empty">Aucun contenu supplémentaire trouvé.</div>'}</div></div>`:''}</div></div>`;
}

function auditDate(value) {
  if (!value) return '—';
  try { return new Intl.DateTimeFormat('fr-FR',{dateStyle:'short',timeStyle:'short'}).format(new Date(value)); }
  catch { return value; }
}
function checklistHtml(items,values,prefix,disabled=false) {
  return `<div class="review-checklist">${items.map(([id,label])=>`<label><input type="checkbox" data-${prefix}-check="${id}" ${values?.[id]?'checked':''} ${disabled?'disabled':''}/><span>${esc(label)}</span></label>`).join('')}</div>`;
}
function workflowTimeline(workflow) {
  const active=currentStepIndex(workflow.status);
  return `<div class="workflow-timeline">${VALIDATION_STEPS.map((step,index)=>`<div class="workflow-step ${index<active?'done':index===active?'active':''}"><span class="step-index">${index<active?'✓':index+1}</span><div><b>${esc(step.label)}</b><small>${esc(step.owner)}</small></div></div>`).join('')}</div>`;
}
function validationDecisionPanel(workflow) {
  if (workflow.status===VALIDATION_STATUS.FUNCTIONAL_REVIEW) return `<div class="card review-panel"><span class="status warn">GATE 1</span><h3>Validation fonctionnelle</h3><p>Le Business Process Owner confirme que le rôle correspond au besoin métier avant passage à l’IAM.</p>${checklistHtml(FUNCTIONAL_CHECKS,workflow.functionalChecks,'functional')}<div class="grid two"><div class="field"><label>Business Process Owner *</label><input id="functional-reviewer" value="${esc(workflow.functionalReviewer)}" placeholder="Nom du valideur" /></div><div class="field"><label>Commentaire</label><textarea id="functional-comment" placeholder="Décision, réserve ou justification">${esc(workflow.functionalComment)}</textarea></div></div><div class="actions review-actions"><button class="btn danger" id="functional-request-changes">Request changes</button><button class="btn primary" id="functional-approve">Approve functional design</button></div></div>`;
  if (workflow.status===VALIDATION_STATUS.IAM_REVIEW) return `<div class="card review-panel"><span class="status warn">GATE 2</span><h3>Validation IAM & conformité</h3><p>Le contenu fonctionnel est approuvé. L’administrateur IAM contrôle le moindre privilège, les restrictions et les risques.</p><div class="approval-proof"><b>Validation fonctionnelle</b><span>${esc(workflow.functionalReviewer)} · ${auditDate(workflow.functionalApprovedAt)}</span><small>${esc(workflow.functionalComment||'Aucune réserve.')}</small></div>${checklistHtml(IAM_CHECKS,workflow.iamChecks,'iam')}<div class="grid two"><div class="field"><label>IAM Administrator *</label><input id="iam-reviewer" value="${esc(workflow.iamReviewer)}" placeholder="Nom du valideur" /></div><div class="field"><label>Commentaire</label><textarea id="iam-comment" placeholder="Décision, réserve ou justification">${esc(workflow.iamComment)}</textarea></div></div><div class="actions review-actions"><button class="btn danger" id="iam-request-changes">Request changes</button><button class="btn primary" id="iam-approve">Approve & mark ready</button></div></div>`;
  if (workflow.status===VALIDATION_STATUS.READY_FOR_BUILD) return `<div class="card ready-panel"><span class="status good"><span class="dot"></span>READY FOR BUILD</span><h3>Le rôle a franchi les deux gates de validation.</h3><div class="grid two"><div class="approval-proof"><b>Business Process Owner</b><span>${esc(workflow.functionalReviewer)} · ${auditDate(workflow.functionalApprovedAt)}</span><small>${esc(workflow.functionalComment||'Validation fonctionnelle accordée.')}</small></div><div class="approval-proof"><b>IAM Administrator</b><span>${esc(workflow.iamReviewer)} · ${auditDate(workflow.readyAt)}</span><small>${esc(workflow.iamComment||'Validation IAM accordée.')}</small></div></div>${exportReadinessHtml()}<div class="actions review-actions"><button class="btn" id="reopen-draft">Reopen design</button></div></div>`;
  const latest=workflow.history?.[0];
  return `<div class="card review-panel"><span class="status ${workflow.status===VALIDATION_STATUS.CHANGES_REQUESTED?'bad':''}">${esc(statusLabel(workflow.status))}</span><h3>${workflow.status===VALIDATION_STATUS.CHANGES_REQUESTED?'Corrigez la proposition avant une nouvelle soumission.':'La proposition peut être soumise au Business Process Owner.'}</h3>${latest&&workflow.status===VALIDATION_STATUS.CHANGES_REQUESTED?`<div class="notice changes"><b>${esc(latest.actor)}</b> · ${auditDate(latest.at)}<br>${esc(latest.comment)}</div>`:''}<div class="actions review-actions"><button class="btn" data-route="master">Back to Role Designer</button><button class="btn primary" id="submit-validation">${workflow.status===VALIDATION_STATUS.CHANGES_REQUESTED?'Resubmit for validation':'Submit for validation'}</button></div></div>`;
}
function validationPage() {
  if (!state.master) return pageHead('Role Validation','Workflow de validation des rôles.')+`<div class="empty"><div class="big">✓</div><h3>Aucune proposition active</h3><p>Créez une proposition depuis la System Object Library.</p><button class="btn primary" data-route="reference">Browse SAP Role Templates</button></div>`;
  const m=state.master,snap=masterSnapshot(),workflow=m.validation||(m.validation=createValidationWorkflow());
  return pageHead('Role Validation','Deux gates obligatoires avant qu’un rôle soit déclaré prêt pour création.',`<span class="status ${statusTone(workflow.status)}"><span class="dot"></span>${esc(statusLabel(workflow.status))}</span><button class="btn" data-route="master">Open Role Designer</button>`)+workflowTimeline(workflow)+`<div class="validation-layout"><div class="stack">${validationDecisionPanel(workflow)}<div class="card"><h3>Audit trail</h3><div class="audit-list">${workflow.history.map(item=>`<div class="audit-item"><span class="audit-dot"></span><div><b>${esc(item.action.replaceAll('_',' '))}</b><small>${auditDate(item.at)} · ${esc(item.actor)}</small><p>${esc(item.comment)}</p></div></div>`).join('')}</div></div></div><aside class="card role-summary"><span class="id">${esc(state.profile.id)}</span><h3>${esc(state.profile.name)}</h3><p class="muted">Business profile distinct du rôle technique</p><span class="id">${esc(m.referenceRole)}</span><h3>${esc(m.name)}</h3><dl class="kv"><dt>Status</dt><dd><b>${esc(statusLabel(workflow.status))}</b></dd><dt>Strategy</dt><dd>${m.strategy==='MASTER_DERIVED'?'Master + Derived':'Standalone'}</dd><dt>License split</dt><dd>${m.licenseSplit?'Core / Advanced / Add-on':'No split'}</dd><dt>FUE Level</dt><dd>${licenseBadge(snap.effectiveLicense)}</dd><dt>Add-ons</dt><dd>${fmt(snap.addOnCatalogs.length)}</dd><dt>Catalogs</dt><dd>${fmt(snap.catalogs.length)}</dd><dt>Restriction links</dt><dd>${fmt(snap.restrictionObjects.length)}</dd><dt>License Drivers</dt><dd>${fmt(snap.licenseDrivers.length)}</dd></dl><div class="detail-section"><h4>Contrat de validation</h4><p class="muted">La soumission fige le nom, la stratégie et le contenu. Une réouverture invalide les validations et crée une nouvelle trace d’audit.</p></div></aside></div>`;
}

function derivedPage() {
  if (!state.master) return pageHead('Derived Role Designer','Restrictions uniquement, contenu fonctionnel hérité.')+`<div class="empty"><h3>Aucun rôle maître actif</h3><p>Créez d’abord un Master Role.</p></div>`;
  if (state.master.strategy==='STANDALONE') return pageHead('Derived Role Designer','Non applicable à la stratégie Standalone.')+`<div class="empty"><div class="big">◩</div><h3>No derived role required</h3><p><b>${esc(state.master.name)}</b> porte la stratégie Standalone. Revenez au Business Role Designer pour choisir Master + Derived si une déclinaison organisationnelle est nécessaire.</p><button class="btn primary" data-route="master">Back to Business Role Designer</button></div>`;
   const snap=masterSnapshot(),locked=isDesignLocked(state.master.validation),idCheck=roleIdCheck(state.derived.name,[state.master.name]);
   const configured=snap.restrictionObjects.filter(item=>String(state.derived.restrictionValues[item.key]||'').trim()).length;
   return pageHead('Derived Role Designer','Les objets proposés proviennent exclusivement du lien Business Catalog ID → Restriction Type ID.',`<span class="status ${configured?'good':'warn'}">${fmt(configured)} / ${fmt(snap.restrictionObjects.length)} configured</span>`)+`<div class="ruleband"><div class="rule no"><b>🔒 IAM Apps / Catalogs / Launchpad</b><br><small>Hérités du Master</small></div><div class="rule"><b>✓ Restriction Objects</b><br><small>Dérivés des Business Catalogs sélectionnés</small></div></div><div class="designer"><aside class="card"><span class="status">DERIVED ROLE</span><div class="field" style="margin-top:14px"><label>Derived Role ID</label><input id="derived-name" value="${esc(state.derived.name)}" ${locked?'disabled':''}/></div>${idStatusHtml(state.derived.name,[state.master.name])}${!locked&&!idCheck.available?'<button class="btn id-suggest" id="suggest-derived-id">Proposer un ID disponible</button>':''}<p>Parent Master</p><div class="mono">${esc(state.master.name)}</div><div class="detail-section restricted"><dl class="kv"><dt>Inherited IAM Apps</dt><dd>${fmt(snap.iamApps.length)}</dd><dt>Inherited Catalogs</dt><dd>${fmt(snap.catalogs.length)}</dd><dt>Restriction links</dt><dd>${fmt(snap.restrictionObjects.length)}</dd></dl></div></aside><div class="card"><h3>Catalog-driven restrictions</h3><p class="notice">Chaque ligne conserve la traçabilité du Business Catalog, du Restriction Type ID et des droits. Les valeurs saisies alimentent l’export XML ; aucun ID technique opaque n’est inventé.</p><div class="restriction-object-list">${snap.restrictionObjects.slice(0,150).map(item=>`<div class="restriction-object"><div><span class="id">${esc(item.catalogId)}</span><b>${esc(item.restrictionType||item.restrictionTypeId)}</b><small>${esc(item.restrictionTypeId)} · ${esc(item.field||'Restriction field')}</small><div class="pillrow">${item.read?'<span class="pill scope">READ</span>':''}${item.write?'<span class="pill license-driver">WRITE</span>':''}${item.valueHelp?'<span class="pill">VALUE HELP</span>':''}</div></div><div class="field"><label>Restricted value</label><input data-restriction-key="${esc(item.key)}" value="${esc(state.derived.restrictionValues[item.key]||'')}" placeholder="Value or range" ${locked?'disabled':''}/></div></div>`).join('')||'<div class="empty">Aucun objet de restriction lié aux catalogues sélectionnés.</div>'}</div>${snap.restrictionObjects.length>150?`<p class="footer-note">150 premières relations affichées sur ${fmt(snap.restrictionObjects.length)}. Affinez les catalogues pour réduire le périmètre.</p>`:''}</div></div>`;
}
function launchpadPage() {
  if (!state.master) return pageHead('Launchpad Designer','Aperçu Fiori du rôle maître.')+`<div class="empty"><h3>No Master Role</h3></div>`;
  const snap=masterSnapshot(), fallback=snap.rows.map(row=>({id:row.appId,name:row.appName,spaces:[],groups:[],pageTitles:[]})), source=snap.publicApps.length?snap.publicApps:fallback;
  const spaces=uniq(source.flatMap(a=>a.spaces||[])).slice(0,9),activeSpace=spaces[state.launchSpace]||spaces[0]||'Ma page d’accueil',apps=source.filter(a=>!spaces.length||(a.spaces||[]).includes(activeSpace)),groups=new Map();
  apps.forEach(a=>{const key=a.groups?.[0]||a.pageTitles?.[0]||'Applications';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(a);});
  return pageHead('Launchpad Designer','Format Fiori Launchpad : Space → Page → Section → Apps/Tiles.',`<span class="status">${state.master.strategy==='MASTER_DERIVED'?'MASTER':'STANDALONE'} ${esc(state.master.name)}</span>`)+`<div class="fiori-shell"><div class="fiori-top"><b>☰</b><b>Role Engineering Studio</b><span style="margin-left:auto">Test · ${esc(state.dataset?.release||'System')} ◉</span></div><div class="fiori-menu"><button class="${!spaces.length?'active':''}">Ma page d’accueil</button>${spaces.map((s,i)=>`<button class="${state.launchSpace===i?'active':''}" data-space-index="${i}">${esc(s.replace(/^SAP_[A-Z]+_SPT_/,'').replace(/_PC$/,''))}⌄</button>`).join('')}</div><div class="fiori-content"><h2>${esc(state.master.referenceName||state.master.referenceRole)}</h2>${[...groups.entries()].map(([group,list])=>`<section class="fiori-section"><h4>${esc(group)}</h4><div class="tiles">${list.slice(0,24).map(a=>`<div class="tile"><strong>${esc(a.name)}</strong><div><div class="tileico">▧</div><small>${esc(a.id)}</small></div></div>`).join('')}</div></section>`).join('')||'<div class="empty">Aucune application sélectionnée.</div>'}</div></div>`;
}
function graphPage() {
  const m=state.master,workflow=m?.validation,snap=m?masterSnapshot():{catalogs:[],restrictionObjects:[],licenseDrivers:[],addOnCatalogs:[]};
  const catalogs=snap.catalogs.map(id=>state.clientModel?.catalogMap.get(id)).filter(Boolean);
  const variants=m?roleVariantIds({masterId:m.name,derivedId:state.derived.name,strategy:m.strategy,split:m.licenseSplit,catalogs}):[];
  const model=buildRoleGraphModel({profile:state.profile,strategy:m?.strategy||'MASTER_DERIVED',variants,catalogCount:snap.catalogs.length,restrictionCount:snap.restrictionObjects.length,licenseDrivers:snap.licenseDrivers.length,addOnCatalogs:snap.addOnCatalogs.length});
  const selected=model.nodes.find(node=>node.id===state.graphSelected)||model.nodes[0];
  const byType=type=>model.nodes.filter(node=>type.includes(node.type));
  const renderNode=node=>`<button class="v01-graph-node type-${node.type.toLowerCase()} ${selected.id===node.id?'selected':''}" data-graph-node="${esc(node.id)}"><span class="graph-node-icon">${node.type==='PROFILE'?'♙':node.type==='STRATEGY'?'◇':node.type==='CATALOGS'?'▦':node.type==='RESTRICTIONS'?'⊞':'▣'}</span><span><small>${esc(node.type.replace('_',' '))}</small><b>${esc(node.label)}</b><em>${esc(node.detail)}</em></span></button>`;
  const roleNodes=byType(['MASTER','DERIVED','STANDALONE']);
  const validation=statusLabel(workflow?.status||VALIDATION_STATUS.DRAFT);
  return pageHead('Role Graph','Modèle évolutif inspiré de la V01 : il représente la chaîne fonctionnelle actuelle et n’est plus figé sur la structure V04.',`<span class="status ${statusTone(workflow?.status)}"><span class="dot"></span>${esc(validation)}</span><button class="btn" data-route="master">Open in Designer</button>`)+
    `<div class="graph-v01-layout"><section class="card graph-v01-canvas"><div class="graph-v01-toolbar"><div class="legend"><span><i class="legend-profile"></i>Profile</span><span><i class="legend-role"></i>Role</span><span><i class="legend-strategy"></i>Strategy</span><span><i class="legend-catalog"></i>Catalog</span><span><i class="legend-restriction"></i>Restriction</span></div><span class="status good">V01 visual reference · dynamic model</span></div><div class="graph-v01-stage"><div class="graph-level">${renderNode(model.nodes.find(node=>node.id==='profile'))}</div><div class="graph-connector"></div><div class="graph-level">${renderNode(model.nodes.find(node=>node.id==='role-design'))}</div><div class="graph-connector"></div><div class="graph-level">${renderNode(model.nodes.find(node=>node.id==='strategy'))}</div><div class="graph-connector branch"></div><div class="graph-level role-level">${roleNodes.length?roleNodes.map(renderNode).join(''):'<div class="graph-placeholder">Create a role proposal</div>'}</div><div class="graph-connector merge"></div><div class="graph-level">${renderNode(model.nodes.find(node=>node.id==='catalogs'))}</div><div class="graph-connector"></div><div class="graph-level">${renderNode(model.nodes.find(node=>node.id==='restrictions'))}</div></div></section><aside class="card graph-node-details"><span class="detail-type">${esc(selected.type)}</span><div class="detail-icon">◎</div><h2>${esc(selected.label)}</h2><p>${esc(selected.detail)}</p><div class="detail-facts"><span>Profil → Rôle → Stratégie</span><span>${esc(m?.strategy==='STANDALONE'?'Standalone':'Master + Derived')}</span><span>${fmt(snap.catalogs.length)} Business Catalogs</span><span>${fmt(snap.restrictionObjects.length)} restriction links</span><span>${fmt(snap.licenseDrivers.length)} License Drivers</span><span>${fmt(snap.addOnCatalogs.length)} Individual Pricing add-ons</span></div><div class="lineage"><p>LINEAGE</p><div><span>Business intent</span><b>→</b><span>SAP access</span></div></div><button class="btn primary" data-route="master">Open in designer →</button></aside></div>`;
}
function releasePage() { return pageHead('Release Impact Analysis','Besoin futur indépendant du Role Design opérationnel.')+`<div class="grid three"><div class="card kpi"><div class="label">Optional reference baseline</div><div class="value">${esc(state.dataset?.release||'—')}</div></div><div class="card kpi"><div class="label">System roles</div><div class="value">${fmt(state.clientModel?.stats.roles)}</div></div><div class="card kpi"><div class="label">Impacts</div><div class="value">—</div></div></div><div class="card" style="margin-top:16px"><h3>External SAP Release Reference <span class="status">OPTIONAL / NON-OPERATIONAL</span></h3><p>Cette source n’alimente pas la proposition des rôles. Elle est isolée ici pour préparer un futur comparateur Release N / N+1.</p><div class="actions" style="margin-top:12px"><label class="btn filelabel">${state.dataset?'Replace optional AppList':'Import optional AppList'}<input id="ref-file" type="file" accept=".xlsx,.xlsm" /></label>${state.dataset?'<button class="btn danger" id="remove-ref">Remove</button>':''}</div></div><div class="card" style="margin-top:16px"><h3>Future comparison</h3><p>Le futur rapport croisera les deltas de release avec le seul périmètre provisionné du système client.</p></div>`; }
function sodPage() { return pageHead('SoD Analysis','Le ruleset est optionnel et n’empêche jamais la conception des rôles.')+`<div class="empty"><div class="big">⚖</div><h3>No SoD ruleset</h3></div>`; }
function currentPage() { return ({dashboard:dashboardPage,inputs:inputsPage,profile:profilePage,reference:referencePage,master:masterPage,derived:derivedPage,launchpad:launchpadPage,graph:graphPage,validation:validationPage,release:releasePage,sod:sodPage}[state.page]||dashboardPage)(); }

async function importWithProgress(file,title,parser,assign) {
  try {
    state.progress={title,label:'Préparation…',percent:2};render();
    const buffer=await file.arrayBuffer();
    const data=await parser(buffer,file.name,(percent,label)=>{state.progress={title,label,percent};render();});
    assign(data); state.progress=null; refreshClientModel(); render(); toast(`${title} · import terminé`);
  } catch(error){state.progress=null;render();toast(`Import impossible : ${error.message}`);}
}
async function importReference(file) {
  await importWithProgress(file,'Import optional Release Reference',parseSapReferenceXlsx,data=>{state.dataset=data;state.selected=null;});
}
async function importSystemRoleCatalog(file) { await importWithProgress(file,'Import Role Templates → Business Catalogs',parseSystemRoleCatalogXlsx,data=>{state.clientRoleCatalog=data;state.master=null;state.systemOnly=!!state.clientIam;}); }
async function importSystemIam(file) { await importWithProgress(file,'Import Role Templates → Catalogs → IAM Apps',parseSystemIamXlsx,data=>{state.clientIam=data;state.master=null;state.systemOnly=!!state.clientRoleCatalog;}); }
async function importCatalogMetadata(file) { await importWithProgress(file,'Import Business Catalog Price Categories',parseBusinessCatalogMetadataXlsx,data=>{state.catalogMetadata=data;state.master=null;}); }
async function importCatalogRestrictions(file) { await importWithProgress(file,'Import Business Catalog Restrictions',parseBusinessCatalogRestrictionsXlsx,data=>{state.catalogRestrictions=data;state.master=null;state.derived.restrictionValues={};}); }
async function importScope(file) {
   try { state.progress={title:'Import Project Scoping',label:'Préparation…',percent:3};render(); const scope=await parseScopeFile(file,(percent,label)=>{state.progress={title:'Import Project Scoping',label,percent};render();}); state.scope=scope;state.selected=null;state.progress=null;render();toast(`${fmt(scope.count)} Scope Items importés.`); }
  catch(error){state.progress=null;render();toast(`Scoping impossible : ${error.message}`);}
}
async function importBusinessRoleRegistry(file) {
  try {
    const ids=extractBusinessRoleIds(await file.text());
    if (!ids.length) throw new Error('Aucun identifiant Business Role reconnu.');
    state.businessRoleRegistry={fileName:file.name,ids:new Set(ids)};
    render(); toast(`${fmt(ids.length)} Business Role IDs importés pour le contrôle d’unicité.`);
  } catch (error) { toast(`Référentiel inutilisable : ${error.message}`); }
}

function downloadSapXml() {
  if (!state.master || state.master.validation.status!==VALIDATION_STATUS.READY_FOR_BUILD) throw new Error('Les validations fonctionnelle et IAM sont obligatoires avant export.');
  if (!state.businessRoleRegistry.ids.size) throw new Error('Importez la dernière photographie des Business Roles SAP avant export.');
  const checks=exportIdResults();
  if (!checks.every(check=>check.available)) throw new Error('Un identifiant est invalide ou déjà utilisé. Corrigez les IDs avant export.');
  const roles=xmlRoleDefinitions(),xml=generateBusinessRoleXml(roles),ids=roles.map(role=>role.id);
  const blob=new Blob([xml],{type:'application/xml;charset=utf-8'}),url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url; link.download=`BusinessRoles_${ids.join('__')}.xml`; document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
  ids.forEach(id=>state.reservedRoleIds.add(id));
  state.profile.roleIds=uniq([...state.profile.roleIds,...ids]);
  state.master.exportedIds=uniq([...(state.master.exportedIds||[]),...ids]);
  state.master.validation.history.unshift({at:new Date().toISOString(),action:'SAP_XML_EXPORTED',actor:'Role Engineering Studio',comment:`${ids.join(', ')} réservés et exportés.`});
  render(); toast(`${ids.length} rôle(s) exporté(s) au format XML SAP.`);
}

function runWorkflowAction(action) {
  try { action(); render(); }
  catch (error) { toast(error.message); }
}
function submitActiveRole() {
  if (!state.master) throw new Error('Aucune proposition de rôle active.');
  if (!state.profile?.id||!state.profile?.name) throw new Error('Le profil métier doit être défini avant validation.');
  if (!governanceReady()) throw new Error('Les Price Categories et les objets de restriction doivent être importés avant validation.');
  if (!validRoleName()) throw new Error(state.master.strategy==='MASTER_DERIVED'?'Un rôle Master doit commencer par ZM_.':'Un rôle Standalone doit commencer par ZS_, ZR_ ou ZU_.');
  if (state.master.strategy==='MASTER_DERIVED'&&!/^ZD_[A-Z0-9_]+$/.test(state.derived.name)) throw new Error('Un rôle Derived doit commencer par ZD_.');
  const idChecks=exportIdResults();
  if (!idChecks.every(check=>check.available)) throw new Error('Un identifiant de rôle est invalide ou déjà utilisé. Utilisez la proposition d’ID disponible.');
  const snap=masterSnapshot();
  if (!snap.iamApps.length) throw new Error('Ajoutez au moins une application IAM avant la soumission.');
  submitForFunctionalReview(state.master.validation,roleDesignSignature());
  state.page='validation';
}

function installEvents() {
  document.querySelectorAll('[data-route]').forEach(el=>el.addEventListener('click',()=>setPage(el.dataset.route)));
  document.getElementById('ref-file')?.addEventListener('change',e=>e.target.files[0]&&importReference(e.target.files[0]));
  document.getElementById('system-role-catalog')?.addEventListener('change',e=>e.target.files[0]&&importSystemRoleCatalog(e.target.files[0]));
  document.getElementById('system-iam')?.addEventListener('change',e=>e.target.files[0]&&importSystemIam(e.target.files[0]));
  document.getElementById('catalog-metadata')?.addEventListener('change',e=>e.target.files[0]&&importCatalogMetadata(e.target.files[0]));
  document.getElementById('catalog-restrictions')?.addEventListener('change',e=>e.target.files[0]&&importCatalogRestrictions(e.target.files[0]));
  document.getElementById('scope-file')?.addEventListener('change',e=>e.target.files[0]&&importScope(e.target.files[0]));
  document.getElementById('business-role-registry')?.addEventListener('change',e=>e.target.files[0]&&importBusinessRoleRegistry(e.target.files[0]));
  document.getElementById('remove-business-role-registry')?.addEventListener('click',()=>{state.businessRoleRegistry={fileName:'',ids:new Set()};render();});
  document.getElementById('remove-ref')?.addEventListener('click',()=>{state.dataset=null;state.objectCache={};refreshClientModel();render();});
  document.getElementById('remove-scope')?.addEventListener('click',()=>{state.scope=null;state.scopeRelated=false;render();});
  document.querySelectorAll('[data-remove-system]').forEach(el=>el.addEventListener('click',()=>{if(el.dataset.removeSystem==='system-role-catalog')state.clientRoleCatalog=null;else if(el.dataset.removeSystem==='system-iam')state.clientIam=null;else if(el.dataset.removeSystem==='catalog-metadata')state.catalogMetadata=null;else if(el.dataset.removeSystem==='catalog-restrictions')state.catalogRestrictions=null;state.master=null;state.systemOnly=false;refreshClientModel();render();}));
  document.getElementById('system-toggle')?.addEventListener('click',()=>{if(systemReady()){state.systemOnly=!state.systemOnly;state.selected=null;render();}});
  document.getElementById('scope-toggle')?.addEventListener('click',()=>{if(state.scope){state.scopeRelated=!state.scopeRelated;state.selected=null;render();}});
  document.getElementById('search')?.addEventListener('input',e=>{state.query=e.target.value;state.selected=null;render();requestAnimationFrame(()=>{const s=document.getElementById('search');s?.focus();s?.setSelectionRange(state.query.length,state.query.length);});});
  document.getElementById('domain-filter')?.addEventListener('change',e=>{state.domain=e.target.value;state.selected=null;render();});
  document.getElementById('status-filter')?.addEventListener('change',e=>{state.status=e.target.value;state.selected=null;render();});
  document.getElementById('scope-filter')?.addEventListener('change',e=>{state.scopeFilter=e.target.value;state.selected=null;render();});
  document.querySelectorAll('[data-ref-type]').forEach(el=>el.addEventListener('click',()=>{state.refType=el.dataset.refType;state.selected=null;render();}));
  document.querySelectorAll('[data-select-kind]').forEach(el=>el.addEventListener('click',()=>{state.selected={kind:el.dataset.selectKind,index:Number(el.dataset.selectId)};render();}));
  document.querySelectorAll('[data-use-role]').forEach(el=>el.addEventListener('click',()=>useRole(el.dataset.useRole)));
  document.querySelectorAll('[data-space-index]').forEach(el=>el.addEventListener('click',()=>{state.launchSpace=Number(el.dataset.spaceIndex);render();}));
  document.getElementById('profile-id')?.addEventListener('change',e=>{state.profile.id=e.target.value.trim().toUpperCase().replace(/[^A-Z0-9_]/g,'_');render();});
  document.getElementById('profile-name')?.addEventListener('change',e=>{state.profile.name=e.target.value.trim();render();});
  document.getElementById('profile-department')?.addEventListener('change',e=>{state.profile.department=e.target.value.trim();render();});
  document.getElementById('profile-owner')?.addEventListener('change',e=>{state.profile.owner=e.target.value.trim();render();});
  document.getElementById('profile-description')?.addEventListener('change',e=>{state.profile.description=e.target.value.trim();render();});
  document.querySelectorAll('[data-profile-responsibility]').forEach(el=>el.addEventListener('change',()=>{const value=el.dataset.profileResponsibility;state.profile.responsibilities=el.checked?uniq([...state.profile.responsibilities,value]):state.profile.responsibilities.filter(item=>item!==value);render();}));
  document.getElementById('save-profile')?.addEventListener('click',()=>toast(`${state.profile.name} · profil métier enregistré indépendamment des rôles SAP.`));
  document.getElementById('master-name')?.addEventListener('change',e=>{state.master.name=e.target.value.trim().toUpperCase();render();});
  document.getElementById('derived-name')?.addEventListener('change',e=>{state.derived.name=e.target.value.trim().toUpperCase();render();});
  document.getElementById('suggest-master-id')?.addEventListener('click',()=>{state.master.name=suggestAvailableRoleId(state.master.name,{...idSources(),proposition:new Set(state.master.strategy==='MASTER_DERIVED'?[state.derived.name]:[])});render();});
  document.getElementById('suggest-derived-id')?.addEventListener('click',()=>{state.derived.name=suggestAvailableRoleId(state.derived.name,{...idSources(),proposition:new Set([state.master.name])});render();});
  document.getElementById('role-strategy')?.addEventListener('change',e=>{const base=state.master.name.replace(/^Z[MSRU]_?/,'');state.master.strategy=e.target.value;state.master.name=`${e.target.value==='MASTER_DERIVED'?'ZM':'ZS'}_${base}`;state.master.licenseProposal=false;render();});
  document.getElementById('save-master')?.addEventListener('click',()=>{if(!validRoleName())return toast(state.master.strategy==='MASTER_DERIVED'?'Un rôle Master doit commencer par ZM_.':'Un rôle Standalone doit commencer par ZS_, ZR_ ou ZU_.');toast(`${state.master.name} · brouillon enregistré dans la session de test.`);});
  document.getElementById('submit-validation')?.addEventListener('click',()=>runWorkflowAction(submitActiveRole));
  document.getElementById('toggle-license-proposal')?.addEventListener('click',()=>{state.master.licenseProposal=!state.master.licenseProposal;render();});
  document.getElementById('apply-license-split')?.addEventListener('click',()=>{state.master.licenseSplit=!state.master.licenseSplit;render();toast(state.master.licenseSplit?'Séparation Core / Advanced / Add-on activée pour le même profil.':'Séparation de licence annulée.');});
  document.querySelectorAll('[data-content-key]').forEach(el=>el.addEventListener('change',()=>{el.checked?state.master.selectedKeys.add(el.dataset.contentKey):state.master.selectedKeys.delete(el.dataset.contentKey);render();}));
  document.querySelectorAll('[data-toggle-catalog]').forEach(el=>el.addEventListener('click',()=>{const id=el.dataset.toggleCatalog;state.expandedCatalogs.has(id)?state.expandedCatalogs.delete(id):state.expandedCatalogs.add(id);render();}));
  document.querySelectorAll('[data-remove-catalog]').forEach(el=>el.addEventListener('click',()=>{state.master.selectedCatalogIds?.delete(el.dataset.removeCatalog);for(const row of state.clientModel.content)if(row.catalogId===el.dataset.removeCatalog)state.master.selectedKeys.delete(row.key);state.expandedCatalogs.delete(el.dataset.removeCatalog);render();}));
  document.getElementById('toggle-add-content')?.addEventListener('click',()=>{state.master.addMode=!state.master.addMode;render();});
  document.getElementById('add-query')?.addEventListener('input',e=>{state.master.addQuery=e.target.value;render();requestAnimationFrame(()=>{const s=document.getElementById('add-query');s?.focus();s?.setSelectionRange(state.master.addQuery.length,state.master.addQuery.length);});});
  document.querySelectorAll('[data-add-content]').forEach(el=>el.addEventListener('click',()=>{const row=state.clientModel.contentMap.get(el.dataset.addContent);state.master.selectedKeys.add(el.dataset.addContent);if(row)state.master.selectedCatalogIds?.add(row.catalogId);render();}));
  document.querySelectorAll('[data-restriction-key]').forEach(el=>el.addEventListener('change',()=>{state.derived.restrictionValues[el.dataset.restrictionKey]=el.value.trim();render();}));
  document.querySelectorAll('[data-graph-node]').forEach(el=>el.addEventListener('click',()=>{state.graphSelected=el.dataset.graphNode;render();}));
  document.querySelectorAll('[data-functional-check]').forEach(el=>el.addEventListener('change',()=>{state.master.validation.functionalChecks[el.dataset.functionalCheck]=el.checked;}));
  document.querySelectorAll('[data-iam-check]').forEach(el=>el.addEventListener('change',()=>{state.master.validation.iamChecks[el.dataset.iamCheck]=el.checked;}));
  document.getElementById('functional-reviewer')?.addEventListener('input',e=>{state.master.validation.functionalReviewer=e.target.value;});
  document.getElementById('functional-comment')?.addEventListener('input',e=>{state.master.validation.functionalComment=e.target.value;});
  document.getElementById('iam-reviewer')?.addEventListener('input',e=>{state.master.validation.iamReviewer=e.target.value;});
  document.getElementById('iam-comment')?.addEventListener('input',e=>{state.master.validation.iamComment=e.target.value;});
  document.getElementById('functional-approve')?.addEventListener('click',()=>runWorkflowAction(()=>approveFunctional(state.master.validation,state.master.validation.functionalReviewer,state.master.validation.functionalComment)));
  document.getElementById('functional-request-changes')?.addEventListener('click',()=>runWorkflowAction(()=>requestChanges(state.master.validation,state.master.validation.functionalReviewer,state.master.validation.functionalComment,'FUNCTIONAL')));
  document.getElementById('iam-approve')?.addEventListener('click',()=>runWorkflowAction(()=>approveIam(state.master.validation,state.master.validation.iamReviewer,state.master.validation.iamComment)));
  document.getElementById('iam-request-changes')?.addEventListener('click',()=>runWorkflowAction(()=>requestChanges(state.master.validation,state.master.validation.iamReviewer,state.master.validation.iamComment,'IAM')));
  document.getElementById('reopen-draft')?.addEventListener('click',()=>runWorkflowAction(()=>{reopenDraft(state.master.validation);state.page='master';}));
  document.getElementById('download-sap-xml')?.addEventListener('click',()=>runWorkflowAction(downloadSapXml));
}
function render() { document.getElementById('app').innerHTML=shell(currentPage()); installEvents(); }
render();
