// Creates the K3 publisher (prefix k3) and the K3Izlenebilirlik solution if missing.
const { api } = require('./dv');
(async () => {
  let pub = (await api('GET', "publishers?$select=publisherid,customizationprefix&$filter=uniquename eq 'K3Kompozit'")).value[0];
  if (!pub) {
    await api('POST', 'publishers', {
      uniquename: 'K3Kompozit', friendlyname: 'K3 Kompozit', customizationprefix: 'k3',
      customizationoptionvalueprefix: 31300, description: 'K3 izlenebilirlik sistemi yayıncısı',
    });
    pub = (await api('GET', "publishers?$select=publisherid&$filter=uniquename eq 'K3Kompozit'")).value[0];
    console.log('Publisher created', pub.publisherid);
  } else console.log('Publisher exists', pub.publisherid);
  let sol = (await api('GET', "solutions?$select=solutionid&$filter=uniquename eq 'K3Izlenebilirlik'")).value[0];
  if (!sol) {
    await api('POST', 'solutions', {
      uniquename: 'K3Izlenebilirlik', friendlyname: 'K3 İzlenebilirlik', version: '1.0.0.0',
      'publisherid@odata.bind': `/publishers(${pub.publisherid})`,
      description: 'RFQ → teklif → sipariş → ürün ID → satın alma → mal kabul → HM lotu → iş emri → kalite → sevkiyat',
    });
    console.log('Solution created');
  } else console.log('Solution exists', sol.solutionid);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
