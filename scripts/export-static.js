#!/usr/bin/env node
/*
 * Produit une version statique de l'interface (dist/) : instantané des données du dossier
 * + réimplémentation côté navigateur des fonctions de lecture de AnalysisService.
 *   node scripts/export-static.js
 */
const fs = require('fs')
const path = require('path')
const cds = require('@sap/cds')

;(async () => {
  await cds.connect.to('db')
  const out = path.join(__dirname, '../dist')
  fs.mkdirSync(out, { recursive: true })

  const [settings, envs, prices, weights, cats, iam, cas, rcount, tcount, profiles, roles, roleCatalogs, profileRoles, users, userProfiles, userRoles, envRoles, sod, rel] = await Promise.all([
    SELECT.one.from('ads.DossierSettings'),
    SELECT.from('ads.Environments').columns('ID', 'name', 'release_ID', 'countries'),
    SELECT.from('ads.lib.PriceCategories'),
    SELECT.from('ads.FueWeights'),
    SELECT.from('ads.lib.BusinessCatalogs').columns('ID', 'name', 'priceCategory_ID', 'readOnly', 'status', 'component', 'isCustom').orderBy('ID'),
    SELECT.from('ads.lib.IamApps').columns('ID', 'name', 'app_ID').orderBy('ID'),
    SELECT.from('ads.lib.CatalogApps'),
    SELECT.from('ads.lib.CatalogRestrictions').columns('catalog_ID', 'count(distinct restrictionType_ID) as n').groupBy('catalog_ID'),
    SELECT.from('ads.lib.TemplateCatalogs').columns('catalog_ID', 'count(1) as n').groupBy('catalog_ID'),
    SELECT.from('ads.BusinessProfiles').columns('ID', 'name', 'origin'),
    SELECT.from('ads.BusinessRoles').columns('ID', 'name', 'roleType', 'leadingRole_ID', 'origin'),
    SELECT.from('ads.RoleCatalogs'),
    SELECT.from('ads.ProfileRoles'),
    SELECT.from('ads.Users').columns('ID', 'name'),
    SELECT.from('ads.UserProfiles'),
    SELECT.from('ads.UserRoles'),
    SELECT.from('ads.EnvironmentRoles'),
    SELECT.from('ads.lib.SodRules'),
    SELECT.from('ads.lib.SapReleases')
  ])
  const w = new Map(weights.map(x => [x.category_ID, Number(x.weight)]))
  const ci = new Map(cats.map((c, i) => [c.ID, i])), ai = new Map(iam.map((a, i) => [a.ID, i]))
  const rc = new Map(rcount.map(r => [r.catalog_ID, r.n])), tc = new Map(tcount.map(r => [r.catalog_ID, r.n]))
  const envRolesBy = {}
  for (const e of envRoles) (envRolesBy[e.environment_ID] ||= []).push(e.role_ID)

  const data = {
    meta: { dossier: settings?.name, licenseModel: settings?.licenseModel || 'FUE', releases: rel.map(r => r.ID), generated: new Date().toISOString().slice(0, 10) },
    envs: envs.map(e => ({ ID: e.ID, name: e.name })),
    prices: prices.map(p => ({ ID: p.ID, rank: p.rank, inFueTotal: !!p.inFueTotal, weight: w.has(p.ID) ? w.get(p.ID) : Number(p.defaultWeight) })),
    catalogs: cats.map(c => [c.ID, c.name, c.priceCategory_ID, rc.get(c.ID) || 0, tc.get(c.ID) || 0, c.readOnly ? 1 : 0, c.status === 'Deprecated' ? 1 : 0, c.component, c.isCustom ? 1 : 0]),
    apps: iam.map(a => [a.ID, a.name, a.app_ID]),
    catApps: cas.map(x => [ci.get(x.catalog_ID), ai.get(x.iamApp_ID)]).filter(([c, a]) => c !== undefined && a !== undefined),
    profiles, roles,
    roleCatalogs: roleCatalogs.map(x => [x.role_ID, x.catalog_ID]),
    profileRoles: profileRoles.map(x => [x.profile_ID, x.role_ID]),
    users,
    userProfiles: userProfiles.map(x => [x.user_ID, x.profile_ID]),
    userRoles: userRoles.map(x => [x.user_ID, x.role_ID]),
    envRoles: envRolesBy,
    sod: sod.map(r => ({ ID: r.ID, name: r.name, severity: r.severity, a: r.catalogA_ID, b: r.catalogB_ID }))
  }
  fs.writeFileSync(path.join(out, 'data.json'), JSON.stringify(data))
  fs.copyFileSync(path.join(__dirname, 'local-api.js'), path.join(out, 'local-api.js'))
  let html = fs.readFileSync(path.join(__dirname, '../app/index.html'), 'utf8')
  html = html.replace('<title>Authorization Design Studio – POC</title>',
    '<title>Authorization Design Studio – POC</title>\n<meta name="claude:search" content="Prototype interactif d\'un outil de conception des autorisations SAP S/4HANA Cloud Public Edition. On recherche des profils, rôles, catalogues, apps ou utilisateurs, et un schéma en colonnes montre leurs liens par système DEV, TEST et PROD, avec licences FUE et conflits de séparation des tâches. Interface claire en colonnes colorées, façon explorateur d\'autorisations.">')
  html = html.replace('<script>\nconst API', '<script src="local-api.js"></script>\n<script>\nconst API')
  html = html.replace('<span class="dossier" id="dossier">…</span>',
    '<span class="dossier" id="dossier">…</span>\n  <span style="font-size:12px;color:var(--warn);background:var(--warn-bg);padding:2px 8px;border-radius:5px">Instantané statique · référentiel SAP réel, profils, utilisateurs et règles SoD de démonstration</span>')
  fs.writeFileSync(path.join(out, 'index.html'), html)
  const kb = f => Math.round(fs.statSync(path.join(out, f)).size / 1024)
  console.log(`dist/ : index.html ${kb('index.html')} Ko, local-api.js ${kb('local-api.js')} Ko, data.json ${kb('data.json')} Ko`)
})().catch(e => { console.error(e); process.exit(1) })
