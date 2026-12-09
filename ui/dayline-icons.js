const icons = {
 cake:'<path d="M3 21h18M5 21v-8a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v8M5 16c2 0 2-2 4-2s2 2 3 2 2-2 4-2 2 2 3 2M8 11V8m4 3V7m4 4V8M8 5h.01M12 4h.01M16 5h.01"/>',
 shieldCheck:'<path d="M12 22c4-2 8-5 8-10V5l-8-3-8 3v7c0 5 4 8 8 10Z"/><path d="m9 12 2 2 4-4"/>',
 notebookPen:'<path d="M11 20H5V3h13v7M3 7h4M3 11h4M3 15h4m6 5 1-4 5-5 3 3-5 5-4 1Z"/>',
 minus:'<path d="M5 12h14"/>',
 assistant:'<path d="M12 2v5m-2.5-2.5h5M6 8v8m-4-4h8m7-4 1.4 4.6L23 14l-4.6 1.4L17 20l-1.4-4.6L11 14l4.6-1.4z"/>',
 refresh:'<path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 8a7 7 0 0 1 12-2l2 3M4 15l2 3a7 7 0 0 0 12-2"/>',
 phone:'<path d="M7 3H4a1 1 0 0 0-1 1 17 17 0 0 0 17 17 1 1 0 0 0 1-1v-3l-5-2-2 2a13 13 0 0 1-7-7l2-2z"/>',
 pulse:'<path d="M4 20v-5m5 5V9m5 11v-8m5 8V4"/>',
 target:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="m12 12 8-8"/>',
 action:'<path d="m13 2-9 12h7l-1 8 10-12h-7z"/>',
 logo:'<path d="M3 16h18M5 13a7 7 0 0 1 14 0M7 20h10M12 2v2M3 7l2 1M19 8l2-1"/>',
 dashboard:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
 customers:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M17 14a5 5 0 0 1 4 5"/>',
 consultations:'<path d="M4 4h16v12H9l-5 4zM8 8h8m-8 4h5"/>',events:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v5m10-5v5M3 11h18m-14 4h3"/>',
 tasks:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m7.5 12 3 3 6-7"/>',
 drafts:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
 settings:'<path d="M3 6h8m4 0h6M3 12h3m4 0h11M3 18h11m4 0h3"/><circle cx="13" cy="6" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="18" r="2"/>',
 briefings:'<path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',menu:'<path d="M3 6h18M3 12h18M3 18h18"/>',next:'<path d="m9 5 7 7-7 7"/>',prev:'<path d="m15 5-7 7 7 7"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',check:'<path d="m4 12 5 5L20 6"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V3H4v13h2"/>',book:'<path d="M3 5c3-1 6-1 9 1 3-2 6-2 9-1v14c-3-1-6-1-9 1-3-2-6-2-9-1zM12 6v14"/>',logout:'<path d="M10 4H4v16h6m3-12 4 4-4 4m-5-4h12"/>',bell:'<path d="M5 17h14l-2-4V9a5 5 0 0 0-10 0v4zm5 3h4"/>',edit:'<path d="m4 16 11-11 4 4L8 20H4zm9-9 4 4"/>'
};
icons.radar='<path d="M20.2 15.8a9 9 0 1 1-12-12M16 16a5.7 5.7 0 1 1-5.4-9.5M12 12l8-8"/><circle cx="12" cy="12" r="1"/>';
icons.radarPlay='<path d="m8 5 12 7-12 7z"/>';
icons.radarAlert='<circle cx="12" cy="12" r="9"/><path d="M12 8v4m0 4h.01"/>';
icons.schedule=icons.events;
icons.visits='<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>';
export const I = name => '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24">'+(icons[name]||'')+'</svg>';
