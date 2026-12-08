// Réimplémentation navigateur des fonctions de lecture de AnalysisService,
// sur un instantané data.json (version statique de démonstration).
(function () {
  let D
  const api = {}
  api.ready = fetch('data.json').then(r => r.json()).then(d => { D = d; index() })

  const idx = {}
  function group (pairs) { const m = new Map(); for (const [k, v] of pairs) { if (!m.has(k)) m.set(k, []); m.get(k).push(v) } return m }
  function index () {
    idx.cat = new Map(D.catalogs.map(c => [c[0], { ID: c[0], name: c[1], price: c[2], rtypes: c[3], tpls: c[4], ro: !!c[5], dep: !!c[6], comp: c[7], custom: !!c[8] }]))
    idx.app = new Map(D.apps.map(a => [a[0], { ID: a[0], name: a[1], appId: a[2] }]))
    idx.appsOfCat = group(D.catApps.map(([c, a]) => [D.catalogs[c][0], D.apps[a][0]]))
    idx.catsOfApp = group(D.catApps.map(([c, a]) => [D.apps[a][0], D.catalogs[c][0]]))
    idx.price = new Map(D.prices.map(p => [p.ID, p]))
    idx.role = new Map(D.roles.map(r => [r.ID, r]))
    idx.profile = new Map(D.profiles.map(p => [p.ID, p]))
    idx.user = new Map(D.users.map(u => [u.ID, u]))
    idx.ownCats = group(D.roleCatalogs)
    idx.rolesOfProfile = group(D.profileRoles)
    idx.profilesOfRole = group(D.profileRoles.map(([p, r]) => [r, p]))
    idx.profilesOfUser = group(D.userProfiles)
    idx.directRoles = group(D.userRoles)
    idx.rolesOfCat = new Map()
    for (const r of idx.role.keys()) for (const c of catsOfRole(r)) { if (!idx.rolesOfCat.has(c)) idx.rolesOfCat.set(c, []); idx.rolesOfCat.get(c).push(r) }
  }
  const catsOfRole = id => {
    const r = idx.role.get(id); if (!r) return []
    return r.roleType === 'DERIVED' && r.leadingRole_ID ? (idx.ownCats.get(r.leadingRole_ID) || []) : (idx.ownCats.get(id) || [])
  }
  const rolesOfUser = uid => {
    const out = new Map()
    for (const p of idx.profilesOfUser.get(uid) || []) for (const r of idx.rolesOfProfile.get(p) || []) if (!out.has(r)) out.set(r, { via: 'PROFILE', profile: p })
    for (const r of idx.directRoles.get(uid) || []) if (!out.has(r)) out.set(r, { via: 'DIRECT' })
    return out
  }

  api.dossier = () => [
    { value: [{ name: D.meta.dossier, licenseModel: D.meta.licenseModel }] },
    { value: D.envs }
  ]

  function search ({ q, types, top }) {
    q = (q || '').trim().toLowerCase(); if (q.length < 2) return []
    const n = top || 15, want = new Set((types || 'PROFILE,ROLE,CATALOG,APP,USER').split(','))
    const m = (...s) => s.some(x => String(x || '').toLowerCase().includes(q))
    const take = (type, it, f) => { const r = []; for (const x of it) { if (r.length >= n) break; const h = f(x); if (h) r.push(h) } return r.map(h => ({ type, ...h })) }
    const res = []
    if (want.has('PROFILE')) res.push(...take('PROFILE', idx.profile.values(), p => m(p.name) && { id: p.ID, label: p.name, info: p.origin }))
    if (want.has('ROLE')) res.push(...take('ROLE', idx.role.values(), r => m(r.ID, r.name) && { id: r.ID, label: r.name, info: r.roleType }))
    if (want.has('CATALOG')) res.push(...take('CATALOG', idx.cat.values(), c => m(c.ID, c.name) && { id: c.ID, label: c.name, info: [c.price, c.ro && 'lecture seule', c.dep && 'obsolète'].filter(Boolean).join(' · ') }))
    if (want.has('APP')) res.push(...take('APP', idx.app.values(), a => m(a.ID, a.name) && { id: a.ID, label: a.name, info: a.appId }))
    if (want.has('USER')) res.push(...take('USER', idx.user.values(), u => m(u.ID, u.name) && { id: u.ID, label: u.name }))
    return res
  }

  function graph ({ roots, environment }) {
    const env = environment && environment !== 'DESIGN' ? environment : null
    const deployed = env ? new Set(D.envRoles[env] || []) : null
    const P = new Set(), R = new Set(), C = new Set(), A = new Set(), links = new Set(), hl = new Set(), focusApps = new Map()
    const roleDown = r => { R.add(r); for (const c of catsOfRole(r)) { C.add(c); links.add(`R:${r}|C:${c}`) } }
    const roleUp = (r, only) => { R.add(r); for (const p of idx.profilesOfRole.get(r) || []) if (!only || only.has(p)) { P.add(p); links.add(`P:${p}|R:${r}`) } }
    const catUp = c => { C.add(c); for (const r of idx.rolesOfCat.get(c) || []) { links.add(`R:${r}|C:${c}`); roleUp(r) } }
    const list = (roots || '').split(',').filter(Boolean).map(s => { const i = s.indexOf(':'); return { type: s.slice(0, i), id: s.slice(i + 1) } })
    const full = !list.length
    if (full) { for (const p of idx.profile.keys()) P.add(p); for (const r of idx.role.keys()) { roleDown(r); roleUp(r) } }
    for (const { type, id } of list) {
      if (type === 'PROFILE') { P.add(id); hl.add(`P:${id}`); for (const r of idx.rolesOfProfile.get(id) || []) { links.add(`P:${id}|R:${r}`); roleDown(r) } }
      else if (type === 'ROLE') { hl.add(`R:${id}`); roleDown(id); roleUp(id) }
      else if (type === 'CATALOG') { hl.add(`C:${id}`); catUp(id); focusApps.set(id, null) }
      else if (type === 'APP') {
        const vs = [...idx.app.values()].filter(a => a.ID === id || a.appId === id).map(a => a.ID)
        for (const v of vs) { A.add(v); hl.add(`A:${v}`); for (const c of idx.catsOfApp.get(v) || []) { catUp(c); links.add(`C:${c}|A:${v}`); const s = focusApps.get(c) || new Set(); s.add(v); focusApps.set(c, s) } }
      } else if (type === 'USER') {
        const mine = new Set(idx.profilesOfUser.get(id) || [])
        for (const [r] of rolesOfUser(id)) { roleDown(r); roleUp(r, mine) }
        for (const p of mine) P.add(p)
      }
    }
    if (!full) for (const c of C) {
      if (focusApps.has(c) && focusApps.get(c) !== null) continue
      const apps = idx.appsOfCat.get(c) || []
      if (apps.length > 40 && !hl.has(`C:${c}`)) continue
      for (const a of apps.slice(0, hl.has(`C:${c}`) ? 500 : 40)) { A.add(a); links.add(`C:${c}|A:${a}`) }
    }
    const nodes = []
    for (const p of P) { const rs = idx.rolesOfProfile.get(p) || []; nodes.push({ id: `P:${p}`, layer: 0, type: 'PROFILE', key: p, label: idx.profile.get(p)?.name || p, notDeployed: deployed ? rs.length > 0 && rs.every(r => !deployed.has(r)) : false }) }
    for (const r of R) { const o = idx.role.get(r) || {}; nodes.push({ id: `R:${r}`, layer: 1, type: 'ROLE', key: r, label: r, name: o.name, roleType: o.roleType, leadingRole: o.leadingRole_ID || null, shared: (idx.profilesOfRole.get(r) || []).length > 1, notDeployed: deployed ? !deployed.has(r) : false }) }
    for (const c of C) { const o = idx.cat.get(c); if (o) nodes.push({ id: `C:${c}`, layer: 2, type: 'CATALOG', key: c, label: c, name: o.name, priceCategory: o.price, appCount: (idx.appsOfCat.get(c) || []).length, inDesign: idx.rolesOfCat.has(c), readOnly: o.ro, deprecated: o.dep, component: o.comp, isCustom: o.custom }) }
    for (const a of A) { const o = idx.app.get(a); if (o) nodes.push({ id: `A:${a}`, layer: 3, type: 'APP', key: a, label: o.appId || a, name: o.name }) }
    const ids = new Set(nodes.map(n => n.id))
    return { environment: env || 'DESIGN', nodes, highlighted: [...hl], links: [...links].map(l => l.split('|')).filter(([s, t]) => ids.has(s) && ids.has(t)).map(([source, target]) => ({ source, target })) }
  }

  function userAnalysis ({ user }) {
    const roles = rolesOfUser(user), paths = new Map()
    for (const [r, via] of roles) for (const c of catsOfRole(r)) { if (!paths.has(c)) paths.set(c, []); paths.get(c).push({ role: r, ...via }) }
    const cats = [...paths.keys()].map(c => idx.cat.get(c)).filter(Boolean)
    let top = null
    for (const c of cats) { const p = idx.price.get(c.price); if (p?.inFueTotal && (!top || p.rank > top.rank)) top = p }
    const triggers = top ? cats.filter(c => c.price === top.ID).map(c => ({ catalog: c.ID, name: c.name, paths: paths.get(c.ID) })) : []
    const set = new Set(paths.keys())
    return {
      user, name: idx.user.get(user)?.name, licenseModel: D.meta.licenseModel, category: top?.ID || null,
      fue: top ? Math.round(top.weight * 1e4) / 1e4 : 0, triggers, singleTrigger: triggers.length === 1,
      addOns: cats.filter(c => !idx.price.get(c.price)?.inFueTotal).map(c => ({ catalog: c.ID, priceCategory: c.price })),
      roles: [...roles].map(([r, v]) => ({ role: r, ...v })), catalogs: set.size,
      sod: D.sod.filter(r => set.has(r.a) && set.has(r.b)).map(r => ({ rule: r.ID, name: r.name, severity: r.severity, catalogA: r.a, catalogB: r.b }))
    }
  }

  function licenseSummary () {
    const us = [...idx.user.keys()].map(u => userAnalysis({ user: u }))
    const byCategory = {}, trig = new Map(); let total = 0
    for (const u of us) {
      const k = u.category || 'Aucune'; byCategory[k] = (byCategory[k] || 0) + 1; total += u.fue
      if (u.singleTrigger) trig.set(u.triggers[0].catalog, (trig.get(u.triggers[0].catalog) || 0) + 1)
    }
    return {
      licenseModel: D.meta.licenseModel, users: us.length, totalFue: Math.round(total * 100) / 100, byCategory,
      upgradeTriggers: [...trig].map(([catalog, users]) => ({ catalog, users })),
      sodConflicts: us.reduce((n, u) => n + u.sod.length, 0)
    }
  }

  function catalogOptionsForApp ({ app }) {
    const vs = [...idx.app.values()].filter(a => a.ID === app || a.appId === app)
    const rank = c => idx.price.get(c.price)?.rank ?? 99
    const catIds = [...new Set(vs.flatMap(v => idx.catsOfApp.get(v.ID) || []))]
    const options = catIds.map(id => idx.cat.get(id)).filter(Boolean).map(c => ({
      catalog: c.ID, name: c.name, priceCategory: c.price, readOnly: c.ro, deprecated: c.dep,
      variants: vs.filter(v => (idx.catsOfApp.get(v.ID) || []).includes(c.ID)).map(v => v.ID),
      otherApps: (idx.appsOfCat.get(c.ID) || []).length - 1, restrictionTypes: c.rtypes, templates: c.tpls,
      alreadyInRoles: idx.rolesOfCat.get(c.ID) || [], _r: rank(c)
    })).sort((a, b) => (a.deprecated - b.deprecated) || a._r - b._r || (b.readOnly - a.readOnly) || a.otherApps - b.otherApps)
    return {
      app, options,
      variants: vs.map(v => { const o = options.filter(x => x.variants.includes(v.ID)); return { id: v.ID, name: v.name, recommended: o[0]?.catalog || null, options: o.map(x => x.catalog) } })
    }
  }

  const F = { search, graph, userAnalysis, licenseSummary, catalogOptionsForApp }
  api.fn = async (name, params) => { await api.ready; if (!F[name]) throw new Error(`Fonction non disponible en version statique : ${name}`); return F[name](params) }
  window.LOCAL_API = api
})()
