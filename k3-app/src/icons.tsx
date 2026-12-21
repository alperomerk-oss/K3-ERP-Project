// Minimal stroke icons (24×24), currentColor.
const P: Record<string, string> = {
  home: 'M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10',
  teklif: 'M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6',
  siparis: 'M4 7h16M4 12h16M4 17h10M18 15l2 2 4-4',
  malkabul: 'M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8',
  lot: 'M4 6h16v4H4zM6 10v9h12v-9M10 14h4',
  iz: 'M5 5h4v4H5zM15 15h4v4h-4zM7 9v4a2 2 0 002 2h6M15 5h4v4h-4zM9 7h6',
  rapor: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  uretim: 'M3 20h18M5 20V9l5 3V9l5 3V5h4v15',
  kalite: 'M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6zM9 12l2 2 4-4',
  sevk: 'M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z',
  makine: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
  fqc: 'M9 4h6v3H9zM7 5H5v16h14V5h-2M9 13l2 2 4-4',
  fai: 'M4 4h10l6 6v10H4zM14 4v6h6M8 14h2M8 17h2M13 14h3M13 17h3',
  capa: 'M4 12a8 8 0 0114-5.3M20 12a8 8 0 01-14 5.3M18 3v4h-4M6 21v-4h4M10 12l2 2 3-3',
  scar: 'M3 21V8l6-4v5l6-4v5l6-3v14zM7 17h2M11 17h2M15 17h2',
  operator: 'M12 3a4 4 0 100 8 4 4 0 000-8zM4 21v-1a6 6 0 0112 0v1M17 11l2 2 4-4',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6L6 18',
  chevron: 'M15 6l-6 6 6 6',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  lock: 'M7 11V8a5 5 0 0110 0v3M5 11h14v10H5z',
};
export function Icon({ name, size = 20 }: { name: keyof typeof P | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={P[name] ?? ''} />
    </svg>
  );
}
