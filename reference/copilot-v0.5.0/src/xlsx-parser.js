import { unzipEntries, decodeUtf8 } from './zip-utils.js';

function xmlDecode(value = '') {
  return value
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function normalizeLabel(value = '') {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

function columnIndex(ref = '') {
  const letters = ref.match(/[A-Z]+/i)?.[0] || 'A';
  let index = 0;
  for (const char of letters.toUpperCase()) index = index * 26 + char.charCodeAt(0) - 64;
  return index - 1;
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  const values = [];
  for (const match of xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)) {
    const parts = [...match[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => xmlDecode(m[1]));
    values.push(parts.join(''));
  }
  return values;
}

function parseRows(xml, shared) {
  const rows = [];
  for (const rowMatch of xml.matchAll(/<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g)) {
    const values = [];
    for (const cellMatch of rowMatch[1].matchAll(/<c\s([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = cellMatch[1];
      const body = cellMatch[2];
      const ref = attrs.match(/\br="([^"]+)"/)?.[1] || '';
      const type = attrs.match(/\bt="([^"]+)"/)?.[1] || '';
      let value = body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '';
      if (type === 's' && value !== '') value = shared[Number(value)] ?? '';
      else if (type === 'inlineStr') value = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => xmlDecode(m[1])).join('');
      else value = xmlDecode(value);
      values[columnIndex(ref)] = value;
    }
    rows.push(values);
  }
  return rows;
}

async function readFirstWorksheet(arrayBuffer) {
  const entries = await unzipEntries(arrayBuffer);
  const names = [...entries.keys()];
  const sharedXml = entries.has('xl/sharedStrings.xml') ? decodeUtf8(entries.get('xl/sharedStrings.xml')) : '';
  const sheetPath = names.find(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  if (!sheetPath) throw new Error('Aucune feuille Excel lisible dans ce fichier.');
  const rows = parseRows(decodeUtf8(entries.get(sheetPath)), parseSharedStrings(sharedXml));
  if (rows.length < 2) throw new Error('Le fichier ne contient aucune donnée exploitable.');
  const header = rows[0].map(v => String(v || '').trim());
  return { header, normalizedHeaders: header.map(normalizeLabel), rows: rows.slice(1) };
}

function sourceRow(row, header, normalizedHeaders) {
  const source = {};
  const raw = {};
  for (let c = 0; c < header.length; c++) {
    const value = row[c] ?? '';
    source[normalizedHeaders[c]] = value;
    raw[header[c] || `Colonne ${c + 1}`] = value;
  }
  return { source, raw };
}

function splitMulti(value = '', unique = true) {
  const values = String(value).split(/\s*\|\s*/).map(v => v.trim()).filter(Boolean);
  return unique ? [...new Set(values)] : values;
}

function scopeId(value = '') {
  return value.match(/(?:\(|[-–—]\s*)([A-Z0-9]{3})\)?\s*$/)?.[1] || '';
}

function first(row, aliases) {
  for (const alias of aliases) {
    const value = row[normalizeLabel(alias)];
    if (value !== undefined && value !== '') return String(value);
  }
  return '';
}

function requireColumns(normalizedHeaders, required, formatName) {
  const missing = required.filter(r => !normalizedHeaders.includes(normalizeLabel(r)));
  if (missing.length) throw new Error(`${formatName} non reconnu. Colonnes manquantes : ${missing.join(', ')}`);
}

const LICENSE_RANK = { 'Unclassified': 0, 'Self-Service': 1, 'Core': 2, 'Advanced': 3 };

export function normalizePriceCategory(value = '') {
  const raw = String(value || '').trim();
  const normalized = normalizeLabel(raw);
  if (!normalized) return { raw, category: 'Unclassified', licenseLevel: 'Unclassified', isAddOn: false };
  if (/individual pricing|tarification individuelle/.test(normalized)) return { raw, category: 'Individual Pricing (Add on)', licenseLevel: 'Unclassified', isAddOn: true };
  const licenseLevel = normalizeLicenseLevel(raw);
  return { raw, category: licenseLevel === 'Unclassified' ? raw || 'Unclassified' : licenseLevel, licenseLevel, isAddOn: false };
}

export function normalizeLicenseLevel(value = '') {
  const normalized = normalizeLabel(String(value));
  if (!normalized) return 'Unclassified';
  if (/advanced|advance|avance|avancee|avancees|premium/.test(normalized)) return 'Advanced';
  if (/self[ -]?service|selfservice|libre[ -]?service|essentiel/.test(normalized)) return 'Self-Service';
  if (/core|standard|principal/.test(normalized)) return 'Core';
  return 'Unclassified';
}

export function highestLicenseLevel(levels = []) {
  return levels.map(normalizeLicenseLevel).sort((a, b) => LICENSE_RANK[b] - LICENSE_RANK[a])[0] || 'Unclassified';
}

export async function parseBusinessCatalogMetadataXlsx(arrayBuffer, fileName = 'Business-Catalogs.xlsx', onProgress = () => {}) {
  onProgress(10, 'Ouverture des métadonnées Business Catalog');
  const { header, normalizedHeaders, rows } = await readFirstWorksheet(arrayBuffer);
  requireColumns(normalizedHeaders, ['Business Catalog ID', 'Business Catalog Price Category'], 'Export Business Catalog Price Category');
  const catalogs = new Map();
  const categoryConflicts = new Set();
  for (const row of rows) {
    const { source, raw } = sourceRow(row, header, normalizedHeaders);
    const id = first(source, ['Business Catalog ID', 'ID de catalogue fonctionnel']).trim();
    if (!id) continue;
    const name = first(source, ['Business Catalog', 'Catalogue fonctionnel']).trim();
    const price = normalizePriceCategory(first(source, ['Business Catalog Price Category', 'Catégorie de prix du catalogue fonctionnel']));
    if (catalogs.has(id) && catalogs.get(id).priceCategory !== price.category) categoryConflicts.add(id);
    if (!catalogs.has(id)) catalogs.set(id, { id, name, priceCategory: price.category, licenseLevel: price.licenseLevel, isAddOn: price.isAddOn, raw });
  }
  const values = [...catalogs.values()].sort((a, b) => a.id.localeCompare(b.id));
  const categoryCounts = Object.fromEntries([...new Set(values.map(item => item.priceCategory))].sort().map(category => [category, values.filter(item => item.priceCategory === category).length]));
  onProgress(100, `${values.length} Business Catalogs tarifés`);
  return { fileName, importedAt: new Date().toISOString(), headers: header, catalogs: values, catalogMap: new Map(values.map(item => [item.id, item])), stats: { rows: rows.length, catalogs: values.length, categoryConflicts: categoryConflicts.size, categoryCounts } };
}

export async function parseBusinessCatalogRestrictionsXlsx(arrayBuffer, fileName = 'Business-Catalog-Restrictions.xlsx', onProgress = () => {}) {
  onProgress(10, 'Ouverture des objets de restriction par Business Catalog');
  const { header, normalizedHeaders, rows } = await readFirstWorksheet(arrayBuffer);
  requireColumns(normalizedHeaders, ['Business Catalog ID', 'Restriction Type ID'], 'Export Business Catalog → Restrictions');
  const relationships = new Map();
  for (const row of rows) {
    const { source, raw } = sourceRow(row, header, normalizedHeaders);
    const catalogId = first(source, ['Business Catalog ID', 'ID de catalogue fonctionnel']).trim();
    const catalogName = first(source, ['Business Catalog', 'Catalogue fonctionnel']).trim();
    const restrictionType = first(source, ['Restriction Type', 'Type de restriction']).trim();
    const restrictionTypeId = first(source, ['Restriction Type ID', 'ID du type de restriction']).trim();
    const field = first(source, ['Restriction Field', 'Zone de restriction']).trim();
    if (!catalogId || !restrictionTypeId) continue;
    const write = first(source, ['Write', 'Écriture']).trim() === '1';
    const read = first(source, ['Read', 'Lecture']).trim() === '1';
    const valueHelp = first(source, ['Value Help', 'Aide à la saisie']).trim() === '1';
    const key = `${catalogId}\u0000${restrictionTypeId}\u0000${field}`;
    if (!relationships.has(key)) relationships.set(key, { key, catalogId, catalogName, restrictionType, restrictionTypeId, field, write, read, valueHelp, raw });
  }
  const values = [...relationships.values()];
  const catalogIds = new Set(values.map(item => item.catalogId));
  const objectIds = new Set(values.map(item => item.restrictionTypeId));
  onProgress(100, `${values.length} relations catalogue/restriction détectées`);
  return { fileName, importedAt: new Date().toISOString(), headers: header, relationships: values, stats: { rows: rows.length, relationships: values.length, catalogs: catalogIds.size, restrictionObjects: objectIds.size } };
}

const fields = {
  name: ["Nom de l'application"], id: ["ID d'application"],
  subtitle: ["Titre du lanceur d'applications - Sous-titre (informations)"], technology: ["Technologie d'IU"],
  component: ['Composante applicative'], description: ["Description de l'application"], catalogs: ['Catalogue fonctionnel'],
  technicalCatalogs: ['Catalogue technique'], scopeItems: ['Élément de périmètre'], spaces: ['Espace'],
  groups: ['Groupe fonctionnel'], pages: ['Page'], roles: ['Rôle utilisateur'], status: ["Statut d'application"],
  spaceTitles: ["Titre de l'espace", 'Titre de l’espace'], pageTitles: ['Titre de la page'],
  catalogTitles: ['Titre du catalogue fonctionnel'], domain: ["Secteur d'activité"], roleDescription: ['Description du rôle utilisateur'],
  bsp: ['Application BSP'], webDynpro: ['Application Web Dynpro'], icf: ["Chemin d'accès au nœud ICF"],
  transactions: ['Codes de transaction'], ui5Component: ['ID du composant SAPUI5'], semanticAction: ['Objet sémantique - Action'],
  odata: ['Service OData'], odataV4: ['Groupe de services OData V4'], devices: ["Types d'appareil"], sapNote: ['Note SAP'],
  product: ['Suite de produits'], backendProduct: ['Version de produit (backend) - Nom officiel'], release: ['Version de validation']
};

export async function parseSapReferenceXlsx(arrayBuffer, fileName = 'AppList.xlsx', onProgress = () => {}) {
  onProgress(8, 'Ouverture du classeur');
  const { header, normalizedHeaders, rows } = await readFirstWorksheet(arrayBuffer);
  requireColumns(normalizedHeaders, ["Nom de l'application", "ID d'application", 'Catalogue fonctionnel', 'Élément de périmètre', 'Rôle utilisateur'], 'Format SAP Public ALM');
  onProgress(55, `Normalisation de ${rows.length} lignes`);

  const applications = [];
  const roleLabels = new Map();
  const roleLabelConflicts = new Map();
  let roleDescriptionMismatches = 0;

  for (const row of rows) {
    const { source, raw } = sourceRow(row, header, normalizedHeaders);
    const id = first(source, fields.id).trim();
    const name = first(source, fields.name).trim();
    if (!id && !name) continue;
    const scopeLabels = splitMulti(first(source, fields.scopeItems));
    const rawRoles = splitMulti(first(source, fields.roles), false);
    const rawDescriptions = splitMulti(first(source, fields.roleDescription), false);
    if (rawRoles.length !== rawDescriptions.length) roleDescriptionMismatches++;
    const roleRelations = rawRoles.map((roleId, index) => ({ id: roleId, name: rawDescriptions[index] || '' }))
      .filter(role => /^SAP_/i.test(role.id));
    for (const role of roleRelations) {
      if (!role.name) continue;
      if (!roleLabels.has(role.id)) roleLabels.set(role.id, role.name);
      else if (roleLabels.get(role.id) !== role.name) {
        if (!roleLabelConflicts.has(role.id)) roleLabelConflicts.set(role.id, new Set([roleLabels.get(role.id)]));
        roleLabelConflicts.get(role.id).add(role.name);
      }
    }
    const roles = [...new Set(roleRelations.map(role => role.id))];
    applications.push({
      id, name, subtitle: first(source, fields.subtitle), technology: first(source, fields.technology),
      component: first(source, fields.component), description: first(source, fields.description),
      catalogs: splitMulti(first(source, fields.catalogs)), technicalCatalogs: splitMulti(first(source, fields.technicalCatalogs)),
      scopeItems: scopeLabels.map(label => ({ id: scopeId(label), label })),
      spaces: splitMulti(first(source, fields.spaces)), groups: splitMulti(first(source, fields.groups)), pages: splitMulti(first(source, fields.pages)),
      roles, roleRelations, status: first(source, fields.status), spaceTitles: splitMulti(first(source, fields.spaceTitles)),
      pageTitles: splitMulti(first(source, fields.pageTitles)), catalogTitles: splitMulti(first(source, fields.catalogTitles)),
      domains: splitMulti(first(source, fields.domain)),
      technical: {
        bsp: first(source, fields.bsp), webDynpro: first(source, fields.webDynpro), icf: first(source, fields.icf),
        transactions: first(source, fields.transactions), ui5Component: first(source, fields.ui5Component),
        semanticAction: first(source, fields.semanticAction), odata: first(source, fields.odata), odataV4: first(source, fields.odataV4),
        devices: first(source, fields.devices), sapNote: first(source, fields.sapNote), product: first(source, fields.product),
        backendProduct: first(source, fields.backendProduct)
      },
      release: first(source, fields.release), raw
    });
  }

  const release = applications.find(a => a.release)?.release || applications.find(a => /\b\d{4}\b/.test(a.technical.backendProduct))?.technical.backendProduct.match(/\b\d{4}\b/)?.[0] || 'Non détectée';
  const unique = key => new Set(applications.flatMap(a => a[key] || []).filter(Boolean));
  const scopeIds = new Set(applications.flatMap(a => a.scopeItems.map(s => s.id)).filter(Boolean));
  onProgress(90, 'Reconstruction des relations');

  const dataset = {
    fileName, importedAt: new Date().toISOString(), release, headers: header, applications,
    roleLabels: Object.fromEntries(roleLabels),
    stats: {
      rows: applications.length, columns: header.length, applications: new Set(applications.map(a => a.id || a.name)).size,
      catalogs: unique('catalogs').size, technicalCatalogs: unique('technicalCatalogs').size, roles: unique('roles').size,
      scopeItems: scopeIds.size, spaces: unique('spaces').size, pages: unique('pages').size,
      roleDescriptionMismatches, roleLabelConflicts: roleLabelConflicts.size
    }
  };
  onProgress(100, 'Import terminé');
  return dataset;
}

export async function parseSystemRoleCatalogXlsx(arrayBuffer, fileName = 'Role-Catalog.xlsx', onProgress = () => {}) {
  onProgress(10, 'Ouverture de l’export système Role Template → Catalog');
  const { header, normalizedHeaders, rows } = await readFirstWorksheet(arrayBuffer);
  const required = ['Modèle de rôle utilisateur', 'ID du modèle de rôle utilisateur', 'Catalogue fonctionnel', 'ID de catalogue fonctionnel'];
  requireColumns(normalizedHeaders, required, 'Export système Role Template → Catalog');
  const relationships = new Map();
  for (const row of rows) {
    const { source, raw } = sourceRow(row, header, normalizedHeaders);
    const roleName = first(source, ['Modèle de rôle utilisateur']).trim();
    const roleId = first(source, ['ID du modèle de rôle utilisateur']).trim();
    const catalogName = first(source, ['Catalogue fonctionnel']).trim();
    const catalogId = first(source, ['ID de catalogue fonctionnel']).trim();
    const licenseLevel = normalizeLicenseLevel(first(source, [
      'Niveau de licence FUE', 'Niveau FUE', 'Niveau de licence', 'License Level',
      'Type de licence', 'Prix licence', 'Niveau de prix'
    ]));
    if (!roleId || !catalogId) continue;
    const key = `${roleId}\u0000${catalogId}`;
    if (!relationships.has(key)) relationships.set(key, { roleId, roleName, catalogId, catalogName, licenseLevel, raw });
  }
  const roleIds = new Set([...relationships.values()].map(x => x.roleId));
  const catalogIds = new Set([...relationships.values()].map(x => x.catalogId));
  onProgress(100, `${relationships.size} relations système détectées`);
  const values = [...relationships.values()];
  const classifiedCatalogs = new Set(values.filter(x => x.licenseLevel !== 'Unclassified').map(x => x.catalogId));
  return { fileName, importedAt: new Date().toISOString(), headers: header, relationships: values, stats: { rows: rows.length, relationships: relationships.size, roles: roleIds.size, catalogs: catalogIds.size, classifiedCatalogs: classifiedCatalogs.size } };
}

export async function parseSystemIamXlsx(arrayBuffer, fileName = 'Role-Catalog-IAM.xlsx', onProgress = () => {}) {
  onProgress(10, 'Ouverture de l’export système Role Template → Catalog → IAM App');
  const { header, normalizedHeaders, rows } = await readFirstWorksheet(arrayBuffer);
  const required = ['Modèle de rôle utilisateur', 'ID du modèle de rôle utilisateur', 'ID de catalogue fonctionnel', 'Application IAM', "ID d'application IAM"];
  requireColumns(normalizedHeaders, required, 'Export système Role Template → Catalog → IAM App');
  const relationships = [];
  for (const row of rows) {
    const { source, raw } = sourceRow(row, header, normalizedHeaders);
    const roleName = first(source, ['Modèle de rôle utilisateur']).trim();
    const roleId = first(source, ['ID du modèle de rôle utilisateur']).trim();
    const catalogId = first(source, ['ID de catalogue fonctionnel']).trim();
    const appName = first(source, ['Application IAM']).trim();
    const appId = first(source, ["ID d'application IAM"]).trim();
    if (!roleId || !catalogId || !appId) continue;
    relationships.push({
      roleId, roleName, catalogId, appId, appName,
      transaction: first(source, ['Code de transaction']).trim(), category: first(source, ["Catégorie d'application"]).trim(),
      iamType: first(source, ["Type d'application de gestion des identités et des accès (IAM)"]).trim(), raw
    });
  }
  const roleIds = new Set(relationships.map(x => x.roleId));
  const catalogIds = new Set(relationships.map(x => x.catalogId));
  const appIds = new Set(relationships.map(x => x.appId));
  onProgress(100, `${relationships.length} relations IAM détectées`);
  return { fileName, importedAt: new Date().toISOString(), headers: header, relationships, stats: { rows: rows.length, relationships: relationships.length, roles: roleIds.size, catalogs: catalogIds.size, applications: appIds.size } };
}

export function buildClientSystemModel(roleCatalogData, iamData, catalogMetadata = null, restrictionData = null) {
  if (!roleCatalogData && !iamData) return null;
  const roles = new Map();
  const catalogs = new Map();
  const applications = new Map();
  const content = new Map();
  const getRole = (id, name = '') => {
    if (!roles.has(id)) roles.set(id, { id, name, catalogIds: new Set(), appIds: new Set() });
    const role = roles.get(id); if (!role.name && name) role.name = name; return role;
  };
  const getCatalog = (id, name = '') => {
    if (!catalogs.has(id)) catalogs.set(id, { id, name, roleIds: new Set(), appIds: new Set(), licenseLevels: new Set(), priceCategory: 'Unclassified', isAddOn: false, restrictionObjects: [] });
    const catalog = catalogs.get(id); if (!catalog.name && name) catalog.name = name; return catalog;
  };
  for (const rel of roleCatalogData?.relationships || []) {
    const role = getRole(rel.roleId, rel.roleName); const catalog = getCatalog(rel.catalogId, rel.catalogName);
    role.catalogIds.add(rel.catalogId); catalog.roleIds.add(rel.roleId);
    catalog.licenseLevels.add(normalizeLicenseLevel(rel.licenseLevel));
  }
  for (const rel of iamData?.relationships || []) {
    const role = getRole(rel.roleId, rel.roleName); const catalog = getCatalog(rel.catalogId);
    role.catalogIds.add(rel.catalogId); role.appIds.add(rel.appId); catalog.roleIds.add(rel.roleId); catalog.appIds.add(rel.appId);
    if (!applications.has(rel.appId)) applications.set(rel.appId, { id: rel.appId, name: rel.appName, roleIds: new Set(), catalogIds: new Set(), transactions: new Set(), categories: new Set(), iamTypes: new Set() });
    const app = applications.get(rel.appId); if (!app.name && rel.appName) app.name = rel.appName;
    app.roleIds.add(rel.roleId); app.catalogIds.add(rel.catalogId);
    if (rel.transaction) app.transactions.add(rel.transaction); if (rel.category) app.categories.add(rel.category); if (rel.iamType) app.iamTypes.add(rel.iamType);
    const key = `${rel.catalogId}::${rel.appId}`;
    if (!content.has(key)) content.set(key, { key, catalogId: rel.catalogId, catalogName: catalog.name, appId: rel.appId, appName: rel.appName, roleIds: new Set(), transactions: new Set(), iamTypes: new Set() });
    const item = content.get(key); item.roleIds.add(rel.roleId); if (rel.transaction) item.transactions.add(rel.transaction); if (rel.iamType) item.iamTypes.add(rel.iamType);
  }
  for (const metadata of catalogMetadata?.catalogs || []) {
    const catalog = catalogs.get(metadata.id);
    if (!catalog) continue;
    if (metadata.name) catalog.name = metadata.name;
    catalog.priceCategory = metadata.priceCategory;
    catalog.isAddOn = metadata.isAddOn;
    catalog.licenseLevels = new Set();
    if (!metadata.isAddOn) catalog.licenseLevels.add(metadata.licenseLevel);
  }
  for (const restriction of restrictionData?.relationships || []) {
    const catalog = catalogs.get(restriction.catalogId);
    if (catalog) catalog.restrictionObjects.push(restriction);
  }
  const plain = item => Object.fromEntries(Object.entries(item).map(([key, value]) => [key, value instanceof Set ? [...value] : value]));
  const roleList = [...roles.values()].map(plain).sort((a, b) => a.id.localeCompare(b.id));
  const catalogList = [...catalogs.values()].map(item => {
    const value = plain(item);
    return { ...value, licenseLevel: highestLicenseLevel(value.licenseLevels), priceCategory: item.priceCategory || 'Unclassified', isAddOn: item.isAddOn === true, restrictionObjects: item.restrictionObjects || [] };
  }).sort((a, b) => a.id.localeCompare(b.id));
  const appList = [...applications.values()].map(plain).sort((a, b) => a.id.localeCompare(b.id));
  const contentList = [...content.values()].map(plain).sort((a, b) => a.catalogId.localeCompare(b.catalogId) || a.appId.localeCompare(b.appId));
  return {
    roles: roleList, catalogs: catalogList, applications: appList, content: contentList,
    roleMap: new Map(roleList.map(x => [x.id, x])), catalogMap: new Map(catalogList.map(x => [x.id, x])),
    appMap: new Map(appList.map(x => [x.id, x])), contentMap: new Map(contentList.map(x => [x.key, x])),
    pairKeys: new Set((roleCatalogData?.relationships || []).map(x => `${x.roleId}::${x.catalogId}`)),
    stats: {
      roles: roleList.length, catalogs: catalogList.length, applications: appList.length, relationships: contentList.length,
      classifiedCatalogs: catalogList.filter(x => x.licenseLevel !== 'Unclassified').length,
      advancedCatalogs: catalogList.filter(x => x.licenseLevel === 'Advanced').length,
      addOnCatalogs: catalogList.filter(x => x.isAddOn).length,
      restrictionObjects: new Set(catalogList.flatMap(x => x.restrictionObjects.map(item => item.restrictionTypeId))).size
    }
  };
}

export function buildObjectIndex(dataset, type) {
  const map = new Map();
  if (!dataset) return [];
  const keyByType = { role: 'roles', catalog: 'catalogs', space: 'spaces', page: 'pages' };
  const key = keyByType[type];
  if (!key) return dataset.applications;
  for (const app of dataset.applications) {
    for (const id of app[key]) {
      const roleName = type === 'role' ? app.roleRelations?.find(role => role.id === id)?.name : '';
      const catalogIndex = type === 'catalog' ? app.catalogs.indexOf(id) : -1;
      const catalogName = catalogIndex >= 0 ? app.catalogTitles[catalogIndex] || '' : '';
      if (!map.has(id)) map.set(id, { id, name: roleName || catalogName || '', type, apps: [], catalogs: new Set(), roles: new Set(), scopeIds: new Set(), domains: new Set() });
      const item = map.get(id); if (!item.name && (roleName || catalogName)) item.name = roleName || catalogName;
      item.apps.push(app); app.catalogs.forEach(v => item.catalogs.add(v)); app.roles.forEach(v => item.roles.add(v));
      app.scopeItems.forEach(v => v.id && item.scopeIds.add(v.id)); app.domains.forEach(v => item.domains.add(v));
    }
  }
  return [...map.values()].map(x => ({ ...x, catalogs: [...x.catalogs], roles: [...x.roles], scopeIds: [...x.scopeIds], domains: [...x.domains] }));
}
