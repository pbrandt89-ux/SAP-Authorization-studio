const uniq = values => [...new Set((values || []).filter(Boolean))];

export function createBusinessProfile(overrides = {}) {
  return {
    id: 'BP_SALES_MANAGER', name: 'Sales Manager', department: 'Sales', owner: 'Business Process Owner',
    description: 'Profil métier décrivant les responsabilités, indépendamment des rôles techniques SAP.',
    responsibilities: ['Order Management', 'Delivery Management', 'Billing & Returns'],
    roleIds: [], ...overrides
  };
}

export function partitionCatalogsForProfile(catalogs = []) {
  const buckets = { core: [], advanced: [], addOn: [] };
  for (const catalog of catalogs) {
    if (catalog.isAddOn) buckets.addOn.push(catalog);
    else if (catalog.licenseLevel === 'Advanced') buckets.advanced.push(catalog);
    else buckets.core.push(catalog);
  }
  return buckets;
}

export function roleVariantIds({ masterId, derivedId = '', strategy = 'MASTER_DERIVED', split = false, catalogs = [] }) {
  const buckets = partitionCatalogsForProfile(catalogs);
  const variants = [];
  const add = (suffix, bucket, pricingTreatment) => {
    if (!bucket.length) return;
    const mainId = split ? `${masterId.replace(/_(CORE|ADV|ADDON)$/,'')}_${suffix}` : masterId;
    variants.push({ id: mainId, kind: strategy === 'MASTER_DERIVED' ? 'MASTER' : 'STANDALONE', tier: suffix, catalogs: bucket, pricingTreatment });
    if (strategy === 'MASTER_DERIVED' && derivedId) variants.push({ id: split ? `${derivedId.replace(/_(CORE|ADV|ADDON)$/,'')}_${suffix}` : derivedId, kind: 'DERIVED', tier: suffix, masterRoleId: mainId, catalogs: bucket, pricingTreatment });
  };
  if (!split) {
    add('MIXED', catalogs, buckets.addOn.length ? 'FUE plus Individual Pricing (Add on) signalé séparément' : 'FUE');
    return variants;
  }
  add('CORE', buckets.core, 'Self-Service < Core');
  add('ADV', buckets.advanced, 'Advanced');
  add('ADDON', buckets.addOn, 'Individual Pricing (Add on) — hors hiérarchie FUE');
  return variants;
}

export function buildRoleGraphModel({ profile, strategy, variants, catalogCount, restrictionCount, licenseDrivers = 0, addOnCatalogs = 0 }) {
  const nodes = [
    { id: 'profile', type: 'PROFILE', label: profile?.name || 'Profil métier', detail: profile?.id || '' },
    { id: 'role-design', type: 'ROLE', label: 'Proposition de rôles', detail: `${uniq(variants.map(item => item.id)).length} rôle(s)` },
    { id: 'strategy', type: 'STRATEGY', label: strategy === 'MASTER_DERIVED' ? 'Master + Derived' : 'Standalone', detail: 'Stratégie technique du rôle' }
  ];
  const edges = [{ from: 'profile', to: 'role-design' }, { from: 'role-design', to: 'strategy' }];
  for (const variant of variants) {
    const id = `role-${variant.id}`;
    nodes.push({ id, type: variant.kind, label: variant.id, detail: variant.tier });
    edges.push({ from: 'strategy', to: id });
  }
  nodes.push(
    { id: 'catalogs', type: 'CATALOGS', label: 'Business Catalogs', detail: `${catalogCount} · ${licenseDrivers} License Driver(s) · ${addOnCatalogs} add-on(s)` },
    { id: 'restrictions', type: 'RESTRICTIONS', label: 'Restrictions', detail: `${restrictionCount} objet(s) dérivé(s) des catalogues` }
  );
  for (const variant of variants) edges.push({ from: `role-${variant.id}`, to: 'catalogs' });
  edges.push({ from: 'catalogs', to: 'restrictions' });
  return { nodes, edges };
}
