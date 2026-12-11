// Tests du moteur personas : fonctions pures, puis parcours complet sur une base en mémoire
// (référentiel miniature, indépendant des exports SAP et de db/ads.sqlite).
const { test } = require('node:test')
const assert = require('node:assert')
const E = require('../srv/lib/persona-engine')

// ---------------------------------------------------------------- lecture des fichiers

test('personas texte : nom seul, nom;template(s), commentaires et en-tête', () => {
  const { rows, issues } = E.parsePersonasText('Persona;Template\n# commentaire\nComptable fournisseurs;SAP_BR_AP_ACCOUNTANT\n\nAcheteur;sap_br_purchaser, SAP_BR_CENTRAL_PURCHASER\nMagasinier\n;SAP_BR_X\n')
  assert.deepStrictEqual(rows.map(r => [r.name, r.templates]), [
    ['Comptable fournisseurs', ['SAP_BR_AP_ACCOUNTANT']],
    ['Acheteur', ['SAP_BR_PURCHASER', 'SAP_BR_CENTRAL_PURCHASER']],
    ['Magasinier', []]
  ])
  assert.strictEqual(issues.length, 1) // ligne sans nom signalée, pas ignorée en silence
})

test('personas texte : fichier Windows-1252 décodé', () => {
  const buf = Buffer.from('Tr\xe9sorier\r\n', 'latin1')
  assert.strictEqual(E.parsePersonasText(E.decodeText(buf)).rows[0].name, 'Trésorier')
})

test('personas Excel : en-têtes reconnus, colonnes facultatives', () => {
  const r = E.parsePersonaSheet([['Persona', 'Description', 'Template', 'Country'], ['Acheteur', 'Commandes', 'SAP_BR_PURCHASER', ''], ['Comptable', '', '', 'fr'], ['', '', '', '']])
  assert.strictEqual(r.recognized, true)
  assert.deepStrictEqual(r.rows.map(x => [x.name, x.templates, x.country]), [['Acheteur', ['SAP_BR_PURCHASER'], ''], ['Comptable', [], 'FR']])
  assert.strictEqual(E.parsePersonaSheet([['Nom', 'Autre']]).recognized, false)
})

test('règles SoD Excel : niveau catalogue, niveau app, risque, doublons', () => {
  const r = E.parseSodSheet([
    ['Rule ID', 'Description', 'Risk Level', 'Business Catalog A', 'Business Catalog B', 'IAM App A', 'IAM App B'],
    ['R1', 'cat', 'High', 'C_A', 'C_B', '', ''],
    ['R2', 'app', 'Critique', '', '', 'APP_1', 'APP_2'],
    ['R1', 'doublon', 'Low', 'C_A', 'C_C', '', ''],
    ['R3', 'incomplète', 'Low', 'C_A', '', '', ''],
    ['R4', 'risque inconnu', '??', 'C_A', 'C_C', '', '']
  ])
  assert.deepStrictEqual(r.rows.map(x => [x.ID, x.level, x.severity]), [['R1', 'CATALOG', 'HIGH'], ['R2', 'APP', 'CRITICAL'], ['R4', 'CATALOG', 'MEDIUM']])
  assert.strictEqual(r.issues.filter(i => i.level === 'error').length, 2)
  assert.strictEqual(r.issues.filter(i => i.level === 'warning').length, 1)
})

// ---------------------------------------------------------------- rapprochement

const TEMPLATES = [
  { ID: 'SAP_BR_AP_ACCOUNTANT', name: 'Accounts Payable Accountant' },
  { ID: 'SAP_BR_AP_ACCOUNTANT_FR', name: 'Accounts Payable Accountant for France', country: 'FR' },
  { ID: 'SAP_BR_AR_ACCOUNTANT', name: 'Accounts Receivable Accountant' },
  { ID: 'SAP_BR_GL_ACCOUNTANT', name: 'General Ledger Accountant' },
  { ID: 'SAP_BR_PURCHASER', name: 'Purchaser' },
  { ID: 'SAP_BR_CENTRAL_PURCHASER', name: 'Purchaser - Central Procurement' },
  { ID: 'SAP_BR_WAREHOUSE_CLERK', name: 'Warehouse Clerk' },
  { ID: 'SAP_BR_INVENTORY_MANAGER', name: 'Inventory Manager' },
  { ID: 'SAP_BR_CASH_MANAGER', name: 'Cash Manager' }
]

test('rapprochement : libellés français → templates SAP', () => {
  const best = (name, extra = {}) => E.matchTemplates({ name, ...extra }, TEMPLATES)[0]?.template
  assert.strictEqual(best('Comptable général'), 'SAP_BR_GL_ACCOUNTANT')
  assert.strictEqual(best('Comptable fournisseurs'), 'SAP_BR_AP_ACCOUNTANT')
  assert.strictEqual(best('Comptable clients'), 'SAP_BR_AR_ACCOUNTANT')
  assert.strictEqual(best('Acheteur'), 'SAP_BR_PURCHASER')
  assert.strictEqual(best('Magasinier'), 'SAP_BR_WAREHOUSE_CLERK')
  assert.strictEqual(best('Trésorier'), 'SAP_BR_CASH_MANAGER')
})

test('rapprochement : pays du persona, explication, aucun résultat', () => {
  const fr = E.matchTemplates({ name: 'Comptable fournisseurs', country: 'FR' }, TEMPLATES)
  assert.strictEqual(fr[0].template, 'SAP_BR_AP_ACCOUNTANT_FR')
  assert.ok(fr[0].matched.some(m => m.startsWith('fournisseurs→')))
  const us = E.matchTemplates({ name: 'Comptable fournisseurs', country: 'US' }, TEMPLATES)
  assert.ok(!us.some(m => m.template === 'SAP_BR_AP_ACCOUNTANT_FR'))
  assert.deepStrictEqual(E.matchTemplates({ name: 'Jardinier' }, TEMPLATES), [])
})

// ---------------------------------------------------------------- épuration, découpage

test('épuration : sans scoping qualifié, seuls les obsolètes sont retirés', () => {
  const per = { scopeFilter: false, scopeOfCatalog: new Map([['C1', ['J60']]]), usedCats: new Set(), deprecated: new Map([['C_OLD', '2602']]) }
  const r = E.purgeCatalogs(['C1', 'C_OLD', 'C2'], per)
  assert.deepStrictEqual(r.kept, ['C1', 'C2'])
  assert.deepStrictEqual(r.removed, [{ catalog: 'C_OLD', reason: 'DEPRECATED', release: '2602' }])
  const r2 = E.purgeCatalogs(['C1', 'C2'], { ...per, scopeFilter: true })
  assert.deepStrictEqual(r2.kept, ['C2'])
  assert.strictEqual(r2.removed[0].reason, 'SCOPE_NOT_USED')
})

test('découpage : zone × palier, Advanced isolé, transverses et zones isolées regroupés', () => {
  const rank = { Advanced: 30, Core: 20, 'Self Service': 10 }
  const g = E.splitCatalogs([
    { ID: 'SAP_FIN_BC_AP_1', priceCategory_ID: 'Advanced', component: 'FI-AP-AP' },
    { ID: 'SAP_FIN_BC_AP_2', priceCategory_ID: 'Advanced', component: 'FI-AP-AP' },
    { ID: 'SAP_FIN_BC_AP_3', priceCategory_ID: 'Self Service', component: 'FI-AP-AP' },
    { ID: 'SAP_FIN_BC_AP_4', priceCategory_ID: 'Core', component: 'FI-AP-AP' },
    { ID: 'SAP_FIN_BC_GL_1', priceCategory_ID: 'Core', component: 'FI-GL-GL' },
    { ID: 'SAP_CA_BC_1', priceCategory_ID: 'Core', component: 'CA-GTF' },
    { ID: 'SAP_CA_BC_2', priceCategory_ID: 'Core', component: 'CA-EPT' }
  ], id => rank[id])
  assert.deepStrictEqual(Object.fromEntries(g), {
    FI_AP_ADV: ['SAP_FIN_BC_AP_1', 'SAP_FIN_BC_AP_2'],
    FI_AP_STD: ['SAP_FIN_BC_AP_3', 'SAP_FIN_BC_AP_4'],
    FI_MISC_STD: ['SAP_FIN_BC_GL_1'],
    CA_STD: ['SAP_CA_BC_1', 'SAP_CA_BC_2']
  })
  assert.strictEqual(E.signature(['B', 'A']), E.signature(['A', 'B']))
})

// ---------------------------------------------------------------- licences

const PRICES = { Advanced: { ID: 'Advanced', rank: 30, inFueTotal: true, weight: 1 }, Core: { ID: 'Core', rank: 20, inFueTotal: true, weight: 0.2 }, 'Self Service': { ID: 'Self Service', rank: 10, inFueTotal: true, weight: 0.033333 }, Addon: { ID: 'Addon', rank: 0, inFueTotal: false, weight: 0 } }

test('licence : catégorie la plus haute comptée dans le total FUE', () => {
  const cat = { A: 'Advanced', C: 'Core', S: 'Self Service', X: 'Addon' }
  const priceOf = c => PRICES[cat[c]]
  assert.deepStrictEqual(E.licenseOf(['S', 'C', 'X'], priceOf), { category: 'Core', rank: 20, fue: 0.2 })
  assert.strictEqual(E.licenseOf(['X'], priceOf).category, null)
})

test('déclencheur : alternative moins chère et apps sans équivalent', () => {
  const apps = { ADV: ['A1', 'A2', 'A3'], CORE1: ['A1', 'A2'], SS1: ['A1'], ADDON: ['A3'], OLD: ['A3'] }
  const info = { ADV: { rank: 30, priceCategory: 'Advanced' }, CORE1: { rank: 20, priceCategory: 'Core' }, SS1: { rank: 10, priceCategory: 'Self Service' }, ADDON: { rank: null, priceCategory: 'Addon' }, OLD: { rank: 10, deprecated: true } }
  const catsOfApp = a => Object.keys(apps).filter(c => apps[c].includes(a))
  const r = E.cheaperAlternatives('ADV', c => apps[c], catsOfApp, c => info[c])
  assert.strictEqual(r.alternatives[0].catalog, 'CORE1')
  assert.strictEqual(r.alternatives[0].covers, 2)
  assert.deepStrictEqual(r.appsOnlyAtThisLevel, ['A3']) // l'add-on et le catalogue obsolète ne comptent pas
  assert.strictEqual(r.downgradable, false)
  assert.strictEqual(r.fullAlternative, null)
})

// ---------------------------------------------------------------- SoD

test('SoD : conflit dans un rôle, entre rôles, niveau app, sans conflit', () => {
  const roles = [{ role: 'R_AP', catalogs: ['INV', 'PAY'] }, { role: 'R_MD', catalogs: ['BP'] }, { role: 'R_PO', catalogs: ['PO'] }]
  const rules = [
    { ID: 'S1', severity: 'HIGH', level: 'CATALOG', catalogA: 'INV', catalogB: 'PAY' },
    { ID: 'S2', severity: 'CRITICAL', level: 'CATALOG', catalogA: 'BP', catalogB: 'PAY' },
    { ID: 'S3', severity: 'MEDIUM', level: 'APP', iamAppA: 'F0842A_TRAN', iamAppB: 'MIGO_TRAN' },
    { ID: 'S4', severity: 'LOW', level: 'CATALOG', catalogA: 'INV', catalogB: 'ABSENT' }
  ]
  const apps = { PO: new Set(['F0842A_TRAN']), BP: new Set(['MIGO_TRAN']) }
  const c = E.sodConflicts(roles, rules, x => apps[x])
  assert.deepStrictEqual(c.map(x => [x.rule, x.scope, x.roles.join('+')]), [
    ['S2', 'INTER_ROLE', 'R_MD+R_AP'],
    ['S1', 'INTRA_ROLE', 'R_AP'],
    ['S3', 'INTER_ROLE', 'R_PO+R_MD']
  ])
  assert.match(c[1].remedy, /Découper le rôle R_AP/)
  assert.ok(!c.some(x => /fusion/i.test(x.remedy) && !/jamais/i.test(x.remedy)))
})

test('SoD : les deux apps dans le même catalogue', () => {
  const c = E.sodConflicts([{ role: 'R', catalogs: ['BIG'] }], [{ ID: 'S', severity: 'HIGH', level: 'APP', iamAppA: 'X', iamAppB: 'Y' }], () => new Set(['X', 'Y']))
  assert.strictEqual(c[0].scope, 'INTRA_CATALOG')
})

test('nommage : préfixe ZU / ZR / ZS et ID unique', () => {
  const ro = new Set(['C_RO'])
  assert.strictEqual(E.prefixOf(['SAP_BR_PURCHASER', 'SAP_BR_ADMINISTRATOR'], ['C_RW'], ro), 'ZU') // un seul template d'admin ne suffit pas
  assert.strictEqual(E.prefixOf(['SAP_BR_ADMINISTRATOR'], ['C_RO'], ro), 'ZS')
  assert.strictEqual(E.prefixOf([], ['C_RO'], ro), 'ZR')
  const ids = new Set(['ZU_BR_FI_AP_ADV'])
  assert.strictEqual(E.roleIdOf('ZU', 'FI_AP_ADV', ids), 'ZU_BR_FI_AP_ADV_02')
  assert.strictEqual(E.roleIdOf('ZU', 'FI_AP_ADV', ids), 'ZU_BR_FI_AP_ADV_03')
  assert.ok(ids.has('ZU_BR_FI_AP_ADV_03'))
})

// ---------------------------------------------------------------- parcours complet (base en mémoire)

test('parcours : import, validation, proposition, partage, licence, SoD', async t => {
  const cds = require('@sap/cds')
  const path = require('path')
  cds.root = path.join(__dirname, '..')
  const db = await cds.connect.to('db', { kind: 'sqlite', credentials: { url: ':memory:' } })
  await cds.deploy(path.join(__dirname, '../srv')).to(db)
  const S = require('../srv/persona-service').internals

  // Référentiel miniature
  await INSERT.into('ads.Environments').entries({ ID: 'DEV', name: 'DEV' })
  await INSERT.into('ads.lib.RoleTemplates').entries([
    { ID: 'SAP_BR_AP_ACCOUNTANT', name: 'Accounts Payable Accountant' },
    { ID: 'SAP_BR_GL_ACCOUNTANT', name: 'General Ledger Accountant' },
    { ID: 'SAP_BR_PURCHASER', name: 'Purchaser' }
  ])
  const cat = (ID, priceCategory_ID, component, extra = {}) => ({ ID, name: ID, priceCategory_ID, component, ...extra })
  await INSERT.into('ads.lib.BusinessCatalogs').entries([
    cat('SAP_FIN_BC_AP_INV', 'Advanced', 'FI-AP-AP'), cat('SAP_FIN_BC_AP_PAY', 'Advanced', 'FI-AP-AP'),
    cat('SAP_FIN_BC_GL_1', 'Advanced', 'FI-GL-GL'), cat('SAP_FIN_BC_GL_2', 'Advanced', 'FI-GL-GL'),
    cat('SAP_CA_BC_COMMON', 'Self Service', 'CA-GTF'),
    cat('SAP_MM_BC_PO_1', 'Core', 'MM-PUR-PO'), cat('SAP_MM_BC_PO_2', 'Core', 'MM-PUR-PO'),
    cat('SAP_MM_BC_PO_DSP', 'Self Service', 'MM-PUR-PO'),
    cat('SAP_FIN_BC_OLD', 'Core', 'FI-AP-AP', { status: 'Deprecated', deprecationRelease: '2602' })
  ])
  await INSERT.into('ads.lib.TemplateCatalogs').entries([
    ['SAP_BR_AP_ACCOUNTANT', 'SAP_FIN_BC_AP_INV'], ['SAP_BR_AP_ACCOUNTANT', 'SAP_FIN_BC_AP_PAY'], ['SAP_BR_AP_ACCOUNTANT', 'SAP_CA_BC_COMMON'], ['SAP_BR_AP_ACCOUNTANT', 'SAP_FIN_BC_OLD'],
    ['SAP_BR_GL_ACCOUNTANT', 'SAP_FIN_BC_GL_1'], ['SAP_BR_GL_ACCOUNTANT', 'SAP_FIN_BC_GL_2'], ['SAP_BR_GL_ACCOUNTANT', 'SAP_CA_BC_COMMON'],
    ['SAP_BR_PURCHASER', 'SAP_MM_BC_PO_1'], ['SAP_BR_PURCHASER', 'SAP_MM_BC_PO_2'], ['SAP_BR_PURCHASER', 'SAP_CA_BC_COMMON']
  ].map(([template_ID, catalog_ID]) => ({ template_ID, catalog_ID })))
  await INSERT.into('ads.lib.IamApps').entries([{ ID: 'PO_APP' }, { ID: 'PAY_APP' }])
  await INSERT.into('ads.lib.CatalogApps').entries([
    { catalog_ID: 'SAP_MM_BC_PO_1', iamApp_ID: 'PO_APP' }, { catalog_ID: 'SAP_MM_BC_PO_DSP', iamApp_ID: 'PO_APP' },
    { catalog_ID: 'SAP_FIN_BC_AP_PAY', iamApp_ID: 'PAY_APP' }
  ])
  const req = { reject: (code, msg) => { throw Object.assign(new Error(msg), { code }) } }
  const b64 = s => Buffer.from(s, 'utf8').toString('base64')

  // 1. Import des personas (texte) : aperçu puis import
  const txt = 'Comptable fournisseurs;SAP_BR_AP_ACCOUNTANT\nComptable général\nAcheteur;SAP_BR_PURCHASER,SAP_BR_INCONNU\n'
  const preview = await S.importPersonas({ fileName: 'p.txt', content: b64(txt), commit: false }, req)
  assert.strictEqual(preview.committed, false)
  assert.strictEqual((await SELECT.from('ads.BusinessProfiles')).length, 0) // l'aperçu n'écrit rien
  assert.ok(preview.issues.some(i => /SAP_BR_INCONNU/.test(i.message)))
  await S.importPersonas({ fileName: 'p.txt', content: b64(txt), commit: true }, req)
  let ps = await S.listPersonas()
  assert.deepStrictEqual(ps.map(p => [p.name, p.status]), [['Comptable fournisseurs', 'VALIDATED'], ['Comptable général', 'TO_VALIDATE'], ['Acheteur', 'VALIDATED']])
  const gl = ps.find(p => p.name === 'Comptable général')
  assert.strictEqual(gl.templates[0].template, 'SAP_BR_GL_ACCOUNTANT')

  // 2. Proposition avant validation : le persona en attente est signalé, pas ignoré
  let g = await S.generate('DEV', req)
  assert.deepStrictEqual(g.waiting.map(w => w.name), ['Comptable général'])
  assert.strictEqual(g.scopeFilter, false)

  // 3. Validation puis proposition
  await S.validateTemplates({ persona: gl.ID, templates: 'SAP_BR_GL_ACCOUNTANT' }, req)
  g = await S.generate('DEV', req)
  assert.strictEqual(g.waiting.length, 0)

  // 4. Règles SoD absentes : l'analyse le dit
  let r = await S.report('DEV')
  const ap = r.personas.find(p => p.name === 'Comptable fournisseurs')
  assert.strictEqual(ap.sod.rulesLoaded, false)

  // Rôles granulaires, catalogue obsolète retiré avec motif, rôle commun partagé (jamais fusionné)
  assert.deepStrictEqual(ap.roles.map(x => x.role), ['ZU_BR_CA_STD', 'ZU_BR_FI_AP_ADV'])
  assert.deepStrictEqual(ap.removedCatalogs.map(c => [c.catalog, c.reason]), [['SAP_FIN_BC_OLD', 'DEPRECATED']])
  const shared = ap.roles.find(x => x.role === 'ZU_BR_CA_STD')
  assert.deepStrictEqual(shared.sharedWith.sort(), ['Acheteur', 'Comptable général'])
  assert.strictEqual(r.sharedRoles, 1)
  assert.strictEqual(new Set(r.personas.flatMap(p => p.roles.map(x => x.role))).size, 4)

  // Licence et déclencheurs
  assert.strictEqual(ap.license.category, 'Advanced')
  assert.strictEqual(ap.license.withoutTriggers, 'Self Service')
  const buyer = r.personas.find(p => p.name === 'Acheteur')
  assert.strictEqual(buyer.license.category, 'Core')
  const po = buyer.license.triggers.find(x => x.catalog === 'SAP_MM_BC_PO_1')
  assert.strictEqual(po.fullAlternative, 'SAP_MM_BC_PO_DSP')

  // 5. Règles SoD (via la feuille Excel analysée) : conflit dans un rôle
  const ExcelJS = require('exceljs')
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('SoD')
  ws.addRows([['Rule ID', 'Description', 'Risk Level', 'Business Catalog A', 'Business Catalog B', 'IAM App A', 'IAM App B'], ['SOD_1', 'Facture / paiement', 'High', 'SAP_FIN_BC_AP_INV', 'SAP_FIN_BC_AP_PAY']])
  const content = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64')
  await S.importSodRules({ fileName: 'sod.xlsx', content, commit: true }, req)
  r = await S.report('DEV')
  const c = r.personas.find(p => p.name === 'Comptable fournisseurs').sod
  assert.strictEqual(c.rulesLoaded, true)
  assert.deepStrictEqual(c.conflicts.map(x => [x.rule, x.scope, x.roles[0]]), [['SOD_1', 'INTRA_ROLE', 'ZU_BR_FI_AP_ADV']])
  assert.deepStrictEqual(r.personas.find(p => p.name === 'Acheteur').sod.conflicts, [])

  // 6. Régénération idempotente, réimport : pas de rôle proposé orphelin
  await S.generate('DEV', req)
  assert.strictEqual((await SELECT.from('ads.BusinessRoles')).length, 4)
  await S.importPersonas({ fileName: 'p2.txt', content: b64('Acheteur;SAP_BR_PURCHASER\n'), commit: true }, req)
  assert.strictEqual((await SELECT.from('ads.BusinessRoles')).length, 0)
  await db.disconnect?.()
})
