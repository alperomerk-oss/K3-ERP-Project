// Creates tables, columns and lookups from schema.js in the K3Izlenebilirlik solution. Idempotent: skips what exists.
const { api } = require('./dv');
const schema = require(process.env.SCHEMA || './schema');
const P = 'k3_', SOL = { 'MSCRM.SolutionUniqueName': 'K3Izlenebilirlik' };
const L = t => ({ '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: t, LanguageCode: LANG }] });
let LANG = 1033;
const req = r => ({ Value: r ? 'ApplicationRequired' : 'None', CanBeChanged: true });
const sn = s => P + s.toLowerCase();

function attr([suf, disp, type, o = {}]) {
  const base = { SchemaName: sn(suf), DisplayName: L(disp), RequiredLevel: req(o.req), IsAuditEnabled: { Value: true, CanBeChanged: true } };
  switch (type) {
    case 'text': return { '@odata.type': 'Microsoft.Dynamics.CRM.StringAttributeMetadata', ...base, MaxLength: o.max || 100, FormatName: { Value: 'Text' } };
    case 'memo': return { '@odata.type': 'Microsoft.Dynamics.CRM.MemoAttributeMetadata', ...base, MaxLength: o.max || 4000, Format: 'TextArea' };
    case 'int': return { '@odata.type': 'Microsoft.Dynamics.CRM.IntegerAttributeMetadata', ...base, MinValue: o.min ?? -2147483648, MaxValue: o.max ?? 2147483647, Format: 'None' };
    case 'dec': return { '@odata.type': 'Microsoft.Dynamics.CRM.DecimalAttributeMetadata', ...base, Precision: 3, MinValue: o.min ?? -100000000000, MaxValue: o.max ?? 100000000000 };
    case 'date': return { '@odata.type': 'Microsoft.Dynamics.CRM.DateTimeAttributeMetadata', ...base, Format: 'DateOnly', DateTimeBehavior: { Value: 'DateOnly' } };
    case 'datetime': return { '@odata.type': 'Microsoft.Dynamics.CRM.DateTimeAttributeMetadata', ...base, Format: 'DateAndTime', DateTimeBehavior: { Value: 'UserLocal' } };
    case 'file': return { '@odata.type': 'Microsoft.Dynamics.CRM.FileAttributeMetadata', ...base, MaxSizeInKB: o.maxKb || 32768 };
    case 'bool': return { '@odata.type': 'Microsoft.Dynamics.CRM.BooleanAttributeMetadata', ...base, DefaultValue: false,
      OptionSet: { '@odata.type': 'Microsoft.Dynamics.CRM.BooleanOptionSetMetadata', TrueOption: { Value: 1, Label: L('Evet') }, FalseOption: { Value: 0, Label: L('Hayır') } } };
    case 'choice': return { '@odata.type': 'Microsoft.Dynamics.CRM.PicklistAttributeMetadata', ...base,
      OptionSet: { '@odata.type': 'Microsoft.Dynamics.CRM.OptionSetMetadata', IsGlobal: false, OptionSetType: 'Picklist', Options: o.options.map(([v, l]) => ({ Value: v, Label: L(l) })) } };
  }
  throw new Error('type ' + type);
}

async function exists(path) { try { await api('GET', path); return true; } catch (e) { if (/-> 404/.test(e.message)) return false; throw e; } }

(async () => {
  LANG = (await api('GET', 'organizations?$select=languagecode')).value[0].languagecode;
  console.log('Base language', LANG);
  // 1) tables
  for (const t of schema) {
    const ln = P + t.name;
    if (await exists(`EntityDefinitions(LogicalName='${ln}')?$select=LogicalName`)) { console.log('= table', ln); continue; }
    const [psuf, pdisp, pmax, auto] = t.primary;
    const prim = { '@odata.type': 'Microsoft.Dynamics.CRM.StringAttributeMetadata', SchemaName: sn(psuf), IsPrimaryName: true, DisplayName: L(pdisp),
      RequiredLevel: req(true), MaxLength: pmax, FormatName: { Value: 'Text' }, IsAuditEnabled: { Value: true, CanBeChanged: true } };
    if (auto) { prim.AutoNumberFormat = auto; prim.RequiredLevel = req(false); }
    await api('POST', 'EntityDefinitions', {
      '@odata.type': 'Microsoft.Dynamics.CRM.EntityMetadata', SchemaName: ln, DisplayName: L(t.display), DisplayCollectionName: L(t.plural),
      Description: L(t.display), OwnershipType: 'UserOwned', IsActivity: false, HasActivities: false, HasNotes: true,
      IsAuditEnabled: { Value: true, CanBeChanged: true }, PrimaryNameAttribute: sn(psuf), Attributes: [prim],
    }, SOL);
    console.log('+ table', ln);
  }
  // 2) columns
  for (const t of schema) {
    const ln = P + t.name;
    const have = new Set((await api('GET', `EntityDefinitions(LogicalName='${ln}')/Attributes?$select=LogicalName`)).value.map(a => a.LogicalName));
    for (const c of t.cols.filter(c => c[2] !== 'lookup')) {
      if (have.has(sn(c[0]))) continue;
      await api('POST', `EntityDefinitions(LogicalName='${ln}')/Attributes`, attr(c), SOL);
      console.log('+ col', ln, sn(c[0]));
    }
  }
  // 3) lookups
  for (const t of schema) {
    const ln = P + t.name;
    const have = new Set((await api('GET', `EntityDefinitions(LogicalName='${ln}')/Attributes?$select=LogicalName`)).value.map(a => a.LogicalName));
    for (const [suf, disp, , o] of schema.flatMap ? t.cols.filter(c => c[2] === 'lookup') : []) {
      if (have.has(sn(suf))) continue;
      const target = P + o.target;
      await api('POST', 'RelationshipDefinitions', {
        '@odata.type': 'Microsoft.Dynamics.CRM.OneToManyRelationshipMetadata',
        SchemaName: `${P}${o.target}_${t.name}_${suf.toLowerCase()}`, ReferencedEntity: target, ReferencingEntity: ln,
        CascadeConfiguration: { Assign: 'NoCascade', Delete: 'Restrict', Merge: 'NoCascade', Reparent: 'NoCascade', Share: 'NoCascade', Unshare: 'NoCascade' },
        Lookup: { '@odata.type': 'Microsoft.Dynamics.CRM.LookupAttributeMetadata', SchemaName: sn(suf), DisplayName: L(disp), RequiredLevel: req(o.req) },
      }, SOL);
      console.log('+ lookup', ln, sn(suf), '->', target);
    }
  }
  console.log('DONE');
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
