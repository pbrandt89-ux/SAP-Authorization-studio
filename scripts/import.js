#!/usr/bin/env node
/*
 * Import du référentiel SAP (exports IAM Information System) et du scoping d'un environnement.
 *
 *   node scripts/import.js --dir <dossier des exports> --release 2508
 *        [--scope <My Selected Scope.pdf> --env DEV] [--dossier "WAGA"] [--reset]
 *
 * Les fichiers Excel sont reconnus par leurs en-têtes (pas par leur nom).
 * Prérequis (décision D14) : exports réalisés en anglais.
 */
const fs = require('fs')
const path = require('path')
const ExcelJS = require('exceljs')
const cds = require('@sap/cds')

// ------------------------------------------------------------------ formats attendus

const FORMATS = {
  catalogApps: {
    label: 'Business Catalogs – IAM Apps',
    columns: { catalog: 'Business Catalog ID', catalogName: 'Business Catalog', price: 'Business Catalog Price Category',
      appName: 'Application', iamApp: 'IAM App ID', tcode: 'Transaction Code', appCategory: 'App Category', appType: 'App Type' }
  },
  catalogRestrictions: {
    label: 'Business Catalogs – Restrictions',
    columns: { catalog: 'Business Catalog ID', catalogName: 'Business Catalog', rtype: 'Restriction Type ID', rtypeName: 'Restriction Type',
      field: 'Restriction Field', write: 'Write', read: 'Read', valueHelp: 'Value Help' }
  },
  catalogScopeItems: {
    label: 'Business Catalogs – Scope Items',
    columns: { catalog: 'Business Catalog ID', catalogName: 'Business Catalog', price: 'Business Catalog Price Category',
      scopeItem: 'Scope Item ID', scopeItemName: 'Scope Item' }
  },
  businessCatalogs: {
    label: 'Business Catalogs (liste, licences, statut)',
    columns: { catalog: 'Business Catalog ID', catalogName: 'Business Catalog', readOnly: 'Read Only', status: 'Status',
      deprecationRelease: 'Deprecation Release', supportsIamApps: 'Supports IAM Apps', price: 'Price Category' }
  },
  roleTemplates: {
    label: 'Business Role Templates (liste)',
    columns: { name: 'Name', template: 'ID', changedOn: 'Changed On', differs: 'Different from Business Roles', roleCount: 'Business Roles' },
    optional: { space: 'Launchpad Space ID' }
  },
  templateCatalogs: {
    label: 'Business Role Templates – Business Catalogs',
    columns: { template: 'Business Role Template ID', templateName: 'Business Role Template', catalog: 'Business Catalog ID', catalogName: 'Business Catalog' },
    optional: { component: 'Business Catalog Component' },
    // Toléré provisoirement : exports reçus en français (à refaire en anglais, décision D14).
    legacyFr: { template: 'ID du modèle de rôle utilisateur', templateName: 'Modèle de rôle utilisateur', catalog: 'ID de catalogue fonctionnel', catalogName: 'Catalogue fonctionnel' },
    discriminator: 'appIdAbsent'
  },
  templateApps: {
    label: 'Business Role Templates – IAM Apps (contrôle)',
    columns: { template: 'Business Role Template ID', catalog: 'Business Catalog ID', iamApp: 'IAM App ID' },
    legacyFr: { template: 'ID du modèle de rôle utilisateur', catalog: 'ID de catalogue fonctionnel', iamApp: "ID d'application IAM" }
  }
}

const COUNTRIES = { Canada: 'CA', France: 'FR', USA: 'US', 'United States': 'US', Germany: 'DE', Belgium: 'BE', Switzerland: 'CH',
  Spain: 'ES', Italy: 'IT', 'United Kingdom': 'GB', Netherlands: 'NL', Luxembourg: 'LU', Morocco: 'MA', Mexico: 'MX', Brazil: 'BR',
  Australia: 'AU', Japan: 'JP', China: 'CN', India: 'IN', Singapore: 'SG', Austria: 'AT', Portugal: 'PT', Poland: 'PL', Sweden: 'SE',
  Denmark: 'DK', Norway: 'NO', Finland: 'FI', Ireland: 'IE', Oman: 'OM', Vietnam: 'VN' }

// ------------------------------------------------------------------ utilitaires

const args = process.argv.slice(2).reduce((a, x, i, all) => {
  if (x.startsWith('--')) a[x.slice(2)] = all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true
  return a
}, {})
const log = (...m) => console.log(...m)
const warn = (...m) => console.warn('  ⚠', ...m)

async function readSheet (file) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(file)
  const ws = wb.worksheets[0]
  const rows = []
  let header
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    const vals = row.values.slice(1).map(v => (v && typeof v === 'object' && 'text' in v) ? v.text : v)
    if (n === 1) header = vals.map(v => String(v ?? '').trim())
    else rows.push(Object.fromEntries(header.map((h, i) => [h, vals[i] ?? null])))
  })
  return { header, rows }
}

/** Lecture CSV (séparateur ; ou , détecté, guillemets gérés). */
function readCsv (file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
  const sep = (text.split('\n')[0].match(/;/g) || []).length >= (text.split('\n')[0].match(/,/g) || []).length ? ';' : ','
  const rows = []; let row = [], cur = '', q = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++ } else if (ch === '"') q = false; else cur += ch }
    else if (ch === '"') q = true
    else if (ch === sep) { row.push(cur); cur = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(v => v !== '')) rows.push(row); row = [] }
    else cur += ch
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row) }
  const header = rows.shift().map(h => h.trim())
  return { header, rows: rows.map(r => Object.fromEntries(header.map((h, i) => [h, r[i] === undefined || r[i] === '' ? null : r[i]]))) }
}

/** Reconnaît le format d'un fichier à partir de ses en-têtes. */
function detect (header) {
  const has = cols => Object.values(cols).every(c => header.includes(c))
  for (const [key, f] of Object.entries(FORMATS)) {
    if (has(f.columns)) {
      if (key === 'templateCatalogs' && header.includes(FORMATS.templateApps.columns.iamApp)) continue
      const opt = Object.fromEntries(Object.entries(f.optional || {}).filter(([, c]) => header.includes(c)))
      return { key, map: { ...f.columns, ...opt }, legacy: false }
    }
    if (f.legacyFr && has(f.legacyFr)) {
      if (key === 'templateCatalogs' && header.includes(FORMATS.templateApps.legacyFr.iamApp)) continue
      return { key, map: f.legacyFr, legacy: true }
    }
  }
  return null
}

const pick = (row, map) => Object.fromEntries(Object.entries(map).map(([k, col]) => [k, clean(row[col])]))
const clean = v => v === null || v === undefined ? null : (typeof v === 'string' ? v.trim() : v)
const bool = v => v === 1 || v === '1' || v === true || v === 'X'
const countryOf = id => (id.match(/_([A-Z]{2})$/) || [])[1] || null

async function insertChunks (entity, rows, size = 2000) {
  for (let i = 0; i < rows.length; i += size) await INSERT.into(entity).entries(rows.slice(i, i + size))
}

// ------------------------------------------------------------------ import du référentiel

async function importLibrary (dir, release) {
  const files = fs.readdirSync(dir).filter(f => /\.(xlsx|csv)$/i.test(f) && !f.startsWith('~$')).sort()
  const data = {}
  const legacy = new Set()
  for (const f of files) {
    const { header, rows } = /\.csv$/i.test(f) ? readCsv(path.join(dir, f)) : await readSheet(path.join(dir, f))
    const d = detect(header)
    if (!d) { warn(`${f} : en-têtes non reconnus. Exportez ce fichier en anglais depuis IAM Information System. Ignoré.`); continue }
    if (d.legacy) warn(`${f} : export en français toléré provisoirement (prérequis : exports en anglais).`)
    // Deux fichiers du même format : l'export anglais l'emporte sur un export français.
    if (data[d.key] && d.legacy && !legacy.has(d.key)) { warn(`${f} : ignoré, un export anglais du même format est présent.`); continue }
    if (data[d.key] && !legacy.has(d.key) && !d.legacy) warn(`${f} : deux fichiers « ${FORMATS[d.key].label} », le dernier lu est retenu.`)
    data[d.key] = rows.map(r => pick(r, d.map))
    if (d.legacy) legacy.add(d.key); else legacy.delete(d.key)
    log(`  ✓ ${f} → ${FORMATS[d.key].label} (${rows.length} lignes)`)
  }
  for (const k of ['catalogApps', 'catalogRestrictions', 'catalogScopeItems', 'templateCatalogs'])
    if (!data[k]) throw new Error(`Fichier manquant : ${FORMATS[k].label}`)

  const catalogs = new Map(), apps = new Map(), iamApps = new Map(), rtypes = new Map(), scopeItems = new Map(), templates = new Map()
  const setCat = (id, name, price) => {
    const c = catalogs.get(id) || { ID: id, name: null, priceCategory_ID: null }
    if (name && !c.name) c.name = name
    if (price && !c.priceCategory_ID) c.priceCategory_ID = price
    catalogs.set(id, c)
  }
  const yes = v => v === 1 || v === '1' || v === true || /^(yes|x|true)$/i.test(String(v ?? ''))
  for (const r of data.businessCatalogs || []) {
    setCat(r.catalog, r.catalogName, r.price)
    Object.assign(catalogs.get(r.catalog), {
      readOnly: yes(r.readOnly), status: r.status || null, deprecationRelease: r.deprecationRelease ? String(r.deprecationRelease).replace(/\.0$/, '') : null,
      supportsIamApps: r.supportsIamApps == null ? null : yes(r.supportsIamApps)
    })
  }
  const catalogApps = new Map()
  for (const r of data.catalogApps) {
    setCat(r.catalog, r.catalogName, r.price)
    const appId = r.tcode || r.iamApp
    if (!apps.has(appId)) apps.set(appId, { ID: appId, name: r.appName })
    if (!iamApps.has(r.iamApp)) iamApps.set(r.iamApp, { ID: r.iamApp, name: r.appName, app_ID: appId, appCategory: r.appCategory, appType: r.appType })
    catalogApps.set(`${r.catalog}|${r.iamApp}`, { catalog_ID: r.catalog, iamApp_ID: r.iamApp })
  }
  const catalogRestrictions = new Map()
  for (const r of data.catalogRestrictions) {
    setCat(r.catalog, r.catalogName)
    if (!rtypes.has(r.rtype)) rtypes.set(r.rtype, { ID: r.rtype, name: r.rtypeName })
    catalogRestrictions.set(`${r.catalog}|${r.rtype}|${r.field}`, {
      catalog_ID: r.catalog, restrictionType_ID: r.rtype, field: r.field, write: bool(r.write), read: bool(r.read), valueHelp: bool(r.valueHelp)
    })
  }
  const scopeItemCatalogs = new Map()
  for (const r of data.catalogScopeItems) {
    setCat(r.catalog, r.catalogName, r.price)
    if (!scopeItems.has(r.scopeItem)) scopeItems.set(r.scopeItem, { ID: r.scopeItem, name: r.scopeItemName })
    scopeItemCatalogs.set(`${r.scopeItem}|${r.catalog}`, { scopeItem_ID: r.scopeItem, catalog_ID: r.catalog })
  }
  const templateCatalogs = new Map()
  let dup = 0
  for (const r of data.templateCatalogs) {
    setCat(r.catalog, r.catalogName)
    if (!templates.has(r.template)) templates.set(r.template, { ID: r.template, name: r.templateName, country: countryOf(r.template) })
    else if (r.templateName && !templates.get(r.template).name) templates.get(r.template).name = r.templateName
    if (r.component) catalogs.get(r.catalog).component = r.component
    const k = `${r.template}|${r.catalog}`
    if (templateCatalogs.has(k)) dup++
    templateCatalogs.set(k, { template_ID: r.template, catalog_ID: r.catalog })
  }
  if (dup) warn(`${dup} doublon(s) template → catalogue ignoré(s).`)
  const toDate = v => { const m = String(v || '').match(/^(\d{2})\.(\d{2})\.(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null }
  for (const r of data.roleTemplates || []) {
    const t = templates.get(r.template) || { ID: r.template, name: r.name, country: countryOf(r.template) }
    if (!templates.has(r.template)) warn(`Template ${r.template} sans catalogue dans « Templates – Catalogues ».`)
    Object.assign(t, { name: r.name || t.name, changedOn: toDate(r.changedOn), differsFromRoles: yes(r.differs),
      businessRoleCount: r.roleCount == null ? null : Number(r.roleCount), launchpadSpace: r.space || null })
    templates.set(r.template, t)
  }
  for (const c of catalogs.values()) c.isCustom = !c.ID.startsWith('SAP_')

  // Contrôle de cohérence : Templates – IAM Apps doit se déduire des deux autres fichiers.
  if (data.templateApps) {
    const ko = data.templateApps.filter(r => !templateCatalogs.has(`${r.template}|${r.catalog}`) || !catalogApps.has(`${r.catalog}|${r.iamApp}`))
    if (ko.length) warn(`${ko.length} ligne(s) Templates – IAM Apps incohérentes avec les autres fichiers (ex. ${ko.slice(0, 3).map(r => r.template + '/' + r.catalog + '/' + r.iamApp).join(', ')}).`)
    else log(`  ✓ Contrôle de cohérence Templates – IAM Apps : ${data.templateApps.length} lignes cohérentes`)
  }
  const knownPrices = new Set((await SELECT.from('ads.lib.PriceCategories')).map(p => p.ID))
  for (const c of catalogs.values()) if (c.priceCategory_ID && !knownPrices.has(c.priceCategory_ID)) {
    warn(`Catégorie de prix inconnue « ${c.priceCategory_ID} » (catalogue ${c.ID}) : ajoutée, hors total FUE.`)
    await INSERT.into('ads.lib.PriceCategories').entries({ ID: c.priceCategory_ID, rank: 0, inFueTotal: false, defaultWeight: 0 })
    knownPrices.add(c.priceCategory_ID)
  }

  await UPSERT.into('ads.lib.SapReleases').entries({ ID: release, description: `Import du ${new Date().toISOString().slice(0, 10)}`, importedAt: new Date().toISOString() })
  for (const e of ['TemplateCatalogs', 'ScopeItemCatalogs', 'CatalogRestrictions', 'CatalogApps', 'IamApps', 'Apps', 'RestrictionTypes', 'RoleTemplates', 'BusinessCatalogs'])
    await DELETE.from(`ads.lib.${e}`)
  // Les scope items sont aussi créés par l'import du scoping : on complète sans effacer.
  await insertChunks('ads.lib.BusinessCatalogs', [...catalogs.values()])
  await insertChunks('ads.lib.Apps', [...apps.values()])
  await insertChunks('ads.lib.IamApps', [...iamApps.values()])
  await insertChunks('ads.lib.CatalogApps', [...catalogApps.values()])
  await insertChunks('ads.lib.RestrictionTypes', [...rtypes.values()])
  await insertChunks('ads.lib.CatalogRestrictions', [...catalogRestrictions.values()])
  await UPSERT.into('ads.lib.ScopeItems').entries([...scopeItems.values()])
  await insertChunks('ads.lib.ScopeItemCatalogs', [...scopeItemCatalogs.values()])
  await insertChunks('ads.lib.RoleTemplates', [...templates.values()])
  await insertChunks('ads.lib.TemplateCatalogs', [...templateCatalogs.values()])

  const cv = [...catalogs.values()], tv = [...templates.values()]
  log(`  Référentiel ${release} : ${templates.size} templates, ${catalogs.size} catalogues, ${iamApps.size} apps IAM (${apps.size} apps), ` +
    `${rtypes.size} types de restriction, ${scopeItems.size} scope items.`)
  if (data.businessCatalogs) log(`  Catalogues : ${cv.filter(c => c.readOnly).length} en lecture seule, ${cv.filter(c => c.status).length} obsolètes, ${cv.filter(c => c.isCustom).length} créés par le client.`)
  if (data.roleTemplates) log(`  Templates : ${tv.filter(t => t.businessRoleCount > 0).length} provisionnés sur le tenant, ${tv.filter(t => t.differsFromRoles).length} modifiés par SAP depuis la génération des rôles.`)
}

// ------------------------------------------------------------------ import du scoping (PDF Manage Your Solution)

async function parseScopePdf (file) {
  const pdf = require('pdf-parse')
  // Uint8Array et non Buffer : pdf.js (pdf-parse 1.1.4) ignore le décalage mémoire du Buffer,
  // non nul avec les Node récents (« bad XRef entry »).
  const { text } = await pdf(new Uint8Array(fs.readFileSync(file)))
  const header = {}
  const items = new Map()
  let domain = null
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (!line) continue
    let m
    if ((m = line.match(/^Workspace:\s*(.+)$/))) { header.workspace = m[1]; continue }
    if ((m = line.match(/^Countries\/Regions:\s*(.+)$/))) { header.countries = m[1]; continue }
    if ((m = line.match(/^Languages:\s*(.+)$/))) { header.languages = m[1]; continue }
    if (/^(My Selected Scope|Description:|Sector:|Scenarios$)/.test(line)) continue
    if ((m = line.match(/^•?\s*(.*?)\s*\(([0-9A-Z]{3})\)$/))) {
      const it = items.get(m[2]) || { id: m[2], name: m[1], domains: new Set() }
      if (domain) it.domains.add(domain)
      items.set(m[2], it)
    } else if (!line.startsWith('•')) domain = line
  }
  return { header, items: [...items.values()] }
}

async function importScope (file, env, dossier) {
  const { header, items } = await parseScopePdf(file)
  const countries = (header.countries || '').split(',').map(s => s.trim()).filter(Boolean)
  const iso = countries.map(c => COUNTRIES[c] || c.slice(0, 2).toUpperCase())
  const unknown = countries.filter(c => !COUNTRIES[c])
  if (unknown.length) warn(`Pays non reconnus, codifiés approximativement : ${unknown.join(', ')}`)

  await UPSERT.into('ads.DossierSettings').entries({ ID: 'MAIN', name: dossier || header.workspace?.split(' - ')[0] || 'Dossier' })
  await UPSERT.into('ads.Environments').entries({ ID: env, name: header.workspace || env, countries: iso.join(','), languages: header.languages })

  // Libellés repris du référentiel quand il les connaît (le PDF peut être altéré).
  const known = new Map((await SELECT.from('ads.lib.ScopeItems')).map(s => [s.ID, s.name]))
  const newOnes = items.filter(i => !known.has(i.id)).map(i => ({ ID: i.id, name: i.name }))
  if (newOnes.length) await UPSERT.into('ads.lib.ScopeItems').entries(newOnes)

  await DELETE.from('ads.DossierScopeItems').where({ environment_ID: env })
  await insertChunks('ads.DossierScopeItems', items.map(i => ({
    environment_ID: env, scopeItem_ID: i.id, domains: [...i.domains].join(' | '), usageStatus: 'ACTIVATED'
  })))
  const withCatalogs = await SELECT.from('ads.lib.ScopeItemCatalogs').columns('scopeItem_ID').where({ scopeItem_ID: { in: items.map(i => i.id) } })
  const covered = new Set(withCatalogs.map(x => x.scopeItem_ID))
  log(`  Scoping ${env} (${header.workspace}) : ${items.length} scope items, pays ${iso.join(', ')}, ` +
    `${covered.size} avec catalogues dédiés, ${items.length - covered.size} sans.`)
}

// ------------------------------------------------------------------ main

;(async () => {
  if (!args.dir && !args.scope) {
    console.log('Usage : node scripts/import.js --dir <exports> --release <2508> [--scope <scope.pdf> --env DEV] [--dossier <nom>] [--reset]')
    process.exit(1)
  }
  if (args.reset || !fs.existsSync(path.join(__dirname, '../db/ads.sqlite'))) {
    log('Création de la base…')
    await cds.deploy('*').to('db')
  } else await cds.connect.to('db')

  if (args.dir) {
    if (!args.release) throw new Error('--release obligatoire : la version SAP n\'apparaît pas dans les exports.')
    log(`Import du référentiel depuis ${args.dir}`)
    await importLibrary(args.dir, String(args.release))
  }
  if (args.scope) {
    // Chemin du PDF : tel quel, sinon relatif au dossier des exports (--dir).
    if (!fs.existsSync(args.scope) && args.dir && fs.existsSync(path.join(args.dir, args.scope))) args.scope = path.join(args.dir, args.scope)
    log(`Import du scoping depuis ${args.scope}`)
    await importScope(args.scope, args.env || 'DEV', args.dossier)
    if (args.release) await UPDATE('ads.Environments').set({ release_ID: String(args.release) }).where({ ID: args.env || 'DEV' })
  }
  log('Terminé.')
  await cds.disconnect?.()
})().catch(e => { console.error('✗', e.message); process.exit(1) })
