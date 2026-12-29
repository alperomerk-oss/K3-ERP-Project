// App shell: fixed left sidebar on desktop, slide-in drawer on phones. In-memory routing (no URL history in code apps).
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { getContext } from '@microsoft/power-apps/app';
import { MastersProvider, MsgProvider } from './ui';
import { Icon } from './icons';
import logo from './assets/k3-logo.png?inline';
import Home from './Home';
import Teklif from './Teklif';
import Siparisler from './Siparisler';
import MalKabul from './MalKabul';
import HmLotlar from './HmLotlar';
import Izlenebilirlik from './Izlenebilirlik';
import Rapor from './Rapor';
import IsEmirleri from './IsEmirleri';
import Uretim from './Uretim';
import Ncr from './Ncr';
import Fqc from './Fqc';
import Fai from './Fai';
import Capa from './Capa';
import Scar from './Scar';
import Sevkiyat from './Sevkiyat';
import Musteri from './Musteri';
import SatinAlma from './SatinAlma';
import OnayMatrisi from './OnayMatrisi';
import MalzemePlani from './MalzemePlani';
import Malzemeler from './Malzemeler';
import Operasyonlar from './Operasyonlar';
import Kaliplar from './Kaliplar';
import Bom from './Bom';

export type PageId = 'home' | 'teklif' | 'siparis' | 'malkabul' | 'lot' | 'iz' | 'rapor' | 'isemri' | 'uretim' | 'ncr' | 'fqc' | 'fai' | 'capa' | 'scar' | 'sevk' | 'musteri' | 'satinalma' | 'onaymatrisi' | 'malzeme' | 'bom' | 'plan' | 'operasyon' | 'kalip';
export type Route = { page: PageId; id?: string; q?: string };
const NavCtx = createContext<(r: Route) => void>(() => {});
export const useNav = () => useContext(NavCtx);

type Item = { id: PageId | string; label: string; icon: string; soon?: boolean };
export const MENU: { title?: string; items: Item[] }[] = [
  { items: [{ id: 'home', label: 'Ana sayfa', icon: 'home' }] },
  { title: 'Satış', items: [{ id: 'teklif', label: 'Teklifler', icon: 'teklif' }, { id: 'siparis', label: 'Siparişler', icon: 'siparis' }] },
  { title: 'Tedarik ve depo', items: [{ id: 'plan', label: 'Malzeme planı', icon: 'rapor' }, { id: 'satinalma', label: 'Satın alma (SAT / SA)', icon: 'siparis' }, { id: 'malkabul', label: 'Mal kabul', icon: 'malkabul' }, { id: 'lot', label: 'Hammadde lotları', icon: 'lot' }] },
  { title: 'Üretim', items: [{ id: 'bom', label: 'Malzeme listeleri (BOM)', icon: 'teklif' }, { id: 'isemri', label: 'İş emirleri', icon: 'uretim' }, { id: 'uretim', label: 'Operatör ekranı', icon: 'operator' }] },
  { title: 'Kalite', items: [{ id: 'ncr', label: 'Uygunsuzluk (NCR)', icon: 'kalite' }, { id: 'fqc', label: 'Final muayene (FQC)', icon: 'fqc' }, { id: 'fai', label: 'İlk parça (FAI)', icon: 'fai' }, { id: 'capa', label: 'CAPA / 8D', icon: 'capa' }, { id: 'scar', label: 'Tedarikçi SCAR', icon: 'scar' }] },
  { title: 'Lojistik', items: [{ id: 'sevk', label: 'Sevkiyat ve CoC', icon: 'sevk' }] },
  { title: 'İzleme ve raporlar', items: [{ id: 'iz', label: 'İzlenebilirlik', icon: 'iz' }, { id: 'rapor', label: 'KPI panosu', icon: 'rapor' }] },
  { title: 'Ana veri', items: [{ id: 'musteri', label: 'Müşteriler', icon: 'operator' }, { id: 'malzeme', label: 'Malzemeler', icon: 'lot' }, { id: 'operasyon', label: 'Operasyonlar', icon: 'uretim' }, { id: 'kalip', label: 'Kalıplar', icon: 'makine' }, { id: 'onaymatrisi', label: 'Onay matrisi', icon: 'kalite' }] },
  { title: 'Sıradaki modüller', items: [
    { id: 'makine', label: 'Makineler ve kalibrasyon', icon: 'makine', soon: true },
  ] },
];

function Page({ route }: { route: Route }) {
  switch (route.page) {
    case 'teklif': return <Teklif initialId={route.id} q={route.q} />;
    case 'musteri': return <Musteri initialId={route.id} q={route.q} />;
    case 'satinalma': return <SatinAlma initialId={route.id} q={route.q} />;
    case 'onaymatrisi': return <OnayMatrisi />;
    case 'malzeme': return <Malzemeler initialId={route.id} />;
    case 'operasyon': return <Operasyonlar />;
    case 'kalip': return <Kaliplar initialId={route.id} />;
    case 'plan': return <MalzemePlani initialId={route.id} />;
    case 'bom': return <Bom initialId={route.id} q={route.q} />;
    case 'siparis': return <Siparisler />;
    case 'malkabul': return <MalKabul initialId={route.id} />;
    case 'lot': return <HmLotlar />;
    case 'iz': return <Izlenebilirlik initialQuery={route.q} />;
    case 'rapor': return <Rapor />;
    case 'isemri': return <IsEmirleri initialId={route.id} />;
    case 'uretim': return <Uretim initialId={route.id} />;
    case 'ncr': return <Ncr initialId={route.id} q={route.q} />;
    case 'fqc': return <Fqc initialId={route.id} q={route.q} />;
    case 'fai': return <Fai initialId={route.id} q={route.q} />;
    case 'capa': return <Capa initialId={route.id} q={route.q} />;
    case 'scar': return <Scar initialId={route.id} q={route.q} />;
    case 'sevk': return <Sevkiyat initialId={route.id} q={route.q} />;
    default: return <Home />;
  }
}

export default function App() {
  const [route, setRoute] = useState<Route>({ page: 'home' });
  const [open, setOpen] = useState(false);
  const [n, setN] = useState(0); // remount counter so re-selecting a menu item resets the page
  const go = (r: Route) => { setRoute(r); setN(x => x + 1); setOpen(false); window.scrollTo(0, 0); };
  // deep link from e-mails: ...&page=teklif&id=<guid> (onay.ts appLink)
  useEffect(() => {
    getContext().then(c => {
      const q = c.app?.queryParams ?? {};
      if (q.page && MENU.some(g => g.items.some(i => i.id === q.page && !i.soon))) setRoute({ page: q.page as PageId, id: q.id || undefined, q: q.q || undefined });
    }).catch(() => undefined);
  }, []);
  const current = MENU.flatMap(g => g.items).find(i => i.id === route.page);
  return (
    <MsgProvider sayfa={n}>
      <NavCtx.Provider value={go}>
        <div className={`shell ${open ? 'drawer-open' : ''}`}>
          <aside className="sidebar" aria-label="Ana menü">
            <div className="side-brand">
              <span className="logo"><img src={logo} alt="K3 Teknoloji logosu" /></span>
              <div><b>K3 Teknoloji</b><small>ERP</small></div>
              <button className="icon-btn only-mobile" onClick={() => setOpen(false)} aria-label="Menüyü kapat"><Icon name="close" /></button>
            </div>
            <nav>
              {MENU.map((g, gi) => (
                <div key={gi} className="side-group">
                  {g.title && <div className="side-title">{g.title}</div>}
                  {g.items.map(i => (
                    <button key={i.id} className={`side-item ${route.page === i.id ? 'on' : ''}`} disabled={i.soon}
                      onClick={() => !i.soon && go({ page: i.id as PageId })} title={i.soon ? 'Sıradaki geliştirme' : undefined}>
                      <Icon name={i.icon} /><span>{i.label}</span>{i.soon && <em>yakında</em>}
                    </button>
                  ))}
                </div>
              ))}
            </nav>
            <div className="side-foot">AS9100 · Dataverse</div>
          </aside>
          <div className="scrim" onClick={() => setOpen(false)} />
          <div className="main-col">
            <header className="mobile-bar">
              <button className="icon-btn" onClick={() => setOpen(true)} aria-label="Menüyü aç"><Icon name="menu" /></button>
              <b>{current?.label ?? 'K3'}</b>
              <span className="logo sm"><img src={logo} alt="K3" /></span>
            </header>
            <MastersProvider>
              <main key={n}><Page route={route} /></main>
            </MastersProvider>
          </div>
        </div>
      </NavCtx.Provider>
    </MsgProvider>
  );
}

export function SoonCard({ title, children }: { title: string; children: ReactNode }) {
  return <div className="soon-card"><Icon name="lock" size={18} /><div><b>{title}</b><p>{children}</p></div></div>;
}
