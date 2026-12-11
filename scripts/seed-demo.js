#!/usr/bin/env node
/*
 * Données de DÉMONSTRATION pour le dossier pilote (après scripts/import.js).
 * Qualification d'usage, profils proposés depuis les templates, maître / dérivés,
 * utilisateurs fictifs, déploiements partiels DEV / TEST / PROD, règles SoD d'exemple.
 * Rien de tout cela ne provient du client : à remplacer par les vraies données.
 */
const cds = require('@sap/cds')

;(async () => {
  await cds.connect.to('db')
  const { applyProposal, proposeProfiles } = require('../srv/analysis-service').internals

  // 1. Qualification d'usage (atelier simulé) : Finance et Achats utilisés.
  for (const d of ['Finance', 'Sourcing and Procurement'])
    await UPDATE('ads.DossierScopeItems').set({ usageStatus: 'USED' }).where`environment_ID = 'DEV' and domains like ${'%' + d + '%'}`
  await UPDATE('ads.DossierScopeItems').set({ usageStatus: 'NOT_USED' }).where`environment_ID = 'DEV' and domains like '%Human Resources%' and usageStatus = 'ACTIVATED'`

  // 2. Environnements TEST / PROD (même pays que DEV).
  const dev = await SELECT.one.from('ads.Environments').where({ ID: 'DEV' })
  for (const e of ['TEST', 'PROD']) await UPSERT.into('ads.Environments').entries({ ...dev, ID: e, name: `${dev.name.split(' - ')[0]} - ${e}` })

  // 3. Profils proposés depuis les templates.
  const prop = await proposeProfiles({ environment: 'DEV', minCoverage: 0.2 })
  console.log(`  ${prop.proposals.length} templates candidats (${prop.usedScopeItems} scope items utilisés)`)
  const fake = { reject: (c, m) => { throw new Error(m) } }
  const picks = [
    ['SAP_BR_AP_ACCOUNTANT', 'Comptable fournisseurs'],
    ['SAP_BR_PURCHASER', 'Acheteur'],
    ['SAP_BR_CASH_SPECIALIST', 'Trésorier']
  ]
  const profiles = {}
  for (const [t, name] of picks) {
    const r = await applyProposal({ template: t, environment: 'DEV', profileName: name }, fake)
    profiles[name] = r.profile
    console.log(`  Profil « ${name} » : ${r.createdRoles.length} rôles créés, ${r.sharedRoles.length} partagés, ${r.removedCatalogs.length} catalogues retirés`)
  }

  // 4. Maître / dérivés (convention ZM_ / ZD_) : le rôle AP Advanced est décliné par société.
  const src = (await SELECT.from('ads.BusinessRoles').where`ID like 'ZU_BR_FI_AP_ADV%'`.orderBy('ID'))[0]
  let apRole
  if (src) {
    const cats = (await SELECT.from('ads.RoleCatalogs').where({ role_ID: src.ID })).map(c => c.catalog_ID)
    apRole = { ID: src.ID.replace(/^ZU_/, 'ZM_'), name: src.name.replace(' (depuis', ' – maître (depuis') }
    await INSERT.into('ads.BusinessRoles').entries({ ID: apRole.ID, name: apRole.name, roleType: 'LEADING', origin: 'TEMPLATE', sourceTemplate_ID: src.sourceTemplate_ID })
    await INSERT.into('ads.RoleCatalogs').entries(cats.map(c => ({ role_ID: apRole.ID, catalog_ID: c })))
    const rt = await SELECT.one.from('ads.lib.CatalogRestrictions').where({ catalog_ID: { in: cats }, field: { like: '%Company Code%' } })
    for (const [cc, label] of [['FR01', 'France'], ['US01', 'USA']]) {
      const id = `${apRole.ID.replace(/^ZM_/, 'ZD_')}_${cc}`
      await INSERT.into('ads.BusinessRoles').entries({
        ID: id, name: `${apRole.name} – ${label}`, roleType: 'DERIVED', leadingRole_ID: apRole.ID, origin: 'TEMPLATE'
      })
      if (rt) await INSERT.into('ads.RoleRestrictions').entries({ ID: cds.utils.uuid(), role_ID: id, restrictionType_ID: rt.restrictionType_ID, field: rt.field, accessLevel: 'WRITE', values: cc })
    }
    // Le profil pointe sur le dérivé France ; le rôle « sans restriction » d'origine n'est plus utilisé.
    await UPDATE('ads.ProfileRoles').set({ role_ID: `${apRole.ID.replace(/^ZM_/, 'ZD_')}_FR01` }).where({ role_ID: src.ID, profile_ID: profiles['Comptable fournisseurs'] })
    const stillUsed = await SELECT.one.from('ads.ProfileRoles').where({ role_ID: src.ID })
    if (!stillUsed) { await DELETE.from('ads.RoleCatalogs').where({ role_ID: src.ID }); await DELETE.from('ads.BusinessRoles').where({ ID: src.ID }) }
  }

  // 5. Utilisateurs fictifs.
  const users = [
    ['U001', 'Marie Dupont', ['Comptable fournisseurs']],
    ['U002', 'Jean Martin', ['Acheteur', 'Comptable fournisseurs']], // conflit SoD volontaire
    ['U003', 'Sophie Bernard', ['Trésorier']],
    ['U004', 'Luc Moreau', ['Acheteur']],
    ['U005', 'Emma Leroy', ['Comptable fournisseurs', 'Trésorier']]
  ]
  for (const [ID, name, ps] of users) {
    await INSERT.into('ads.Users').entries({ ID, name, email: `${ID.toLowerCase()}@demo.invalid` })
    await INSERT.into('ads.UserProfiles').entries(ps.map(p => ({ user_ID: ID, profile_ID: profiles[p] })))
  }

  // 6. Règles SoD d'exemple (bibliothèque cabinet à construire).
  await UPSERT.into('ads.lib.SodRules').entries([
    { ID: 'SOD_P2P_01', name: 'Créer une commande d\'achat / saisir la facture fournisseur', catalogA_ID: 'SAP_MM_BC_PO_MANAGE_PC', catalogB_ID: 'SAP_FIN_BC_AP_INVOICES_PC', severity: 'HIGH' },
    { ID: 'SOD_P2P_02', name: 'Saisir la facture fournisseur / exécuter les paiements', catalogA_ID: 'SAP_FIN_BC_AP_INVOICES_PC', catalogB_ID: 'SAP_FIN_BC_APAR_PAY_PC', severity: 'HIGH' },
    { ID: 'SOD_P2P_03', name: 'Gérer les partenaires / exécuter les paiements', catalogA_ID: 'SAP_CMD_BC_BP_MAINT_PC', catalogB_ID: 'SAP_FIN_BC_APAR_PAY_PC', severity: 'CRITICAL' }
  ])

  // 7. Déploiements partiels : DEV complet, TEST sans le dérivé USA, PROD = comptabilité fournisseurs seulement.
  const roles = (await SELECT.from('ads.BusinessRoles').columns('ID')).map(r => r.ID)
  const now = new Date().toISOString()
  const dep = (env, list) => INSERT.into('ads.EnvironmentRoles').entries(list.map(r => ({ environment_ID: env, role_ID: r, deployedAt: now })))
  await dep('DEV', roles)
  await dep('TEST', roles.filter(r => !r.endsWith('_US01')))
  const apRoles = (await SELECT.from('ads.ProfileRoles').where({ profile_ID: profiles['Comptable fournisseurs'] })).map(r => r.role_ID)
  await dep('PROD', [...new Set([...apRoles, apRole?.ID].filter(Boolean))])

  console.log(`  ${roles.length} rôles, ${users.length} utilisateurs fictifs, 3 règles SoD d'exemple. Démo prête.`)
})().catch(e => { console.error('✗', e); process.exit(1) })
