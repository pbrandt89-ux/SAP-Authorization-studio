const cds = require('@sap/cds')

module.exports = class DesignService extends cds.ApplicationService {
  init () {
    const { DossierScopeItems } = this.entities

    // Qualification de l'usage par domaine : tous les scope items du domaine prennent le statut.
    this.on('setDomainUsage', async req => {
      const { environment, domain, status } = req.data
      const allowed = ['ACTIVATED', 'USED', 'NOT_USED', 'TO_CONFIRM']
      if (!allowed.includes(status)) return req.reject(400, `Statut invalide : ${status} (attendu : ${allowed.join(', ')})`)
      const res = await UPDATE(DossierScopeItems).set({ usageStatus: status })
        .where`environment_ID = ${environment} and domains like ${'%' + domain + '%'}`
      return res
    })

    // Un rôle dérivé ne porte pas de catalogues : il hérite de ceux de son maître.
    this.before(['CREATE', 'UPDATE'], 'BusinessRoles', req => {
      const r = req.data
      if (r.roleType === 'DERIVED' && !r.leadingRole_ID) return req.error(400, 'Un rôle dérivé doit avoir un rôle maître.')
      if (r.roleType === 'DERIVED' && r.catalogs?.length) return req.error(400, 'Un rôle dérivé hérite des catalogues de son maître : ne pas en affecter directement.')
    })
    return super.init()
  }
}
