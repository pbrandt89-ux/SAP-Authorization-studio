// Moteur de proposition par persona : fonctions pures, sans accès à la base.
// Utilisé par srv/persona-service.js et testé dans test/personas.test.js.
//
// Principes (CLAUDE.md) : moindre privilège, rôles granulaires, jamais de fusion de rôles,
// un rôle au contenu identique est partagé entre personas, chaque retrait garde son motif.

const MIN_GROUP = 2                                    // taille minimale d'une zone avant regroupement
const TRANSVERSE = new Set(['CA', 'CMD', 'CORE', 'A4C', 'BC']) // modules transverses regroupés par module
const ADVANCED_RANK = 30

// ---------------------------------------------------------------- lecture des fichiers

/** Normalise un en-tête ou un mot : minuscules, sans accents, espaces simples. */
function norm (s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Valeur de cellule exceljs → texte. */
function cellText (v) {
  if (v == null) return ''
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map(t => t.text).join('')
    if (v.text != null) return String(v.text)
    if (v.result != null) return String(v.result)
  }
  return String(v).trim()
}

/** Décode un fichier texte : UTF-8, avec repli Windows-1252 / Latin-1 (fichiers du Bloc-notes). */
function decodeText (buf) {
  let s = buf.toString('utf8')
  if (s.includes('�')) s = buf.toString('latin1')
  return s.replace(/^﻿/, '')
}

const splitList = s => String(s ?? '').split(/[,\s]+/).map(x => x.trim()).filter(Boolean)

/**
 * Personas depuis un fichier texte : une ligne par persona, « Persona » ou « Persona;Template[,Template] ».
 * Lignes vides et commentaires (#) ignorés ; un en-tête « Persona;… » est toléré.
 */
function parsePersonasText (text) {
  const rows = [], issues = []
  text.split(/\r?\n/).forEach((line, i) => {
    const l = line.trim()
    if (!l || l.startsWith('#')) return
    const [name, templates, description, country] = l.split(';').map(x => (x ?? '').trim())
    if (i === 0 && norm(name) === 'persona') return
    if (!name) { issues.push({ line: i + 1, level: 'error', message: 'Ligne sans nom de persona : ignorée.' }); return }
    rows.push({ line: i + 1, name, description: description || '', templates: splitList(templates).map(t => t.toUpperCase()), country: (country || '').toUpperCase() })
  })
  return { rows, issues }
}

/**
 * Personas depuis une feuille Excel (tableau de lignes, la première étant l'en-tête).
 * Colonnes : Persona (obligatoire), Description, Template (un ou plusieurs ID séparés par « , »), Country.
 */
function parsePersonaSheet (table) {
  const issues = []
  const head = (table[0] || []).map(norm)
  const col = (...names) => head.findIndex(h => names.includes(h))
  const iName = col('persona', 'personas', 'profil', 'profile')
  if (iName < 0) return { rows: [], issues: [{ level: 'error', message: 'En-tête « Persona » introuvable sur la première ligne.' }], recognized: false }
  const iDesc = col('description'), iTpl = col('template', 'templates', 'business role template'), iCty = col('country', 'pays')
  const rows = []
  table.slice(1).forEach((r, k) => {
    const name = cellText(r[iName])
    if (!name) { if (r.some(v => cellText(v))) issues.push({ line: k + 2, level: 'error', message: 'Ligne sans nom de persona : ignorée.' }); return }
    rows.push({
      line: k + 2,
      name,
      description: iDesc >= 0 ? cellText(r[iDesc]) : '',
      templates: iTpl >= 0 ? splitList(cellText(r[iTpl])).map(t => t.toUpperCase()) : [],
      country: iCty >= 0 ? cellText(r[iCty]).toUpperCase().slice(0, 2) : ''
    })
  })
  return { rows, issues, recognized: true }
}

const RISK = { low: 'LOW', faible: 'LOW', medium: 'MEDIUM', moyen: 'MEDIUM', moyenne: 'MEDIUM', high: 'HIGH', eleve: 'HIGH', elevee: 'HIGH', haut: 'HIGH', critical: 'CRITICAL', critique: 'CRITICAL' }

/**
 * Règles SoD depuis une feuille Excel. Colonnes : Rule ID, Description, Risk Level,
 * puis Business Catalog A / B (niveau catalogue) ou IAM App A / B (niveau app).
 */
function parseSodSheet (table) {
  const issues = []
  const head = (table[0] || []).map(norm)
  const col = (...names) => head.findIndex(h => names.includes(h))
  const iId = col('rule id', 'rule', 'id')
  const iCa = col('business catalog a', 'catalog a'), iCb = col('business catalog b', 'catalog b')
  const iAa = col('iam app a', 'app a'), iAb = col('iam app b', 'app b')
  if (iId < 0 || ((iCa < 0 || iCb < 0) && (iAa < 0 || iAb < 0)))
    return { rows: [], issues: [{ level: 'error', message: 'En-têtes attendus : « Rule ID », « Risk Level », puis « Business Catalog A / B » ou « IAM App A / B ».' }], recognized: false }
  const iDesc = col('description', 'name'), iRisk = col('risk level', 'risk', 'severity', 'criticite')
  const rows = [], seen = new Set()
  table.slice(1).forEach((r, k) => {
    const line = k + 2
    const get = i => i >= 0 ? cellText(r[i]) : ''
    const id = get(iId)
    if (!id) { if (r.some(v => cellText(v))) issues.push({ line, level: 'error', message: 'Règle sans « Rule ID » : ignorée.' }); return }
    if (seen.has(id)) { issues.push({ line, level: 'error', message: `Règle ${id} en double : seule la première est gardée.` }); return }
    const catalogA = get(iCa).toUpperCase(), catalogB = get(iCb).toUpperCase()
    const iamAppA = get(iAa).toUpperCase(), iamAppB = get(iAb).toUpperCase()
    const byCatalog = catalogA && catalogB, byApp = iamAppA && iamAppB
    if (!byCatalog && !byApp) { issues.push({ line, level: 'error', message: `Règle ${id} : il faut deux catalogues ou deux IAM apps. Ignorée.` }); return }
    if (byCatalog && byApp) issues.push({ line, level: 'warning', message: `Règle ${id} : catalogues et apps renseignés, seuls les catalogues sont utilisés.` })
    const rawRisk = get(iRisk)
    const severity = RISK[norm(rawRisk)] || null
    if (!severity) issues.push({ line, level: 'warning', message: `Règle ${id} : niveau de risque « ${rawRisk} » non reconnu (Low / Medium / High / Critical), « MEDIUM » appliqué.` })
    seen.add(id)
    rows.push({
      line, ID: id, name: get(iDesc), severity: severity || 'MEDIUM',
      level: byCatalog ? 'CATALOG' : 'APP',
      catalogA: byCatalog ? catalogA : null, catalogB: byCatalog ? catalogB : null,
      iamAppA: byCatalog ? null : iamAppA, iamAppB: byCatalog ? null : iamAppB
    })
  })
  return { rows, issues, recognized: true }
}

// ---------------------------------------------------------------- rapprochement persona → template

// Lexique français → anglais (vocabulaire des Business Role Templates SAP).
// Volontairement explicite et modifiable : chaque correspondance trouvée est affichée au consultant.
const LEXICON = {
  comptable: ['accountant', 'accounting', 'accounts'], comptabilite: ['accountant', 'accounting', 'ledger'],
  fournisseur: ['payable', 'supplier', 'ap'], fournisseurs: ['payable', 'supplier', 'ap'], factures: ['invoice', 'billing'], facture: ['invoice', 'billing'],
  client: ['receivable', 'customer', 'ar'], clients: ['receivable', 'customer', 'ar'],
  general: ['general', 'ledger', 'gl'], generale: ['general', 'ledger', 'gl'],
  immobilisation: ['asset', 'aa'], immobilisations: ['asset', 'aa'],
  acheteur: ['purchaser', 'procurement', 'purchasing'], achat: ['purchaser', 'procurement', 'purchasing'], achats: ['purchaser', 'procurement', 'purchasing'],
  approvisionneur: ['purchaser', 'procurement', 'planner'],
  tresorier: ['cash', 'treasury'], tresorerie: ['cash', 'treasury'], paiement: ['payment'], paiements: ['payment'], banque: ['bank'], bancaire: ['bank'],
  magasinier: ['warehouse', 'clerk', 'inventory'], magasin: ['warehouse', 'inventory'], entrepot: ['warehouse'], stock: ['inventory', 'warehouse'], stocks: ['inventory', 'warehouse'],
  reception: ['receiving'], receptions: ['receiving'], inventaire: ['inventory'],
  expedition: ['shipping'], expeditions: ['shipping'], livraison: ['shipping', 'delivery'],
  vente: ['sales'], ventes: ['sales'], commercial: ['sales'], commerciale: ['sales'], adv: ['sales', 'internal'], facturation: ['billing'],
  credit: ['credit'], recouvrement: ['credit', 'receivable'],
  controleur: ['controller'], controle: ['controller'], gestion: ['controller', 'management'],
  analytique: ['cost', 'overhead'], couts: ['cost'], cout: ['cost'],
  fiscal: ['tax'], fiscaliste: ['tax'], fiscalite: ['tax'], impots: ['tax'], tva: ['tax'],
  production: ['production'], planificateur: ['planner'], planification: ['planner', 'planning'],
  maintenance: ['maintenance'], technicien: ['technician'], qualite: ['quality'],
  projet: ['project'], projets: ['project'], chef: ['manager'], responsable: ['manager'], directeur: ['manager'], manager: ['manager'],
  administrateur: ['administrator'], auditeur: ['auditor'], audit: ['auditor'],
  employe: ['employee'], salarie: ['employee'], collaborateur: ['employee'],
  donnees: ['data', 'master'], referentiel: ['master', 'data'], article: ['product'], articles: ['product'], partenaire: ['partner'], partenaires: ['partner'],
  groupe: ['group'], consolidation: ['group'], intercompagnie: ['intercompany'], prix: ['pricing'], tarif: ['pricing'], tarifs: ['pricing'],
  service: ['service'], specialiste: ['specialist'], gestionnaire: ['manager', 'specialist'], analyste: ['analyst']
}

const STOP = new Set(['de', 'des', 'du', 'la', 'le', 'les', 'et', 'en', 'a', 'au', 'aux', 'd', 'l', 'un', 'une', 'pour', 'par', 'sur', 'the', 'and', 'of', 'for', '-', 'suivi', 'saisie'])
const WEAK = new Set(['specialist', 'manager', 'clerk', 'accountant', 'accounting', 'management', 'service', 'data', 'master'])
const tokens = s => norm(s).split(/[^a-z0-9]+/).filter(t => t && !STOP.has(t))

/** Termes anglais d'un texte français (via le lexique), avec le mot source. */
function englishTerms (text) {
  const out = new Map()
  for (const t of tokens(text)) for (const e of [t, ...(LEXICON[t] || [])]) if (!out.has(e)) out.set(e, t)
  return out
}

/**
 * Propose les templates les plus proches d'un persona.
 * précision = part (pondérée) des mots du nom du template retrouvés dans le persona
 *             (libellé du persona : poids plein, description : demi-poids) ;
 * rappel    = part des mots du libellé du persona qui trouvent une correspondance.
 * Score = 0,7 × précision + 0,3 × rappel, + 0,05 par mot de l'ID seul (AP, GL…),
 * + 0,15 si le template est celui du pays du persona ; un template d'un autre pays est exclu,
 * un template de pays est pénalisé (−0,3) quand le persona n'a pas de pays.
 * @returns [{ template, name, score, matched: ['comptable→accountant', …] }]
 */
function matchTemplates (persona, templates, top = 3) {
  const fromName = englishTerms(persona.name), fromDesc = englishTerms(persona.description || '')
  const personaWords = tokens(persona.name)
  const out = []
  for (const t of templates) {
    if (t.country && persona.country && t.country !== persona.country) continue
    const nameWords = [...new Set(tokens(String(t.name).replace(/\s+for\s+[^-]+$/i, '')))]
    const idWords = tokens(String(t.ID).replace(/^SAP_BR_/, '').replace(/_/g, ' ')).filter(w => !nameWords.includes(w))
    const weight = w => WEAK.has(w) ? 0.5 : 1
    let got = 0, total = 0, idBonus = 0
    const matched = [], hitSources = new Set()
    for (const w of nameWords) {
      total += weight(w)
      if (fromName.has(w)) { got += weight(w); matched.push(`${fromName.get(w)}→${w}`); hitSources.add(fromName.get(w)) } else if (fromDesc.has(w)) { got += weight(w) / 2; matched.push(`${fromDesc.get(w)}→${w} (description)`) }
    }
    for (const w of idWords) if (fromName.has(w)) { idBonus += 0.05; matched.push(`${fromName.get(w)}→${w} (ID)`); hitSources.add(fromName.get(w)) }
    if (!matched.length) continue
    const precision = total ? got / total : 0
    const recall = personaWords.length ? personaWords.filter(w => hitSources.has(w)).length / personaWords.length : 0
    let score = 0.7 * precision + 0.3 * recall + idBonus
    if (t.country && persona.country === t.country) score += 0.15
    else if (t.country) score -= 0.3
    if (score <= 0.1) continue
    out.push({ template: t.ID, name: t.name, raw: score, score: Math.round(Math.min(score, 1) * 100) / 100, matched })
  }
  return out.sort((a, b) => b.raw - a.raw || a.template.localeCompare(b.template)).slice(0, top).map(({ raw, ...m }) => m)
}

// ---------------------------------------------------------------- épuration et découpage

/**
 * Épure les catalogues d'un ou plusieurs templates.
 * scopeFilter = false : le scoping n'est pas qualifié (aucun scope item « USED »), seuls les obsolètes sont retirés.
 */
function purgeCatalogs (catalogs, per) {
  const kept = [], removed = []
  for (const c of catalogs) {
    const sis = per.scopeOfCatalog?.get(c)
    if (per.deprecated?.has(c)) removed.push({ catalog: c, reason: 'DEPRECATED', release: per.deprecated.get(c) })
    else if (!per.scopeFilter || !sis || per.usedCats.has(c)) kept.push(c)
    else removed.push({ catalog: c, reason: 'SCOPE_NOT_USED', scopeItems: sis })
  }
  return { kept, removed }
}

/** Zone fonctionnelle d'un catalogue d'après son ID, ex. SAP_FIN_BC_AP_INV_PROC_PC -> FIN_AP. */
function areaOf (catalogId) {
  const parts = catalogId.split('_')
  const i = parts.indexOf('BC')
  return i > 0 ? `${parts[1]}_${parts[i + 1] || 'GEN'}` : (parts[1] || 'GEN')
}

/**
 * Découpe une liste de catalogues en groupes granulaires : zone fonctionnelle (composant SAP
 * sur 2 niveaux) × palier de prix (Advanced isolé). Modules transverses regroupés par module ;
 * une zone d'un seul catalogue rejoint le groupe « divers » de son module.
 * @param cats [{ ID, priceCategory_ID, component }]
 * @param rankOf catégorie de prix -> rang
 * @returns Map clé -> [ID catalogue] (clé du type FI_AP_ADV, CA_STD, MM_MISC_STD)
 */
function splitCatalogs (cats, rankOf) {
  const tierOf = c => (rankOf(c.priceCategory_ID) ?? 0) >= ADVANCED_RANK ? 'ADV' : 'STD'
  const zoneOf = c => c.component ? c.component.split('-').slice(0, 2).join('_') : areaOf(c.ID)
  const moduleOf = c => c.component ? c.component.split('-')[0] : (c.ID.split('_')[1] || 'GEN')
  const areaCount = new Map()
  for (const c of cats) { const k = `${zoneOf(c)}_${tierOf(c)}`; areaCount.set(k, (areaCount.get(k) || 0) + 1) }
  const groups = new Map()
  for (const c of [...cats].sort((a, b) => a.ID.localeCompare(b.ID))) {
    const tier = tierOf(c), mod = moduleOf(c)
    let k = `${zoneOf(c)}_${tier}`
    if (TRANSVERSE.has(mod)) k = `${mod}_${tier}`
    else if (areaCount.get(k) < MIN_GROUP) k = `${mod}_MISC_${tier}`
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(c.ID)
  }
  return groups
}

// ---------------------------------------------------------------- nommage des rôles

/**
 * Préfixe de la convention de nommage (présentation « Gouvernance et concept des autorisations ») :
 * ZU_ sans restriction (starter), ZM_ maître, ZD_ dérivé, ZS_ système / config / admin, ZR_ lecture seule.
 * Un rôle proposé depuis un template naît « sans restriction » ; il devient maître (ZM_) quand on le décline en dérivés.
 * @param templates ID du template, ou liste des templates qui apportent les catalogues du rôle
 *                  (ZS_ seulement si tous sont des templates d'administration)
 */
const SYSTEM_TEMPLATES = /^SAP_BR_(ADMIN|CONF|CONFIG|BPC_EXPERT|EXTENSIBILITY|SYSTEM|ANALYTICS_SPECIALIST|APPL_SUP|BANK_INT|BUSINESS_PROCESS_SPEC)/
function prefixOf (templates, catalogs, readOnly) {
  const list = [].concat(templates || []).filter(Boolean)
  if (list.length && list.every(t => SYSTEM_TEMPLATES.test(t))) return 'ZS'
  if (catalogs.length && catalogs.every(c => readOnly.has(c))) return 'ZR'
  return 'ZU'
}

/**
 * ID d'un nouveau rôle : <préfixe>_BR_<clé de groupe>, suffixé _02, _03… si l'ID est déjà pris.
 * L'ID retenu est ajouté à existingIds. La partie après le préfixe reste à valider (CLAUDE.md).
 */
function roleIdOf (prefix, key, existingIds) {
  const base = `${prefix}_BR_${key}`
  let id = base
  for (let i = 2; existingIds.has(id); i++) id = `${base}_${String(i).padStart(2, '0')}`
  existingIds.add(id)
  return id
}

/** Signature d'un rôle : ses catalogues triés. Deux rôles de même signature sont le même rôle (partage). */
const signature = list => [...list].sort().join('|')

/** Libellé lisible d'une clé de groupe. */
function groupLabel (k) {
  return `${k.replace(/_(ADV|STD)$/, '').replace('_MISC', ' (divers)').replace(/_/g, '-')} – ${k.endsWith('ADV') ? 'Advanced' : 'Standard'}`
}

// ---------------------------------------------------------------- licences

/**
 * Niveau de licence FUE d'un ensemble de catalogues : la catégorie la plus haute comptée dans le total.
 * @param priceOf ID catalogue -> catégorie { ID, rank, inFueTotal, weight }
 */
function licenseOf (catalogIds, priceOf) {
  let top = null
  for (const c of catalogIds) {
    const pc = priceOf(c)
    if (pc?.inFueTotal && (!top || pc.rank > top.rank)) top = pc
  }
  return top ? { category: top.ID, rank: top.rank, fue: Math.round(Number(top.weight) * 10000) / 10000 } : { category: null, rank: 0, fue: 0 }
}

/**
 * Alternatives moins chères à un catalogue déclencheur : catalogues d'un palier inférieur, non obsolètes,
 * qui portent les mêmes IAM apps. Indique aussi les apps qui n'existent dans aucun catalogue moins cher.
 * @param appsOf catalogue -> [IAM app] ; catalogsOfApp IAM app -> [catalogue] ; info catalogue -> { rank, priceCategory, deprecated, name }
 */
function cheaperAlternatives (catalog, appsOf, catalogsOfApp, info, max = 3) {
  const apps = appsOf(catalog) || []
  const rank = info(catalog)?.rank ?? 0
  const cover = new Map() // catalogue moins cher -> apps couvertes
  const onlyHere = []
  for (const a of apps) {
    let cheaper = false
    for (const c of catalogsOfApp(a) || []) {
      const i = info(c)
      if (c === catalog || !i || i.deprecated || i.rank == null || i.rank >= rank) continue
      cheaper = true
      if (!cover.has(c)) cover.set(c, [])
      cover.get(c).push(a)
    }
    if (!cheaper) onlyHere.push(a)
  }
  const alternatives = [...cover].map(([c, list]) => ({
    catalog: c, name: info(c).name, priceCategory: info(c).priceCategory,
    covers: list.length, of: apps.length, apps: list.slice(0, 20)
  })).sort((a, b) => b.covers - a.covers || a.catalog.localeCompare(b.catalog)).slice(0, max)
  return {
    apps: apps.length,
    // toutes les apps existent dans un catalogue moins cher : la licence peut baisser en recomposant le rôle
    downgradable: apps.length > 0 && onlyHere.length === 0,
    fullAlternative: alternatives.find(a => a.covers === apps.length)?.catalog || null,
    appsOnlyAtThisLevel: onlyHere.slice(0, 20),
    appsOnlyAtThisLevelCount: onlyHere.length,
    alternatives
  }
}

// ---------------------------------------------------------------- SoD

/**
 * Conflits SoD d'un persona.
 * @param roles [{ role, catalogs: [ID] }] rôles proposés au persona
 * @param rules règles { ID, name, severity, level, catalogA, catalogB, iamAppA, iamAppB }
 * @param appsOf catalogue -> Set/array d'IAM apps (pour les règles au niveau app)
 * @returns [{ rule, name, severity, level, scope: INTRA_ROLE | INTER_ROLE, sideA, sideB, roles, remedy }]
 */
function sodConflicts (roles, rules, appsOf) {
  const holders = new Map() // catalogue -> [rôles]
  for (const r of roles) for (const c of r.catalogs) {
    if (!holders.has(c)) holders.set(c, [])
    holders.get(c).push(r.role)
  }
  const cats = [...holders.keys()]
  const hasApp = (c, a) => { const s = appsOf(c); return s ? (s.has ? s.has(a) : s.includes(a)) : false }
  const out = []
  for (const rule of rules) {
    const sideA = rule.level === 'APP' ? cats.filter(c => hasApp(c, rule.iamAppA)) : cats.filter(c => c === rule.catalogA)
    const sideB = rule.level === 'APP' ? cats.filter(c => hasApp(c, rule.iamAppB)) : cats.filter(c => c === rule.catalogB)
    if (!sideA.length || !sideB.length) continue
    const seen = new Set()
    for (const ca of sideA) for (const cb of sideB) for (const ra of holders.get(ca)) for (const rb of holders.get(cb)) {
      const key = [ca, cb, ra, rb].join('|')
      if (seen.has(key)) continue
      seen.add(key)
      const base = {
        rule: rule.ID, name: rule.name, severity: rule.severity, level: rule.level || 'CATALOG',
        appA: rule.iamAppA || null, appB: rule.iamAppB || null,
        catalogA: ca, catalogB: cb
      }
      if (ca === cb) {
        out.push({ ...base, scope: 'INTRA_CATALOG', roles: [ra],
          remedy: `Le catalogue ${ca} porte à lui seul les deux apps en conflit : le retirer du rôle ${ra} si l'une des deux fonctions n'est pas nécessaire, sinon mesure compensatoire (un découpage du rôle ne suffit pas).` })
      } else if (ra === rb) {
        out.push({ ...base, scope: 'INTRA_ROLE', roles: [ra],
          remedy: `Découper le rôle ${ra} : placer ${cb} dans un rôle distinct, à n'affecter qu'à un autre persona ; ou retirer ${cb} (ou ${ca}) si la fonction n'est pas nécessaire.` })
      } else {
        out.push({ ...base, scope: 'INTER_ROLE', roles: [ra, rb],
          remedy: `Ne pas affecter ${ra} et ${rb} au même persona : retirer ${rb} (catalogue ${cb}) ou ${ra} (catalogue ${ca}) de ce persona, ou documenter une mesure compensatoire.` })
      }
    }
  }
  const order = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 }
  return out.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9) || a.rule.localeCompare(b.rule))
}

module.exports = {
  norm, cellText, decodeText, parsePersonasText, parsePersonaSheet, parseSodSheet,
  LEXICON, englishTerms, matchTemplates,
  purgeCatalogs, areaOf, splitCatalogs, signature, groupLabel, prefixOf, roleIdOf, SYSTEM_TEMPLATES,
  licenseOf, cheaperAlternatives, sodConflicts,
  MIN_GROUP, TRANSVERSE
}
