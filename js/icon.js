/* ============================================================
   icon.js — the line icons, in one place.
   A 24-unit box and one path each, drawn with the text colour, so an icon
   is right in every theme and beside any label. An emoji is neither: it
   brings its own colours and looks different on every phone.
   ============================================================ */

const Icon = (() => {
  const P = {
    /* the menu */
    home: 'M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z',
    book: 'M12 6c-2-1.500-5-2-8-1.500V18c3-.5 6 0 8 1.500 2-1.500 5-2 8-1.500V4.500C17 4 14 4.500 12 6zM12 6v13.500',
    mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6',
    cards: 'M8 4h11a1 1 0 0 1 1 1v10M4 9h11a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z',
    case: 'M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M4 8h16v11H4zM12 11v5M9.500 13.500h5',
    chat: 'M4 5h16v11H11l-4 4v-4H4z',
    people: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM3 20c0-4 3-6 6-6s6 2 6 6M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2 .8 3 2.700 3 5.500',
    user: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21c0-4 3-7 7-7s7 3 7 7',
    edit: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4',
    gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
    more: 'M4 7h16M4 12h16M4 17h16',
    /* everywhere else */
    search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16.200 16.200L21 21',
    check: 'M5 12.500l4.500 4.500L19 7.500',
    cross: 'M6 6l12 12M18 6L6 18',
    target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    flame: 'M12 3c1 4 5 5.500 5 10.500a5 5 0 0 1-10 0c0-2 1-3 2-4 .3 1.500 1 2 1.800 2.300C10.500 8.500 11 5.500 12 3z',
    help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.8.4-1 .9-1 1.700M12 16.800v.1',
    clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.500 2',
    calendar: 'M4 7a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 10.500h16M8.500 3.500v4M15.500 3.500v4',
    back: 'M19 12H5M11 6l-6 6 6 6',
    next: 'M5 12h14M13 6l6 6-6 6',
    chevron: 'M9 5.500l6.500 6.500L9 18.500',
    flag: 'M6 21V4M6 5h11l-2 4 2 4H6',
    note: 'M5 4h14v11l-5 5H5zM14 20v-5h5M8.500 9h7M8.500 12.500h4',
    warn: 'M12 4l9 16H3zM12 10v4.500M12 17.300v.1',
    strike: 'M4 12h16M8 8c.5-2.500 7-3 8 0M8 16c1 3 7.500 3 8-.5',
    bolt: 'M13 3L5 14h6l-1 7 8-11h-6z',
    bulb: 'M9 17.500c0-2.500-3-3.500-3-7.500a6 6 0 0 1 12 0c0 4-3 5-3 7.500zM10 21h4',
    list: 'M9 6h11M9 12h11M9 18h11M4.500 6h.1M4.500 12h.1M4.500 18h.1',
    pen: 'M4 20c5-1 4-6 8-6M12 14c-1-5 3-10 8-11-1 5-4 9-8 11z',
    repeat: 'M4 11a8 8 0 0 1 14-4.500L20 9M20 4v5h-5M20 13a8 8 0 0 1-14 4.500L4 15M4 20v-5h5',
    copy: 'M9 8h10a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM5 16H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
    dots: 'M12 5.500v.1M12 12v.1M12 18.500v.1',
    folder: 'M3.500 6.500a1 1 0 0 1 1-1H9l2 2.500h8.500a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z',
    archive: 'M4 5h16v4H4zM5.500 9v10h13V9M10 13h4',
    hide: 'M4 4l16 16M9.900 5.700A9 9 0 0 1 12 5.500c5 0 8 4 9 6.500a12 12 0 0 1-2.700 3.700M6.500 7.500A12 12 0 0 0 3 12c1 2.500 4 6.500 9 6.500a9 9 0 0 0 4-.9',
    table: 'M4 5h16v14H4zM4 10h16M4 14.500h16M10 10v9',
    plus: 'M12 5v14M5 12h14',
    up: 'M12 19V5M6 11l6-6 6 6',
    down: 'M12 5v14M6 13l6 6 6-6',
    trash: 'M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6.500 7l1 12a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1l1-12M10 11v5M14 11v5',
    download: 'M12 4v11M7 10.500l5 5 5-5M4 20h16',
    upload: 'M12 16V5M7 9.500l5-5 5 5M4 20h16',
    spark: 'M11 4l1.900 5.100L18 11l-5.100 1.900L11 18l-1.900-5.100L4 11l5.100-1.900zM18.500 15.500v5M16 18h5',
    cap: 'M12 5L2.500 9.500 12 14l9.500-4.500zM6.500 11.500V16c1.500 1.700 3.300 2.500 5.500 2.500s4-.8 5.500-2.500v-4.500M21.500 9.500V15',
    card: 'M4 6h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1zM3 10h18M6.500 14.500h4',
    screen: 'M4 5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 20h8M10.500 8l4 2.500-4 2.500z',
    star: 'M12 4l2.400 5 5.600.8-4 3.900 1 5.500-5-2.700-5 2.700 1-5.500-4-3.900 5.600-.8z'
  };
  const svg = (id, cls = 'ico') =>
    `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${P[id] || P.more}"/></svg>`;
  /* An icon on a tinted square: `tone` is violet, blue, green, orange or red. */
  const tile = (id, tone = 'violet', cls = '') => `<span class="ico-tile is-${tone} ${cls}">${svg(id)}</span>`;
  return { svg, tile, names: Object.keys(P) };
})();
