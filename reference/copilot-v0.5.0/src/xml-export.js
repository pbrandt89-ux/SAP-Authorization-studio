const XML_HEADER = '<?xml version="1.0" encoding="utf-8"?>';
const ASX_OPEN = '<asx:abap version="1.0" xmlns:asx="http://www.sap.com/abapxml"><asx:values><DATA>';
const ASX_CLOSE = '</DATA></asx:values></asx:abap>';

export const normalizeRoleId = value => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
export const isCustomerRoleId = value => /^Z[MSDRU]_[A-Z0-9_]+$/.test(normalizeRoleId(value));

const escapeXml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char]));
const tag = (name, value = '') => value === '' || value === null || value === undefined ? `<${name}/>` : `<${name}>${escapeXml(value)}</${name}>`;
const uniq = values => [...new Set((values || []).map(value => String(value || '').trim()).filter(Boolean))];
const itemList = (name, values, render) => values.length ? `<${name}>${values.map(render).join('')}</${name}>` : `<${name}/>`;

export function extractBusinessRoleIds(text) {
  const source = String(text || '');
  const ids = new Set();
  const directXml = /<DATA\b[^>]*>[\s\S]*?<item\b[^>]*>\s*<ID>([^<]+)<\/ID>/gi;
  let match;
  while ((match = directXml.exec(source))) ids.add(normalizeRoleId(match[1]));
  const tokens = source.match(/\b(?:SAP_BR_|Z[MSDRU]_)[A-Z0-9_]+\b/gi) || [];
  tokens.forEach(value => ids.add(normalizeRoleId(value)));
  return [...ids].filter(Boolean).sort();
}

export function checkRoleIdAvailability(id, sources = {}) {
  const normalized = normalizeRoleId(id);
  const invalid = !isCustomerRoleId(normalized);
  const conflicts = [];
  for (const [source, values] of Object.entries(sources)) {
    const set = values instanceof Set ? values : new Set(values || []);
    if ([...set].some(value => normalizeRoleId(value) === normalized)) conflicts.push(source);
  }
  return { id: normalized, available: !invalid && conflicts.length === 0, invalid, conflicts };
}

export function suggestAvailableRoleId(baseId, sources = {}) {
  const base = normalizeRoleId(baseId);
  if (checkRoleIdAvailability(base, sources).available) return base;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base}_${String(index).padStart(2, '0')}`;
    if (checkRoleIdAvailability(candidate, sources).available) return candidate;
  }
  throw new Error('Aucun identifiant disponible n’a pu être proposé.');
}

function roleItem(role) {
  const catalogs = uniq(role.catalogs);
  const spaces = uniq(role.fioriSpaces);
  const apps = (role.apps || []).filter(app => app && app.id).map(app => ({ id: String(app.id).trim(), catalogId: String(app.catalogId || '').trim() }));
  const restrictions = (role.restrictions || []).flatMap(restriction => {
    const categories = [restriction.write && 'W', restriction.read && 'R', restriction.valueHelp && 'F'].filter(Boolean);
    return categories.map(category => ({ ...restriction, category }));
  });
  const restrictionsXml=itemList('RESTRICTIONS',restrictions,restriction=>`<item>${tag('VALUES',restriction.value)}${tag('RESTR_TYPE',restriction.restrictionTypeId)}${tag('CATEGORY',restriction.category)}${tag('IS_MASTER',role.isMaster?'X':'')}${tag('MASTER_ID',role.masterRoleId)}${tag('ID')}</item>`);
  return `<item>${tag('ID', normalizeRoleId(role.id))}${tag('DESCRIPTION', role.description)}${tag('LONG_TEXT', role.longText)}${restrictionsXml}${itemList('CATALOGS', catalogs, id => `<item>${tag('CATALOG_ID', id)}</item>`)}${tag('IS_EXISTING')}${tag('READ_ACCESS', '1')}${tag('WRITE_ACCESS', '1')}${tag('F4_ACCESS', '1')}${tag('TEMPLATE_ID', role.templateId)}${tag('IS_ERROR')}${tag('ERROR')}${tag('IS_MASTER_BR', role.isMaster ? 'X' : '')}${tag('MASTER_BR_ID', role.masterRoleId)}${tag('FIELD_SETTINGS')}${tag('FIORI_SPACE_ID')}${tag('TEMPLATE_FIORI_SPACE_ID')}${tag('DERIVE_FIORI_SPACE_ID')}${tag('CFLP_EXPOSED')}${itemList('FIORI_SPACES', spaces, id => `<item>${tag('FIORI_SPACE_ID', id)}</item>`)}${tag('BROLE_GROUP')}${itemList('APPS', apps, app => `<item>${tag('APPID', app.id)}${tag('STATUS')}${tag('ACTIVEIND', 'X')}${tag('BU_CATALOG_ID', app.catalogId)}${tag('ASSIGNMENT_TYPE', 'B')}</item>`)}${tag('BROLE_TYPE')}${tag('INCL_REL_TCODE')}</item>`;
}

export function generateBusinessRoleXml(roles) {
  if (!Array.isArray(roles) || !roles.length) throw new Error('Aucun rôle à exporter.');
  const ids = roles.map(role => normalizeRoleId(role.id));
  if (ids.some(id => !isCustomerRoleId(id))) throw new Error('Un identifiant de rôle client est invalide.');
  if (new Set(ids).size !== ids.length) throw new Error('Deux rôles de l’export portent le même identifiant.');
  return `${XML_HEADER}${ASX_OPEN}${roles.map(roleItem).join('')}${ASX_CLOSE}`;
}
