// Service « personas » : import des personas et des règles SoD, rapprochement avec les templates SAP,
// proposition de rôles granulaires par persona, licence, catalogues déclencheurs et analyse SoD.
// La logique de calcul est dans srv/lib/persona-engine.js (fonctions pures testées).
const cds = require('@sap/cds')
const ExcelJS = require('exceljs')
const E = require('./lib/persona-engine')
const { loadDesign, loadPricing, groupBy } = require('./lib/context')

module.exports = class PersonaService extends cds.ApplicationService {
  init () {
    this.on('personas', async () => JSON.stringify(await listPersonas()))
    this.on('importPersonas', async req => JSON.stringify(await importPersonas(req.data, req)))
    this.on('importSodRules', async req => JSON.stringify(await importSodRules(req.data, req)))
    this.on('sodRules', async () => JSON.stringify(await SELECT.from('ads.lib.SodRules').orderBy('ID')))
    this.on('suggestTemplates', async req => JSON.stringify(await suggestTemplates(req.data.persona)))
    this.on('validateTemplates', async req => JSON.stringify(await validateTemplates(req.data, req)))
    this.on('generate', async req => JSON.stringify(await generate(req.data.environment || 'DEV', req)))
    this.on('report', async req => JSON.stringify(await report(req.data.environment || 'DEV')))
    return super.init()
  }
}

// ---------------------------------------------------------------- lecture d'un fichier déposé

async function readUpload (fileName, content) {
  if (!content) throw Object.assign(new Error('Fichier vide.'), { code: 400 })
  const buf = Buffer.from(content, 'base64')
  const ext = String(fileName || '').toLowerCase().split('.').pop()
  if (ext === 'xlsx' || ext === 'xlsm') {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf)
    const ws = wb.worksheets[0]
    if (!ws) throw Object.assign(new Error('Classeur sans feuille.'), { code: 400 })
    const table = []
    ws.eachRow({ includeEmpty: false }, row => { table.push((row.values || []).slice(1).map(E.cellText)) })
    return { kind: 'sheet', table, sheet: ws.name }
  }
  if (ext === 'txt' || ext === 'csv') return { kind: 'text', text: E.decodeText(buf) }
  throw Object.assign(new Error(`Format non pris en charge : .${ext} (attendu : .xlsx, .txt ou .csv)`), { code: 400 })
}

const fail = (req, e) => req.reject(e.code || 400, e.message)

// ---------------------------------------------------------------- personas

async function templatesOfLibrary () {
  return SELECT.from('ads.lib.RoleTemplates').columns('ID', 'name', 'country')
}

/** Supprime les personas importés et ce qui en découle (rapprochements, liens rôles, rôles proposés orphelins). */
async function clearPersonas () {
  const ids = (await SELECT.from('ads.BusinessProfiles').columns('ID').where({ isPersona: true })).map(p => p.ID)
  if (!ids.length) return 0
  await DELETE.from('ads.PersonaTemplates').where({ profile_ID: { in: ids } })
  await DELETE.from('ads.PersonaRemovedCatalogs').where({ profile_ID: { in: ids } })
  await DELETE.from('ads.UserProfiles').where({ profile_ID: { in: ids } })
  await DELETE.from('ads.ProfileRoles').where({ profile_ID: { in: ids } })
  await DELETE.from('ads.BusinessProfiles').where({ ID: { in: ids } })
  await dropOrphanProposedRoles()
  return ids.length
}

/** Supprime les rôles proposés par le moteur qui ne servent plus à aucun profil, utilisateur ou système. */
async function dropOrphanProposedRoles () {
  const proposed = (await SELECT.from('ads.BusinessRoles').columns('ID').where({ proposed: true })).map(r => r.ID)
  if (!proposed.length) return 0
  const used = new Set([
    ...(await SELECT.from('ads.ProfileRoles').columns('role_ID')).map(r => r.role_ID),
    ...(await SELECT.from('ads.UserRoles').columns('role_ID')).map(r => r.role_ID),
    ...(await SELECT.from('ads.EnvironmentRoles').columns('role_ID')).map(r => r.role_ID),
    ...(await SELECT.from('ads.BusinessRoles').columns('leadingRole_ID').where('leadingRole_ID is not null')).map(r => r.leadingRole_ID)
  ])
  const orphans = proposed.filter(r => !used.has(r))
  if (orphans.length) {
    await DELETE.from('ads.RoleCatalogs').where({ role_ID: { in: orphans } })
    await DELETE.from('ads.BusinessRoles').where({ ID: { in: orphans } })
  }
  return orphans.length
}

async function importPersonas ({ fileName, content, commit }, req) {
  let file
  try { file = await readUpload(fileName, content) } catch (e) { return fail(req, e) }
  const parsed = file.kind === 'sheet' ? E.parsePersonaSheet(file.table) : E.parsePersonasText(file.text)
  if (file.kind === 'sheet' && !parsed.recognized) return { fileName, recognized: false, rows: [], issues: parsed.issues }
  const templates = await templatesOfLibrary()
  const known = new Map(templates.map(t => [t.ID, t]))
  const issues = [...parsed.issues]
  const seen = new Set()
  const rows = []
  for (const r of parsed.rows) {
    const key = E.norm(r.name)
    if (seen.has(key)) { issues.push({ line: r.line, level: 'error', message: `Persona « ${r.name} » en double : ligne ignorée.` }); continue }
    seen.add(key)
    const valid = [], unknown = []
    for (const t of r.templates) (known.has(t) ? valid : unknown).push(t)
    for (const t of unknown) issues.push({ line: r.line, level: 'warning', message: `« ${r.name} » : template ${t} absent du référentiel importé, ignoré.` })
    for (const t of valid) {
      const c = known.get(t).country
      if (c && r.country && c !== r.country) issues.push({ line: r.line, level: 'warning', message: `« ${r.name} » : template ${t} propre au pays ${c}, persona ${r.country}.` })
    }
    const suggestions = valid.length ? [] : E.matchTemplates(r, templates)
    if (!valid.length && !suggestions.length) issues.push({ line: r.line, level: 'warning', message: `« ${r.name} » : aucun template rapproché. Choisissez-le manuellement.` })
    rows.push({ ...r, templates: valid, unknownTemplates: unknown, suggestions,
      status: valid.length ? 'TEMPLATE_PROVIDED' : suggestions.length ? 'TO_VALIDATE' : 'UNMATCHED' })
  }
  const existing = (await SELECT.one.from('ads.BusinessProfiles').columns('count(1) as n').where({ isPersona: true }))?.n || 0
  const result = { fileName, recognized: true, rows, issues, replaces: existing, committed: false }
  if (!commit) return result
  if (!rows.length) return req.reject(400, 'Aucun persona à importer.')

  await clearPersonas()
  for (const r of rows) {
    const ID = cds.utils.uuid()
    await INSERT.into('ads.BusinessProfiles').entries({
      ID, name: r.name, description: r.description || null, country: r.country || null,
      origin: 'TEMPLATE', isPersona: true, importSource: fileName, importLine: r.line,
      sourceTemplate_ID: r.templates[0] || null
    })
    const links = r.templates.map((t, i) => ({ profile_ID: ID, template_ID: t, origin: 'FILE', status: 'VALIDATED', rank: i + 1 }))
      .concat(r.suggestions.map((s, i) => ({ profile_ID: ID, template_ID: s.template, origin: 'SUGGESTED', status: 'PROPOSED', score: s.score, rank: i + 1, matched: s.matched.join(', ').slice(0, 500) })))
    if (links.length) await INSERT.into('ads.PersonaTemplates').entries(links)
    r.ID = ID
  }
  return { ...result, committed: true }
}

/** Recalcule les suggestions d'un persona (ou de tous ceux qui n'ont pas de template validé). */
async function suggestTemplates (persona) {
  const templates = await templatesOfLibrary()
  const where = persona ? { ID: persona, isPersona: true } : { isPersona: true }
  const personas = await SELECT.from('ads.BusinessProfiles').where(where)
  let n = 0
  for (const p of personas) {
    const links = await SELECT.from('ads.PersonaTemplates').where({ profile_ID: p.ID })
    if (!persona && links.some(l => l.status === 'VALIDATED')) continue
    await DELETE.from('ads.PersonaTemplates').where({ profile_ID: p.ID, status: 'PROPOSED' })
    const keep = new Set(links.filter(l => l.status !== 'PROPOSED').map(l => l.template_ID))
    const s = E.matchTemplates(p, templates, 3 + keep.size).filter(x => !keep.has(x.template)).slice(0, 3)
    if (s.length) await INSERT.into('ads.PersonaTemplates').entries(s.map((x, i) => ({ profile_ID: p.ID, template_ID: x.template, origin: 'SUGGESTED', status: 'PROPOSED', score: x.score, rank: i + 1, matched: x.matched.join(', ').slice(0, 500) })))
    n++
  }
  return { personas: n }
}

/**
 * Validation du consultant : les templates listés sont retenus, les autres propositions sont écartées.
 * templates vide = rejeter toutes les propositions (le persona reste visible, sans template).
 */
async function validateTemplates ({ persona, templates }, req) {
  const p = await SELECT.one.from('ads.BusinessProfiles').where({ ID: persona, isPersona: true })
  if (!p) return req.reject(404, 'Persona inconnu.')
  const wanted = [...new Set(String(templates || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean))]
  const known = new Set((await SELECT.from('ads.lib.RoleTemplates').columns('ID').where({ ID: { in: wanted.length ? wanted : ['-'] } })).map(t => t.ID))
  const unknown = wanted.filter(t => !known.has(t))
  if (unknown.length) return req.reject(400, `Template(s) inconnu(s) : ${unknown.join(', ')}`)
  const links = await SELECT.from('ads.PersonaTemplates').where({ profile_ID: persona })
  const have = new Set(links.map(l => l.template_ID))
  for (const l of links)
    await UPDATE('ads.PersonaTemplates').set({ status: wanted.includes(l.template_ID) ? 'VALIDATED' : 'REJECTED' }).where({ profile_ID: persona, template_ID: l.template_ID })
  const added = wanted.filter(t => !have.has(t))
  if (added.length) await INSERT.into('ads.PersonaTemplates').entries(added.map((t, i) => ({ profile_ID: persona, template_ID: t, origin: 'MANUAL', status: 'VALIDATED', rank: 100 + i })))
  await UPDATE('ads.BusinessProfiles').set({ sourceTemplate_ID: wanted[0] || null }).where({ ID: persona })
  return { persona, validated: wanted }
}

async function listPersonas () {
  const [personas, links, templates] = await Promise.all([
    SELECT.from('ads.BusinessProfiles').columns('ID', 'name', 'description', 'country', 'importSource', 'importLine').where({ isPersona: true }).orderBy('importLine', 'name'),
    SELECT.from('ads.PersonaTemplates').orderBy('rank'),
    SELECT.from('ads.lib.RoleTemplates').columns('ID', 'name', 'country')
  ])
  const tname = new Map(templates.map(t => [t.ID, t.name]))
  const byP = groupBy(links, 'profile_ID', 'template_ID')
  const linkOf = new Map(links.map(l => [`${l.profile_ID}|${l.template_ID}`, l]))
  return personas.map(p => {
    const ls = (byP.get(p.ID) || []).map(t => { const l = linkOf.get(`${p.ID}|${t}`); return { template: t, name: tname.get(t), origin: l.origin, status: l.status, rank: l.rank, score: l.score == null ? null : Number(l.score), matched: l.matched } })
    const validated = ls.filter(l => l.status === 'VALIDATED')
    return { ...p, templates: ls, status: validated.length ? 'VALIDATED' : ls.some(l => l.status === 'PROPOSED') ? 'TO_VALIDATE' : 'UNMATCHED' }
  })
}

// ---------------------------------------------------------------- règles SoD

async function importSodRules ({ fileName, content, commit }, req) {
  let file
  try { file = await readUpload(fileName, content) } catch (e) { return fail(req, e) }
  if (file.kind !== 'sheet') return req.reject(400, 'Les règles SoD s\'importent depuis un fichier Excel (.xlsx).')
  const parsed = E.parseSodSheet(file.table)
  if (!parsed.recognized) return { fileName, recognized: false, rows: [], issues: parsed.issues }
  const issues = [...parsed.issues]
  const cats = [...new Set(parsed.rows.flatMap(r => [r.catalogA, r.catalogB]).filter(Boolean))]
  const apps = [...new Set(parsed.rows.flatMap(r => [r.iamAppA, r.iamAppB]).filter(Boolean))]
  const knownCats = new Set(cats.length ? (await SELECT.from('ads.lib.BusinessCatalogs').columns('ID').where({ ID: { in: cats } })).map(c => c.ID) : [])
  const knownApps = new Set(apps.length ? (await SELECT.from('ads.lib.IamApps').columns('ID').where({ ID: { in: apps } })).map(c => c.ID) : [])
  for (const r of parsed.rows) {
    const missing = [r.catalogA, r.catalogB].filter(c => c && !knownCats.has(c)).concat([r.iamAppA, r.iamAppB].filter(a => a && !knownApps.has(a)))
    r.unknown = missing
    if (missing.length) issues.push({ line: r.line, level: 'warning', message: `Règle ${r.ID} : ${missing.join(', ')} absent(s) du référentiel, la règle ne pourra pas se déclencher.` })
  }
  const existing = (await SELECT.one.from('ads.lib.SodRules').columns('count(1) as n'))?.n || 0
  const result = { fileName, recognized: true, rows: parsed.rows, issues, replaces: existing, committed: false }
  if (!commit) return result
  if (!parsed.rows.length) return req.reject(400, 'Aucune règle à importer.')
  await DELETE.from('ads.lib.SodRules')
  const now = new Date().toISOString()
  await INSERT.into('ads.lib.SodRules').entries(parsed.rows.map(r => ({
    ID: r.ID, name: r.name, level: r.level, severity: r.severity,
    catalogA_ID: r.catalogA, catalogB_ID: r.catalogB, iamAppA: r.iamAppA, iamAppB: r.iamAppB,
    importedAt: now, source: fileName
  })))
  return { ...result, committed: true }
}

// ---------------------------------------------------------------- proposition de rôles

async function perimeter (environment) {
  const env = await SELECT.one.from('ads.Environments').where({ ID: environment })
  if (!env) throw Object.assign(new Error(`Environnement inconnu : ${environment}`), { code: 404 })
  const dsi = await SELECT.from('ads.DossierScopeItems').columns('scopeItem_ID', 'usageStatus').where({ environment_ID: environment })
  const used = new Set(dsi.filter(s => s.usageStatus === 'USED').map(s => s.scopeItem_ID))
  const sic = await SELECT.from('ads.lib.ScopeItemCatalogs')
  const scopeOfCatalog = groupBy(sic, 'catalog_ID', 'scopeItem_ID')
  const usedCats = new Set(sic.filter(x => used.has(x.scopeItem_ID)).map(x => x.catalog_ID))
  const dep = await SELECT.from('ads.lib.BusinessCatalogs').columns('ID', 'deprecationRelease').where({ status: 'Deprecated' })
  return {
    env, used, scopeOfCatalog, usedCats,
    deprecated: new Map(dep.map(d => [d.ID, d.deprecationRelease])),
    scopeFilter: used.size > 0,
    scopeItems: dsi.length
  }
}

async function generate (environment, req) {
  let per
  try { per = await perimeter(environment) } catch (e) { return fail(req, e) }
  const personas = await listPersonas()
  const ready = personas.filter(p => p.status === 'VALIDATED')

  // Régénération : les liens persona → rôle et les rôles proposés orphelins sont recalculés.
  const ids = personas.map(p => p.ID)
  if (ids.length) {
    await DELETE.from('ads.ProfileRoles').where({ profile_ID: { in: ids } })
    await DELETE.from('ads.PersonaRemovedCatalogs').where({ profile_ID: { in: ids } })
  }
  await dropOrphanProposedRoles()

  const [tcs, catRows, prices] = await Promise.all([
    SELECT.from('ads.lib.TemplateCatalogs'),
    SELECT.from('ads.lib.BusinessCatalogs').columns('ID', 'priceCategory_ID', 'component', 'readOnly'),
    SELECT.from('ads.lib.PriceCategories')
  ])
  const catsOfTemplate = groupBy(tcs, 'template_ID', 'catalog_ID')
  const catInfo = new Map(catRows.map(c => [c.ID, c]))
  const rank = new Map(prices.map(p => [p.ID, p.rank]))
  const readOnly = new Set(catRows.filter(c => c.readOnly).map(c => c.ID))

  // Rôles existants (y compris ceux d'autres personas) : un contenu identique est partagé, jamais fusionné.
  const design = await loadDesign()
  const roleBySig = new Map()
  for (const r of design.roles.values()) {
    if (r.roleType === 'DERIVED') continue
    const cs = design.catalogsOfRole(r.ID)
    if (cs.length && !roleBySig.has(E.signature(cs))) roleBySig.set(E.signature(cs), r.ID)
  }
  const existingIds = new Set(design.roles.keys())

  const out = []
  for (const p of ready) {
    const tpl = p.templates.filter(t => t.status === 'VALIDATED').map(t => t.template)
    const sources = new Map() // catalogue -> templates qui l'apportent
    for (const t of tpl) for (const c of catsOfTemplate.get(t) || []) {
      if (!sources.has(c)) sources.set(c, [])
      sources.get(c).push(t)
    }
    const { kept, removed } = E.purgeCatalogs([...sources.keys()], per)
    if (removed.length) await INSERT.into('ads.PersonaRemovedCatalogs').entries(removed.map(r => ({
      profile_ID: p.ID, catalog_ID: r.catalog, reason: r.reason,
      detail: r.reason === 'DEPRECATED' ? `Obsolète depuis ${r.release || '?'}` : `Scope items non utilisés : ${(r.scopeItems || []).join(', ')}`.slice(0, 500),
      templates: sources.get(r.catalog).join(', ')
    })))
    const groups = E.splitCatalogs(kept.map(c => catInfo.get(c) || { ID: c }), id => rank.get(id))
    const created = [], shared = []
    for (const [k, list] of groups) {
      const sig = E.signature(list)
      let roleId = roleBySig.get(sig)
      if (roleId) shared.push(roleId)
      else {
        const srcT = [...new Set(list.flatMap(c => sources.get(c)))]
        roleId = E.roleIdOf(E.prefixOf(srcT, list, readOnly), k, existingIds)
        await INSERT.into('ads.BusinessRoles').entries({
          ID: roleId, name: `${E.groupLabel(k)} (depuis ${srcT.join(', ')})`.slice(0, 255), roleType: 'STANDALONE', origin: 'TEMPLATE',
          sourceTemplate_ID: srcT[0], sourceTemplates: srcT.join(', ').slice(0, 500), proposed: true
        })
        await INSERT.into('ads.RoleCatalogs').entries(list.map(c => ({ role_ID: roleId, catalog_ID: c, sourceTemplates: sources.get(c).join(', ') })))
        roleBySig.set(sig, roleId)
        created.push(roleId)
      }
      await INSERT.into('ads.ProfileRoles').entries({ profile_ID: p.ID, role_ID: roleId })
    }
    out.push({ persona: p.ID, name: p.name, templates: tpl, catalogs: kept.length, removed: removed.length, createdRoles: created, sharedRoles: shared })
  }
  return {
    environment, scopeFilter: per.scopeFilter, usedScopeItems: per.used.size,
    generated: out, waiting: personas.filter(p => p.status !== 'VALIDATED').map(p => ({ persona: p.ID, name: p.name, status: p.status }))
  }
}

// ---------------------------------------------------------------- rapport par persona

async function report (environment) {
  const per = await perimeter(environment).catch(() => null)
  const [personas, design, pricing, catRows, cas, rules, removedRows, roleCatRows] = await Promise.all([
    listPersonas(), loadDesign(), loadPricing(),
    SELECT.from('ads.lib.BusinessCatalogs').columns('ID', 'name', 'priceCategory_ID', 'status', 'readOnly'),
    SELECT.from('ads.lib.CatalogApps').columns('catalog_ID', 'iamApp_ID'),
    SELECT.from('ads.lib.SodRules'),
    SELECT.from('ads.PersonaRemovedCatalogs'),
    SELECT.from('ads.RoleCatalogs').columns('role_ID', 'catalog_ID', 'sourceTemplates')
  ])
  const cat = new Map(catRows.map(c => [c.ID, c]))
  const priceOf = c => pricing.category.get(cat.get(c)?.priceCategory_ID)
  const appsOfCat = groupBy(cas, 'catalog_ID', 'iamApp_ID')
  const appSet = new Map([...appsOfCat].map(([c, l]) => [c, new Set(l)]))
  const catsOfApp = groupBy(cas, 'iamApp_ID', 'catalog_ID')
  // Catalogues hors total FUE (add-on, test…) : facturés à part, jamais proposés comme alternative moins chère.
  const info = c => { const x = cat.get(c); if (!x) return null; const pc = pricing.category.get(x.priceCategory_ID); return { name: x.name, priceCategory: x.priceCategory_ID, rank: pc?.inFueTotal ? pc.rank : null, deprecated: x.status === 'Deprecated' } }
  const minFueRank = Math.min(...[...pricing.category.values()].filter(c => c.inFueTotal).map(c => c.rank))
  const srcOf = new Map(roleCatRows.map(r => [`${r.role_ID}|${r.catalog_ID}`, r.sourceTemplates]))
  const removedOf = new Map()
  for (const r of removedRows) { if (!removedOf.has(r.profile_ID)) removedOf.set(r.profile_ID, []); removedOf.get(r.profile_ID).push(r) }
  const personaName = new Map(personas.map(p => [p.ID, p.name]))
  const sodRules = rules.map(r => ({ ...r, catalogA: r.catalogA_ID, catalogB: r.catalogB_ID, level: r.level || (r.catalogA_ID ? 'CATALOG' : 'APP') }))

  const result = personas.map(p => {
    const roleIds = design.rolesOfProfile.get(p.ID) || []
    const roles = roleIds.map(rid => {
      const r = design.roles.get(rid)
      const catalogs = design.catalogsOfRole(rid)
      const lic = E.licenseOf(catalogs, priceOf)
      return {
        role: rid, name: r?.name, proposed: !!r?.proposed, roleType: r?.roleType,
        license: lic.category, fue: lic.fue,
        // Noms dédupliqués ; un profil non persona (démo, scoping) homonyme est marqué pour ne pas se confondre avec ce persona.
        sharedWith: [...new Set((design.profilesOfRole.get(rid) || []).filter(x => x !== p.ID).map(x => personaName.get(x) || `${design.profiles.get(x)?.name || x} (profil hors import)`))],
        catalogs: catalogs.map(c => ({ catalog: c, name: cat.get(c)?.name, priceCategory: cat.get(c)?.priceCategory_ID, readOnly: !!cat.get(c)?.readOnly, sourceTemplates: srcOf.get(`${rid}|${c}`) || null }))
          .sort((a, b) => (priceOf(b.catalog)?.rank ?? 0) - (priceOf(a.catalog)?.rank ?? 0) || a.catalog.localeCompare(b.catalog))
      }
    }).sort((a, b) => a.role.localeCompare(b.role))

    const allCats = [...new Set(roles.flatMap(r => r.catalogs.map(c => c.catalog)))]
    const lic = E.licenseOf(allCats, priceOf)
    // Catalogues déclencheurs : ceux de la catégorie la plus haute du persona
    // (aucun quand le persona est déjà au palier le plus bas).
    const triggerIds = lic.category && lic.rank > minFueRank ? allCats.filter(c => cat.get(c)?.priceCategory_ID === lic.category) : []
    const withoutTriggers = E.licenseOf(allCats.filter(c => !triggerIds.includes(c)), priceOf)
    const triggers = triggerIds.map(c => ({
      catalog: c, name: cat.get(c)?.name, priceCategory: lic.category,
      roles: roles.filter(r => r.catalogs.some(x => x.catalog === c)).map(r => r.role),
      ...E.cheaperAlternatives(c, x => appsOfCat.get(x), a => catsOfApp.get(a), info)
    })).sort((a, b) => (b.downgradable - a.downgradable) || a.catalog.localeCompare(b.catalog))
    const addOns = allCats.filter(c => priceOf(c) && !priceOf(c).inFueTotal).map(c => ({ catalog: c, priceCategory: cat.get(c)?.priceCategory_ID }))

    const sod = sodRules.length
      ? { rulesLoaded: true, rules: sodRules.length, conflicts: E.sodConflicts(roles.map(r => ({ role: r.role, catalogs: r.catalogs.map(c => c.catalog) })), sodRules, c => appSet.get(c)) }
      : { rulesLoaded: false, rules: 0, conflicts: [] }

    return {
      persona: p.ID, name: p.name, description: p.description, country: p.country,
      status: p.status, templates: p.templates,
      generated: roles.length > 0,
      roles,
      license: { category: lic.category, fue: lic.fue, model: pricing.model, lowestLevel: !!lic.category && lic.rank <= minFueRank, withoutTriggers: triggerIds.length ? withoutTriggers.category : null, triggers, addOns },
      removedCatalogs: (removedOf.get(p.ID) || []).map(r => ({ catalog: r.catalog_ID, name: cat.get(r.catalog_ID)?.name, reason: r.reason, detail: r.detail, templates: r.templates })),
      sod
    }
  })
  return {
    environment,
    scope: per ? { filter: per.scopeFilter, usedScopeItems: per.used.size, scopeItems: per.scopeItems, countries: per.env.countries } : null,
    licenseModel: pricing.model,
    sodRules: sodRules.length,
    sharedRoles: [...new Set(result.flatMap(p => p.roles.filter(r => r.sharedWith.length).map(r => r.role)))].length,
    personas: result
  }
}

module.exports.internals = { importPersonas, importSodRules, suggestTemplates, validateTemplates, listPersonas, generate, report, readUpload }
