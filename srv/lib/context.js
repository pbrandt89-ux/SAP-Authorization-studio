// Chargement des données du dossier (design + affectations) en mémoire.
// Volumes d'un dossier : quelques centaines de rôles / utilisateurs, ce qui reste léger.
const cds = require('@sap/cds')

async function loadDesign () {
  const [profiles, profileRoles, roles, roleCatalogs, users, userProfiles, userRoles, envRoles] =
    await Promise.all([
      SELECT.from('ads.BusinessProfiles').columns('ID', 'name', 'origin', 'sourceTemplate_ID'),
      SELECT.from('ads.ProfileRoles').columns('profile_ID', 'role_ID'),
      SELECT.from('ads.BusinessRoles').columns('ID', 'name', 'roleType', 'leadingRole_ID', 'origin', 'sourceTemplate_ID', 'proposed'),
      SELECT.from('ads.RoleCatalogs').columns('role_ID', 'catalog_ID'),
      SELECT.from('ads.Users').columns('ID', 'name'),
      SELECT.from('ads.UserProfiles').columns('user_ID', 'profile_ID'),
      SELECT.from('ads.UserRoles').columns('user_ID', 'role_ID'),
      SELECT.from('ads.EnvironmentRoles').columns('environment_ID', 'role_ID')
    ])

  const role = new Map(roles.map(r => [r.ID, r]))
  const ownCatalogs = groupBy(roleCatalogs, 'role_ID', 'catalog_ID')

  /** Catalogues effectifs d'un rôle : un dérivé hérite des catalogues de son maître. */
  const catalogsOfRole = id => {
    const r = role.get(id)
    if (!r) return []
    return r.roleType === 'DERIVED' && r.leadingRole_ID
      ? (ownCatalogs.get(r.leadingRole_ID) || [])
      : (ownCatalogs.get(id) || [])
  }

  const rolesOfProfile = groupBy(profileRoles, 'profile_ID', 'role_ID')
  const profilesOfRole = groupBy(profileRoles, 'role_ID', 'profile_ID')
  const profilesOfUser = groupBy(userProfiles, 'user_ID', 'profile_ID')
  const directRolesOfUser = groupBy(userRoles, 'user_ID', 'role_ID')
  const rolesOfEnv = groupBy(envRoles, 'environment_ID', 'role_ID')

  /** Rôles effectifs d'un utilisateur, avec le chemin (profil ou direct). */
  const rolesOfUser = uid => {
    const out = new Map()
    for (const p of profilesOfUser.get(uid) || [])
      for (const r of rolesOfProfile.get(p) || []) if (!out.has(r)) out.set(r, { via: 'PROFILE', profile: p })
    for (const r of directRolesOfUser.get(uid) || []) if (!out.has(r)) out.set(r, { via: 'DIRECT' })
    return out
  }

  return {
    profiles: new Map(profiles.map(p => [p.ID, p])),
    roles: role,
    users: new Map(users.map(u => [u.ID, u])),
    userProfiles, userRoles,
    catalogsOfRole, rolesOfProfile, profilesOfRole, profilesOfUser, directRolesOfUser, rolesOfUser,
    rolesDeployedOn: env => new Set(rolesOfEnv.get(env) || [])
  }
}

async function loadPricing () {
  const cats = await SELECT.from('ads.lib.PriceCategories')
  const settings = await SELECT.one.from('ads.DossierSettings')
  const weights = await SELECT.from('ads.FueWeights').columns('category_ID', 'weight')
  const w = new Map(weights.map(x => [x.category_ID, Number(x.weight)]))
  return {
    model: settings?.licenseModel || 'FUE',
    category: new Map(cats.map(c => [c.ID, {
      ...c,
      weight: w.has(c.ID) ? w.get(c.ID) : Number(c.defaultWeight)
    }]))
  }
}

function groupBy (rows, key, value) {
  const m = new Map()
  for (const r of rows) {
    if (!m.has(r[key])) m.set(r[key], [])
    m.get(r[key]).push(r[value])
  }
  return m
}

module.exports = { loadDesign, loadPricing, groupBy, cds }
