// Tests : fonctions pures + contrôles sur la base de démonstration
// (prérequis : scripts/import.js puis scripts/seed-demo.js).
const { test, before } = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')
const cds = require('@sap/cds')
const { internals: A } = require('../srv/analysis-service')

test('areaOf : zone fonctionnelle d\'un catalogue', () => {
  assert.strictEqual(A.areaOf('SAP_FIN_BC_AP_INV_PROC_PC'), 'FIN_AP')
  assert.strictEqual(A.areaOf('SAP_CA_BC_AA_JE_CONFIG_PC'), 'CA_AA')
})

test('prefixOf : convention de nommage ZU / ZR / ZS', () => {
  const ro = new Set(['C_RO'])
  assert.strictEqual(A.prefixOf('SAP_BR_PURCHASER', ['C_RO', 'C_RW'], ro), 'ZU')
  assert.strictEqual(A.prefixOf('SAP_BR_PURCHASER', ['C_RO'], ro), 'ZR')
  assert.strictEqual(A.prefixOf('SAP_BR_ADMINISTRATOR', ['C_RW'], ro), 'ZS')
})

test('purge : retire les catalogues obsolètes', () => {
  const per = { scopeOfCatalog: new Map(), usedCats: new Set(), deprecated: new Map([['C_OLD', '2608']]) }
  const r = A.purge(['C_OLD', 'C_OK'], per)
  assert.deepStrictEqual(r.kept, ['C_OK'])
  assert.deepStrictEqual(r.removed, [{ catalog: 'C_OLD', reason: 'DEPRECATED', release: '2608' }])
})

test('purge : garde les catalogues utilisés et transverses, retire les autres', () => {
  const per = {
    scopeOfCatalog: new Map([['C_USED', ['J60']], ['C_UNUSED', ['J59']]]),
    usedCats: new Set(['C_USED'])
  }
  const r = A.purge(['C_USED', 'C_UNUSED', 'C_TRANSVERSE'], per)
  assert.deepStrictEqual(r.kept.sort(), ['C_TRANSVERSE', 'C_USED'])
  assert.deepStrictEqual(r.independent, ['C_TRANSVERSE'])
  assert.deepStrictEqual(r.removed, [{ catalog: 'C_UNUSED', reason: 'SCOPE_NOT_USED', scopeItems: ['J59'] }])
})

const dbFile = path.join(__dirname, '../db/ads.sqlite')
const hasDemo = fs.existsSync(dbFile)

test('base de démonstration', { skip: !hasDemo && 'lancer import + seed-demo' }, async t => {
  await cds.connect.to('db') // db/ads.sqlite (package.json)

  await t.test('un dérivé hérite des catalogues de son maître', async () => {
    const derived = await SELECT.one.from('ads.BusinessRoles').where({ roleType: 'DERIVED' })
    assert.ok(derived, 'au moins un rôle dérivé')
    const own = await SELECT.from('ads.RoleCatalogs').where({ role_ID: derived.ID })
    assert.strictEqual(own.length, 0, 'aucun catalogue propre')
    const g = await A.graphData({ roots: `ROLE:${derived.ID}` })
    assert.ok(g.nodes.some(n => n.type === 'CATALOG'), 'catalogues hérités visibles dans le graphe')
  })

  await t.test('recherche multi-objets', async () => {
    const hits = await A.search({ q: 'purchase order', types: 'CATALOG,APP', top: 5 })
    assert.ok(hits.length > 0)
    assert.ok(hits.every(h => ['CATALOG', 'APP'].includes(h.type)))
  })

  await t.test('licence FUE et SoD de l\'utilisateur au conflit volontaire', async () => {
    const u = await A.userAnalysis('U002')
    assert.strictEqual(u.licenseModel, 'FUE')
    assert.ok(u.triggers.length > 0)
    assert.ok(u.sod.some(s => s.rule === 'SOD_P2P_01'), 'conflit commande / facture détecté')
  })

  await t.test('état par système : PROD contient moins de rôles que DEV', async () => {
    const dev = await A.graphData({ environment: 'DEV' })
    const prod = await A.graphData({ environment: 'PROD' })
    const nd = g => g.nodes.filter(n => n.type === 'ROLE' && n.notDeployed).length
    assert.strictEqual(nd(dev), 0)
    assert.ok(nd(prod) > 0)
  })

  await t.test('conception par les apps : une recommandation par variante', async () => {
    const r = await A.catalogOptionsForApp('F0842A')
    assert.ok(r.variants.length >= 2)
    assert.ok(r.variants.every(v => v.recommended))
  })
})
