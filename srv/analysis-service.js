const cds = require('@sap/cds')
const { loadDesign, loadPricing, groupBy } = require('./lib/context')

const MAX_APPS_PER_CATALOG = 40
const MIN_GROUP = 2                                   // taille minimale d'une zone avant regroupement
const TRANSVERSE = new Set(['CA', 'CMD', 'CORE', 'A4C', 'BC']) // modules transverses
const TYPES = ['PROFILE', 'ROLE', 'CATALOG', 'APP', 'TEMPLATE', 'SCOPE_ITEM', 'USER']

module.exports = class AnalysisService extends cds.ApplicationService {
  init () {
    this.on('search', req => search(req.data))
    this.on('graph', async req => JSON.stringify(await graphData(req.data)))
    this.on('userAnalysis', async req => JSON.stringify(await userAnalysis(req.data.user)))
    this.on('licenseSummary', async () => JSON.stringify(await licenseSummary()))
    this.on('catalogOptionsForApp', async req => JSON.stringify(await catalogOptionsForApp(req.data.app)))
    this.on('proposeProfiles', async req => JSON.stringify(await proposeProfiles(req.data)))
    this.on('applyProposal', async req => JSON.stringify(await applyProposal(req.data, req)))
    return super.init()
  }
}

// ---------------------------------------------------------------- recherche

async function search ({ q, types, top }) {
  q = (q || '').trim().toLowerCase()
  if (q.length < 2) return []
  const wanted = types ? types.split(',').map(t => t.trim().toUpperCase()) : TYPES
  const n = Math.min(top || 15, 100)
  const p = `%${q}%`
  const like = from => SELECT.from(from).where`tolower(ID) like ${p} or tolower(name) like ${p}`.limit(n)
  const jobs = {
    PROFILE: () => SELECT.from('ads.BusinessProfiles').where`tolower(name) like ${p}`.limit(n)
      .then(r => r.map(x => hit('PROFILE', x.ID, x.name, x.origin))),
    ROLE: () => like('ads.BusinessRoles').then(r => r.map(x => hit('ROLE', x.ID, x.name, x.roleType))),
    CATALOG: () => like('ads.lib.BusinessCatalogs').then(r => r.map(x => hit('CATALOG', x.ID, x.name,
      [x.priceCategory_ID, x.readOnly && 'lecture seule', x.status === 'Deprecated' && 'obsolète'].filter(Boolean).join(' · ')))),
    APP: () => like('ads.lib.IamApps').then(r => r.map(x => hit('APP', x.ID, x.name, x.app_ID))),
    TEMPLATE: () => like('ads.lib.RoleTemplates').then(r => r.map(x => hit('TEMPLATE', x.ID, x.name, x.country))),
    SCOPE_ITEM: () => like('ads.lib.ScopeItems').then(r => r.map(x => hit('SCOPE_ITEM', x.ID, x.name))),
    USER: () => like('ads.Users').then(r => r.map(x => hit('USER', x.ID, x.name)))
  }
  const res = await Promise.all(wanted.filter(t => jobs[t]).map(t => jobs[t]()))
  return res.flat()
}
const hit = (type, id, label, info) => ({ type, id, label, info: info ?? null })

// ---------------------------------------------------------------- graphe

async function graphData ({ roots, environment }) {
  const d = await loadDesign()
  const env = environment && environment !== 'DESIGN' ? environment : null
  const deployed = env ? d.rolesDeployedOn(env) : null

  const P = new Set(), R = new Set(), C = new Set(), A = new Set()
  const links = new Set()
  const highlighted = new Set()
  const appsByCatalogFocus = new Map() // catalogue -> apps à montrer (si la racine est une app)

  // relations inverses rôle <- catalogue
  const rolesOfCatalog = new Map()
  for (const id of d.roles.keys())
    for (const c of d.catalogsOfRole(id)) {
      if (!rolesOfCatalog.has(c)) rolesOfCatalog.set(c, [])
      rolesOfCatalog.get(c).push(id)
    }

  const addRoleDown = r => {
    R.add(r)
    for (const c of d.catalogsOfRole(r)) { C.add(c); links.add(`R:${r}|C:${c}`) }
  }
  const addRoleUp = (r, onlyProfiles) => {
    R.add(r)
    for (const p of d.profilesOfRole.get(r) || [])
      if (!onlyProfiles || onlyProfiles.has(p)) { P.add(p); links.add(`P:${p}|R:${r}`) }
  }
  const addCatalogUp = c => {
    C.add(c)
    for (const r of rolesOfCatalog.get(c) || []) { links.add(`R:${r}|C:${c}`); addRoleUp(r) }
  }

  const list = (roots || '').split(',').map(s => s.trim()).filter(Boolean).map(s => {
    const i = s.indexOf(':'); return { type: s.slice(0, i).toUpperCase(), id: s.slice(i + 1) }
  })
  const full = list.length === 0
  if (full) {
    for (const p of d.profiles.keys()) P.add(p)
    for (const r of d.roles.keys()) { addRoleDown(r); addRoleUp(r) }
  }
  for (const { type, id } of list) {
    if (type === 'PROFILE') {
      P.add(id); highlighted.add(`P:${id}`)
      for (const r of d.rolesOfProfile.get(id) || []) { links.add(`P:${id}|R:${r}`); addRoleDown(r) }
    } else if (type === 'ROLE') {
      highlighted.add(`R:${id}`); addRoleDown(id); addRoleUp(id)
    } else if (type === 'CATALOG') {
      highlighted.add(`C:${id}`); addCatalogUp(id); appsByCatalogFocus.set(id, null)
    } else if (type === 'APP') {
      const variants = await SELECT.from('ads.lib.IamApps').columns('ID').where({ ID: id, or: { app_ID: id } })
      const ids = variants.map(v => v.ID)
      if (!ids.length) continue
      const cas = await SELECT.from('ads.lib.CatalogApps').where({ iamApp_ID: { in: ids } })
      for (const v of ids) { A.add(v); highlighted.add(`A:${v}`) }
      for (const ca of cas) {
        addCatalogUp(ca.catalog_ID); links.add(`C:${ca.catalog_ID}|A:${ca.iamApp_ID}`)
        const s = appsByCatalogFocus.get(ca.catalog_ID) || new Set()
        if (s) { s.add(ca.iamApp_ID); appsByCatalogFocus.set(ca.catalog_ID, s) }
      }
    } else if (type === 'USER') {
      const mine = new Set(d.profilesOfUser.get(id) || [])
      for (const [r] of d.rolesOfUser(id)) { addRoleDown(r); addRoleUp(r, mine) }
      for (const p of mine) P.add(p)
    }
  }

  // apps des catalogues affichés (sauf vue complète : trop volumineux)
  const catalogIds = [...C]
  const catInfo = catalogIds.length
    ? await SELECT.from('ads.lib.BusinessCatalogs').columns('ID', 'name', 'priceCategory_ID', 'readOnly', 'status', 'component', 'isCustom').where({ ID: { in: catalogIds } })
    : []
  const appCount = new Map()
  if (catalogIds.length) {
    const counts = await SELECT.from('ads.lib.CatalogApps').columns('catalog_ID', 'count(1) as n')
      .where({ catalog_ID: { in: catalogIds } }).groupBy('catalog_ID')
    for (const c of counts) appCount.set(c.catalog_ID, c.n)
    if (!full) {
      const expand = catalogIds.filter(c => !appsByCatalogFocus.has(c) || appsByCatalogFocus.get(c) === null)
      if (expand.length) {
        const cas = await SELECT.from('ads.lib.CatalogApps').where({ catalog_ID: { in: expand } })
        const byCat = groupBy(cas, 'catalog_ID', 'iamApp_ID')
        for (const [c, apps] of byCat) {
          if (apps.length > MAX_APPS_PER_CATALOG && !highlighted.has(`C:${c}`)) continue // trop d'apps : compteur seulement
          for (const a of apps.slice(0, highlighted.has(`C:${c}`) ? 500 : MAX_APPS_PER_CATALOG)) { A.add(a); links.add(`C:${c}|A:${a}`) }
        }
      }
    }
  }
  const appInfo = A.size
    ? await SELECT.from('ads.lib.IamApps').columns('ID', 'name', 'app_ID').where({ ID: { in: [...A] } })
    : []

  const nodes = []
  for (const p of P) {
    const roles = (d.rolesOfProfile.get(p) || [])
    const notDeployed = deployed ? roles.length > 0 && roles.every(r => !deployed.has(r)) : false
    nodes.push({ id: `P:${p}`, layer: 0, type: 'PROFILE', key: p, label: d.profiles.get(p)?.name || p, notDeployed })
  }
  for (const r of R) {
    const role = d.roles.get(r) || {}
    nodes.push({
      id: `R:${r}`, layer: 1, type: 'ROLE', key: r, label: r, name: role.name, roleType: role.roleType,
      leadingRole: role.leadingRole_ID || null,
      shared: (d.profilesOfRole.get(r) || []).length > 1,
      notDeployed: deployed ? !deployed.has(r) : false
    })
  }
  const inDesign = new Set(rolesOfCatalog.keys())
  for (const c of catInfo)
    nodes.push({
      id: `C:${c.ID}`, layer: 2, type: 'CATALOG', key: c.ID, label: c.ID, name: c.name,
      priceCategory: c.priceCategory_ID, appCount: appCount.get(c.ID) || 0, inDesign: inDesign.has(c.ID),
      readOnly: !!c.readOnly, deprecated: c.status === 'Deprecated', component: c.component, isCustom: !!c.isCustom
    })
  for (const a of appInfo)
    nodes.push({ id: `A:${a.ID}`, layer: 3, type: 'APP', key: a.ID, label: a.app_ID || a.ID, name: a.name })

  const ids = new Set(nodes.map(n => n.id))
  return {
    environment: env || 'DESIGN',
    nodes,
    links: [...links].map(l => l.split('|')).filter(([s, t]) => ids.has(s) && ids.has(t)).map(([source, target]) => ({ source, target })),
    highlighted: [...highlighted]
  }
}

// ---------------------------------------------------------------- licences & SoD

async function userAnalysis (uid, ctx) {
  const d = ctx?.design || await loadDesign()
  const pricing = ctx?.pricing || await loadPricing()
  const roles = d.rolesOfUser(uid)
  const paths = new Map() // catalogue -> [{role, via, profile}]
  for (const [r, via] of roles)
    for (const c of d.catalogsOfRole(r)) {
      if (!paths.has(c)) paths.set(c, [])
      paths.get(c).push({ role: r, ...via })
    }
  const catIds = [...paths.keys()]
  const cats = catIds.length
    ? (ctx?.catalogs ? catIds.map(id => ctx.catalogs.get(id)).filter(Boolean)
      : await SELECT.from('ads.lib.BusinessCatalogs').columns('ID', 'name', 'priceCategory_ID').where({ ID: { in: catIds } }))
    : []

  let top = null
  for (const c of cats) {
    const pc = pricing.category.get(c.priceCategory_ID)
    if (pc?.inFueTotal && (!top || pc.rank > top.rank)) top = pc
  }
  const triggers = top ? cats.filter(c => c.priceCategory_ID === top.ID).map(c => ({ catalog: c.ID, name: c.name, paths: paths.get(c.ID) })) : []
  const addOns = cats.filter(c => !pricing.category.get(c.priceCategory_ID)?.inFueTotal)
    .map(c => ({ catalog: c.ID, priceCategory: c.priceCategory_ID }))

  let sod = []
  if (catIds.length) {
    const rules = ctx?.sodRules || await SELECT.from('ads.lib.SodRules')
    const set = new Set(catIds)
    sod = rules.filter(r => set.has(r.catalogA_ID) && set.has(r.catalogB_ID))
      .map(r => ({ rule: r.ID, name: r.name, severity: r.severity, catalogA: r.catalogA_ID, catalogB: r.catalogB_ID }))
  }
  return {
    user: uid,
    name: d.users.get(uid)?.name,
    licenseModel: pricing.model,
    category: top?.ID || null,
    fue: top ? round(top.weight, 4) : 0,
    triggers,
    // surclassement potentiel : un seul catalogue porte la catégorie la plus haute
    singleTrigger: triggers.length === 1,
    addOns,
    roles: [...roles].map(([r, via]) => ({ role: r, ...via })),
    catalogs: catIds.length,
    sod
  }
}

async function licenseSummary () {
  const design = await loadDesign()
  const pricing = await loadPricing()
  const catalogs = new Map((await SELECT.from('ads.lib.BusinessCatalogs').columns('ID', 'name', 'priceCategory_ID')).map(c => [c.ID, c]))
  const sodRules = await SELECT.from('ads.lib.SodRules')
  const ctx = { design, pricing, catalogs, sodRules }
  const users = await Promise.all([...design.users.keys()].map(u => userAnalysis(u, ctx)))
  const byCategory = {}
  let total = 0
  const triggerCount = new Map()
  for (const u of users) {
    const k = u.category || 'Aucune'
    byCategory[k] = (byCategory[k] || 0) + 1
    total += u.fue
    if (u.singleTrigger) {
      const c = u.triggers[0].catalog
      triggerCount.set(c, (triggerCount.get(c) || 0) + 1)
    }
  }
  return {
    licenseModel: pricing.model,
    users: users.length,
    totalFue: round(total, 2),
    byCategory,
    // catalogues qui, à eux seuls, font monter des utilisateurs dans leur catégorie
    upgradeTriggers: [...triggerCount].sort((a, b) => b[1] - a[1]).slice(0, 20)
      .map(([catalog, users]) => ({ catalog, name: catalogs.get(catalog)?.name, priceCategory: catalogs.get(catalog)?.priceCategory_ID, users })),
    sodConflicts: users.reduce((n, u) => n + u.sod.length, 0),
    details: users.map(({ user, name, category, fue, singleTrigger, sod }) => ({ user, name, category, fue, singleTrigger, sodConflicts: sod.length }))
  }
}

// ---------------------------------------------------------------- conception par les apps

async function catalogOptionsForApp (app) {
  const variants = await SELECT.from('ads.lib.IamApps').where({ ID: app, or: { app_ID: app } })
  if (!variants.length) return { app, variants: [], options: [] }
  const vids = variants.map(v => v.ID)
  const cas = await SELECT.from('ads.lib.CatalogApps').where({ iamApp_ID: { in: vids } })
  const catIds = [...new Set(cas.map(c => c.catalog_ID))]
  if (!catIds.length) return { app, variants, options: [] }
  const [cats, prices, appCounts, restrCounts, tplCounts, d] = await Promise.all([
    SELECT.from('ads.lib.BusinessCatalogs').columns('ID', 'name', 'priceCategory_ID', 'readOnly', 'status', 'deprecationRelease').where({ ID: { in: catIds } }),
    SELECT.from('ads.lib.PriceCategories'),
    SELECT.from('ads.lib.CatalogApps').columns('catalog_ID', 'count(1) as n').where({ catalog_ID: { in: catIds } }).groupBy('catalog_ID'),
    SELECT.from('ads.lib.CatalogRestrictions').columns('catalog_ID', 'count(distinct restrictionType_ID) as n').where({ catalog_ID: { in: catIds } }).groupBy('catalog_ID'),
    SELECT.from('ads.lib.TemplateCatalogs').columns('catalog_ID', 'count(1) as n').where({ catalog_ID: { in: catIds } }).groupBy('catalog_ID'),
    loadDesign()
  ])
  const rank = new Map(prices.map(p => [p.ID, p.rank]))
  const m = rows => new Map(rows.map(r => [r.catalog_ID, r.n]))
  const ac = m(appCounts), rc = m(restrCounts), tc = m(tplCounts)
  const usedBy = new Map()
  for (const r of d.roles.keys()) for (const c of d.catalogsOfRole(r)) {
    if (!usedBy.has(c)) usedBy.set(c, []); usedBy.get(c).push(r)
  }
  const options = cats.map(c => ({
    catalog: c.ID,
    name: c.name,
    priceCategory: c.priceCategory_ID,
    readOnly: !!c.readOnly,
    deprecated: c.status === 'Deprecated' ? (c.deprecationRelease || true) : false,
    variants: cas.filter(x => x.catalog_ID === c.ID).map(x => x.iamApp_ID),
    otherApps: (ac.get(c.ID) || 1) - 1,        // effet de bord : apps accordées en plus
    restrictionTypes: rc.get(c.ID) || 0,
    templates: tc.get(c.ID) || 0,
    alreadyInRoles: usedBy.get(c.ID) || []
  })).sort((a, b) => (!!a.deprecated - !!b.deprecated) || (rank.get(a.priceCategory) ?? 99) - (rank.get(b.priceCategory) ?? 99) ||
    (b.readOnly - a.readOnly) || a.otherApps - b.otherApps)
  // Une recommandation par variante : « afficher » et « gérer » ne rendent pas le même service.
  return {
    app,
    variants: variants.map(v => {
      const opts = options.filter(o => o.variants.includes(v.ID))
      return { id: v.ID, name: v.name, appCategory: v.appCategory, recommended: opts[0]?.catalog || null, options: opts.map(o => o.catalog) }
    }),
    options
  }
}

// ---------------------------------------------------------------- proposition de profils

async function perimeter (environment) {
  const env = await SELECT.one.from('ads.Environments').where({ ID: environment })
  if (!env) throw Object.assign(new Error(`Environnement inconnu : ${environment}`), { code: 404 })
  const dsi = await SELECT.from('ads.DossierScopeItems').columns('scopeItem_ID', 'usageStatus').where({ environment_ID: environment })
  const used = new Set(dsi.filter(s => s.usageStatus === 'USED').map(s => s.scopeItem_ID))
  const sic = await SELECT.from('ads.lib.ScopeItemCatalogs')
  const scopeOfCatalog = groupBy(sic, 'catalog_ID', 'scopeItem_ID')
  const usedCats = new Set(sic.filter(x => used.has(x.scopeItem_ID)).map(x => x.catalog_ID))
  const dep = await SELECT.from('ads.lib.BusinessCatalogs').columns('ID', 'deprecationRelease').where({ status: 'Deprecated' })
  const deprecated = new Map(dep.map(d => [d.ID, d.deprecationRelease]))
  return { env, used, scopeOfCatalog, usedCats, deprecated, countries: (env.countries || '').split(',').map(s => s.trim()).filter(Boolean) }
}

/** Épure un template : garde les catalogues des scope items utilisés + les catalogues indépendants du scoping. */
function purge (catalogs, per) {
  const kept = [], independent = [], removed = []
  for (const c of catalogs) {
    const sis = per.scopeOfCatalog.get(c)
    if (per.deprecated?.has(c)) removed.push({ catalog: c, reason: 'DEPRECATED', release: per.deprecated.get(c) })
    else if (!sis) { independent.push(c); kept.push(c) } else if (per.usedCats.has(c)) kept.push(c)
    else removed.push({ catalog: c, reason: 'SCOPE_NOT_USED', scopeItems: sis })
  }
  return { kept, independent, removed }
}

async function proposeProfiles ({ environment, minCoverage }) {
  const per = await perimeter(environment)
  if (!per.used.size) return { environment, usedScopeItems: 0, message: 'Aucun scope item qualifié « USED » : qualifiez l\'usage du scoping avant de demander des propositions.', proposals: [] }
  const [templates, tcs] = await Promise.all([
    SELECT.from('ads.lib.RoleTemplates').columns('ID', 'name', 'country', 'businessRoleCount', 'differsFromRoles', 'changedOn'),
    SELECT.from('ads.lib.TemplateCatalogs')
  ])
  const catsOf = groupBy(tcs, 'template_ID', 'catalog_ID')
  const min = minCoverage ?? 0.2
  const proposals = []
  for (const t of templates) {
    if (t.country && per.countries.length && !per.countries.includes(t.country)) continue
    const cats = catsOf.get(t.ID) || []
    const scoped = cats.filter(c => per.scopeOfCatalog.has(c))
    const usedHere = scoped.filter(c => per.usedCats.has(c))
    if (!usedHere.length) continue
    const coverage = usedHere.length / scoped.length
    if (coverage < min) continue
    const sis = new Set(usedHere.flatMap(c => per.scopeOfCatalog.get(c)).filter(s => per.used.has(s)))
    const p = purge(cats, per)
    proposals.push({
      template: t.ID, name: t.name, country: t.country,
      provisioned: t.businessRoleCount == null ? null : t.businessRoleCount > 0,
      changedBySap: !!t.differsFromRoles, changedOn: t.changedOn,
      coverage: round(coverage, 3),
      usedScopeItems: [...sis].sort(),
      catalogs: cats.length, kept: p.kept.length, independent: p.independent.length, removed: p.removed.length,
      removedCatalogs: p.removed
    })
  }
  proposals.sort((a, b) => b.coverage - a.coverage || b.usedScopeItems.length - a.usedScopeItems.length)
  return { environment, usedScopeItems: per.used.size, perimeterCatalogs: per.usedCats.size, proposals }
}

/**
 * Préfixe de la convention de nommage (présentation « Gouvernance et concept des autorisations ») :
 * ZU_ sans restriction (starter), ZM_ maître, ZD_ dérivé, ZS_ système / config / admin, ZR_ lecture seule.
 * Un rôle proposé depuis un template naît « sans restriction » ; il devient maître (ZM_) quand on le décline en dérivés.
 */
const SYSTEM_TEMPLATES = /^SAP_BR_(ADMIN|CONF|CONFIG|BPC_EXPERT|EXTENSIBILITY|SYSTEM|ANALYTICS_SPECIALIST|APPL_SUP|BANK_INT|BUSINESS_PROCESS_SPEC)/
function prefixOf (template, catalogs, readOnly) {
  if (SYSTEM_TEMPLATES.test(template)) return 'ZS'
  if (catalogs.length && catalogs.every(c => readOnly.has(c))) return 'ZR'
  return 'ZU'
}

/** Zone fonctionnelle d'un catalogue, ex. SAP_FIN_BC_AP_INV_PROC_PC -> FIN_AP. */
function areaOf (catalogId) {
  const parts = catalogId.split('_')
  const i = parts.indexOf('BC')
  return i > 0 ? `${parts[1]}_${parts[i + 1] || 'GEN'}` : (parts[1] || 'GEN')
}

async function applyProposal ({ template, environment, profileName }, req) {
  const per = await perimeter(environment)
  const t = await SELECT.one.from('ads.lib.RoleTemplates').where({ ID: template })
  if (!t) return req.reject(404, `Template inconnu : ${template}`)
  const tcs = await SELECT.from('ads.lib.TemplateCatalogs').where({ template_ID: template })
  const p = purge(tcs.map(x => x.catalog_ID), per)
  if (!p.kept.length) return req.reject(400, 'Aucun catalogue conservé après épuration.')

  const cats = await SELECT.from('ads.lib.BusinessCatalogs').columns('ID', 'priceCategory_ID', 'component', 'readOnly').where({ ID: { in: p.kept } })
  const readOnly = new Set(cats.filter(c => c.readOnly).map(c => c.ID))
  const prices = new Map((await SELECT.from('ads.lib.PriceCategories')).map(x => [x.ID, x]))
  // Découpage granulaire : une zone fonctionnelle x un palier de prix (les catalogues Advanced sont isolés).
  // Les modules transverses sont regroupés par module ; une zone isolée (1 catalogue) rejoint
  // le groupe « divers » de son module, pour éviter une poussière de rôles mono-catalogue.
  const tierOf = c => (prices.get(c.priceCategory_ID)?.rank ?? 0) >= 30 ? 'ADV' : 'STD'
  // Zone = composant d'application SAP sur deux niveaux (FI-AP, MM-PUR, LO-MD…) ; à défaut, déduite de l'ID.
  const zoneOf = c => c.component ? c.component.split('-').slice(0, 2).join('_') : areaOf(c.ID)
  const moduleOf = c => c.component ? c.component.split('-')[0] : (c.ID.split('_')[1] || 'GEN')
  const areaCount = new Map()
  for (const c of cats) { const k = `${zoneOf(c)}_${tierOf(c)}`; areaCount.set(k, (areaCount.get(k) || 0) + 1) }
  const groups = new Map()
  for (const c of cats) {
    const tier = tierOf(c), mod = moduleOf(c)
    let k = `${zoneOf(c)}_${tier}`
    if (TRANSVERSE.has(mod)) k = `${mod}_${tier}`
    else if (areaCount.get(k) < MIN_GROUP) k = `${mod}_MISC_${tier}`
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(c.ID)
  }

  // Réutilisation (partage) d'un rôle existant au contenu identique : jamais de fusion.
  const existing = await SELECT.from('ads.RoleCatalogs').columns('role_ID', 'catalog_ID')
  const setsByRole = groupBy(existing, 'role_ID', 'catalog_ID')
  const sig = arr => [...arr].sort().join('|')
  const roleBySig = new Map([...setsByRole].map(([r, cs]) => [sig(cs), r]))
  const existingIds = new Set((await SELECT.from('ads.BusinessRoles').columns('ID')).map(r => r.ID))

  const created = [], reused = []
  const profileRoles = []
  for (const [k, list] of groups) {
    const s = sig(list)
    let roleId = roleBySig.get(s)
    if (roleId) { reused.push(roleId) } else {
      roleId = `${prefixOf(template, list, readOnly)}_BR_${k}`
      for (let i = 2; existingIds.has(roleId); i++) roleId = `${roleId.replace(/_\d{2}$/, '')}_${String(i).padStart(2, '0')}`
      existingIds.add(roleId)
      await INSERT.into('ads.BusinessRoles').entries({
        ID: roleId, name: `${k.replace(/_(ADV|STD)$/, '').replace('_MISC', ' (divers)')} – ${k.endsWith('ADV') ? 'Advanced' : 'Standard'} (depuis ${template})`,
        roleType: 'STANDALONE', origin: 'TEMPLATE', sourceTemplate_ID: template
      })
      await INSERT.into('ads.RoleCatalogs').entries(list.map(c => ({ role_ID: roleId, catalog_ID: c })))
      roleBySig.set(s, roleId)
      created.push({ role: roleId, catalogs: list })
    }
    profileRoles.push({ role_ID: roleId })
  }
  const profileID = cds.utils.uuid()
  await INSERT.into('ads.BusinessProfiles').entries({
    ID: profileID, name: profileName || t.name, origin: 'TEMPLATE', sourceTemplate_ID: template,
    description: `Proposé depuis ${template} (${environment}) : ${p.kept.length} catalogues conservés, ${p.removed.length} retirés (scope items non utilisés).`
  })
  await INSERT.into('ads.ProfileRoles').entries([...new Set(profileRoles.map(r => r.role_ID))].map(role_ID => ({ profile_ID: profileID, role_ID })))
  return { profile: profileID, name: profileName || t.name, createdRoles: created, sharedRoles: reused, removedCatalogs: p.removed }
}

function round (x, n) { const f = 10 ** n; return Math.round(x * f) / f }

module.exports.internals = { graphData, applyProposal, prefixOf, areaOf, purge, search, userAnalysis, licenseSummary, catalogOptionsForApp, proposeProfiles }
