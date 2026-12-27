// Dataverse Web API helper: device-code sign-in (user signs in themselves), token cache outside the project.
const msal = require('@azure/msal-node');
const fs = require('fs'), path = require('path'), os = require('os');
const ORG = process.env.DV_ORG || 'https://k3izlenebilirlikdev.crm12.dynamics.com';
const TENANT = '4e2527d3-519c-4af4-bb97-408111a2a219';
const CLIENT = '51f81489-12ee-4a9e-aaae-a2591f45987d'; // Microsoft's public Dataverse sample client
const CACHE = path.join(os.homedir(), 'AppData', 'Local', 'k3-dv-token-cache.json');
const plugin = {
  beforeCacheAccess: async c => { if (fs.existsSync(CACHE)) c.tokenCache.deserialize(fs.readFileSync(CACHE, 'utf8')); },
  afterCacheAccess: async c => { if (c.cacheHasChanged) fs.writeFileSync(CACHE, c.tokenCache.serialize()); },
};
const app = new msal.PublicClientApplication({ auth: { clientId: CLIENT, authority: `https://login.microsoftonline.com/${TENANT}` }, cache: { cachePlugin: plugin } });
const scopes = [`${ORG}/user_impersonation`];
async function token() {
  const accts = await app.getTokenCache().getAllAccounts();
  if (accts.length) { try { return (await app.acquireTokenSilent({ account: accts[0], scopes })).accessToken; } catch (e) {} }
  const r = await app.acquireTokenByDeviceCode({ scopes, deviceCodeCallback: d => console.log('DEVICE_CODE: ' + d.message) });
  return r.accessToken;
}
async function api(method, url, body, headers = {}) {
  const t = await token();
  const res = await fetch(`${ORG}/api/data/v9.2/${url}`, { method, headers: { Authorization: `Bearer ${t}`, 'OData-Version': '4.0', 'OData-MaxVersion': '4.0', Accept: 'application/json', 'Content-Type': 'application/json; charset=utf-8', ...headers }, body: body ? JSON.stringify(body) : undefined });
  const txt = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${txt.slice(0, 600)}`);
  return txt ? JSON.parse(txt) : { status: res.status, id: res.headers.get('OData-EntityId') };
}
module.exports = { api, token, ORG };
if (require.main === module) {
  (async () => {
    const who = await api('GET', 'WhoAmI');
    console.log('WhoAmI', who.UserId);
    const roles = await api('GET', `systemusers(${who.UserId})/systemuserroles_association?$select=name`);
    console.log('Roles:', roles.value.map(r => r.name).join(', ') || '(none direct)');
    const teams = await api('GET', `systemusers(${who.UserId})/teammembership_association?$select=name&$expand=teamroles_association($select=name)`);
    for (const t of teams.value) console.log('Team', t.name, '->', t.teamroles_association.map(r => r.name).join(', '));
  })().catch(e => { console.error('ERR', e.message); process.exit(1); });
}
