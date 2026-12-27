// TCMB bultenini (XML) uygulamanin okuyacagi sade JSON'a cevirir. Yalniz 1 birimlik EUR ve USD satirlari alinir.
public class Script : ScriptBase
{
    public override async Task<HttpResponseMessage> ExecuteAsync()
    {
        var yanit = await this.Context.SendAsync(this.Context.Request, this.CancellationToken).ConfigureAwait(false);
        if (!yanit.IsSuccessStatusCode) return yanit;
        var xml = Encoding.UTF8.GetString(await yanit.Content.ReadAsByteArrayAsync().ConfigureAwait(false)).TrimStart('\uFEFF');
        var kok = XDocument.Parse(xml).Root;
        var kur = new Func<string, string, double>((kod, alan) =>
        {
            var c = kok.Elements("Currency").First(x => (string)x.Attribute("Kod") == kod);
            return double.Parse(c.Element(alan).Value, System.Globalization.CultureInfo.InvariantCulture) / double.Parse(c.Element("Unit").Value, System.Globalization.CultureInfo.InvariantCulture);
        });
        var g = ((string)kok.Attribute("Tarih")).Split('.');
        var o = new JObject
        {
            ["tarih"] = g[2] + "-" + g[1] + "-" + g[0],
            ["bulten"] = (string)kok.Attribute("Bulten_No"),
            ["eurAlis"] = kur("EUR", "ForexBuying"), ["eurSatis"] = kur("EUR", "ForexSelling"),
            ["usdAlis"] = kur("USD", "ForexBuying"), ["usdSatis"] = kur("USD", "ForexSelling")
        };
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = CreateJsonContent(o.ToString()) };
    }
}
