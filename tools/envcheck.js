const msal = require('@azure/msal-node'); const fs = require('fs'), path = require('path'), os = require('os');
const CACHE = path.join(os.homedir(), 'AppData', 'Local', 'k3-dv-token-cache.json');
const app = new msal.PublicClientApplication({ auth: { clientId: '51f81489-12ee-4a9e-aaae-a2591f45987d', authority: 'https://login.microsoftonline.com/4e2527d3-519c-4af4-bb97-408111a2a219' },
  cache: { cachePlugin: { beforeCacheAccess: async c => c.tokenCache.deserialize(fs.readFileSync(CACHE, 'utf8')), afterCacheAccess: async c => { if (c.cacheHasChanged) fs.writeFileSync(CACHE, c.tokenCache.serialize()); } } } });
(async () => {
  const acct = (await app.getTokenCache().getAllAccounts())[0];
  for (const scope of ['https://api.bap.microsoft.com/.default', 'https://service.powerapps.com/.default']) {
    try {
      const t = (await app.acquireTokenSilent({ account: acct, scopes: [scope] })).accessToken;
      const r = await fetch('https://api.bap.microsoft.com/providers/Microsoft.BusinessAppPlatform/environments/24b1797e-445c-e579-9691-d2adba04bffe?api-version=2021-04-01&$expand=properties', { headers: { Authorization: 'Bearer ' + t } });
      const j = await r.json(); console.log(scope, r.status);
      const s = JSON.stringify(j); const m = s.match(/.{0,80}[Cc]ode[Aa]pp.{0,120}/g); console.log(m ? m.join('\n') : s.slice(0, 600)); return;
    } catch (e) { console.log(scope, 'ERR', e.errorCode || e.message.slice(0, 150)); }
  }
})();
