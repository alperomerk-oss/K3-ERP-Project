// Test helper: start+finish given steps of a work order (simulates the operator screen). Usage: node 07_test_ops.js IE_NO sira1,sira2
const { api } = require('./dv');
const [ieNo, siralar] = process.argv.slice(2);
(async () => {
  const ie = (await api('GET', `k3_isemris?$select=k3_isemriid&$filter=k3_iseno eq '${ieNo}'`)).value[0];
  const ops = (await api('GET', `k3_isemriops?$select=k3_isemriopid,k3_ad,k3_sira,k3_durum&$filter=_k3_isemri_value eq ${ie.k3_isemriid}`)).value;
  for (const s of siralar.split(',').map(Number)) {
    const o = ops.find(x => x.k3_sira === s * 10);
    const bas = new Date(Date.now() - 30 * 60000).toISOString(), bit = new Date().toISOString();
    await api('PATCH', `k3_isemriops(${o.k3_isemriopid})`, { k3_durum: 313000003, k3_baslangic: bas, k3_bitis: bit, k3_suredk: 30, k3_operator: 'TEST operatör' });
    console.log('done', s, o.k3_ad);
  }
})().catch(e => { console.error(e.message); process.exit(1); });
