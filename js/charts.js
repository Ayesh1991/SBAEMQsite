/* ============================================================
   charts.js — hand-rolled charts (no chart library). Redrawn v156.

   ONE KIND OF CHART PER QUESTION
     timeline   am I getting better       every result, and the average of the last five
     spread     where do my scores sit    how many results in each band of marks
     calendar   am I practising           one square a day
     ring       one number out of 100

   WHAT THEY SHARE
     Colours are the stylesheet's tokens, so a chart follows the theme.
     One series, one hue: marks are the accent, whatever their value. Pass
     and not-yet are told by the pass line and in words, not by painting
     half the page red. No number is printed on every mark; the number is
     one touch away, on the mark, by mouse, finger or arrow keys. Every
     timeline and spread has the same figures as a table.

     They are drawn at the width they have and drawn again when it changes.
     A viewBox that stretches makes 11px text 6px on a phone.
   ============================================================ */

const Charts = (() => {
  const INK = {
    primary: 'var(--ink)', muted: 'var(--ink-3)',
    grid: 'rgba(var(--edge-rgb), .12)', series: 'var(--teal)'
  };
  const svgNS = 'http://www.w3.org/2000/svg';
  function el(tag, attrs = {}, text) {
    const node = document.createElementNS(svgNS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text != null) node.textContent = String(text);
    return node;
  }
  function html(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  const day = (t, o) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString(undefined, o || { day: 'numeric', month: 'short' }); };
  const mean = a => a.reduce((n, x) => n + x, 0) / (a.length || 1);

  /* ---------------- what every chart sits in ----------------
     The plot, a tooltip, a line of controls, and the table behind it.
     `draw(plot, width)` returns the marks it drew, each with where it is and
     what to say; the pointer and the arrow keys then work the same way on
     every chart, and none of them has to remember to. */
  function frame(host, { label, controls, table, draw, key }) {
    host.replaceChildren(); host.classList.add('cx');
    const bar = html('div', 'cx-bar'), plot = html('div', 'cx-plot'), tip = html('div', 'cx-tip');
    tip.hidden = true;
    plot.tabIndex = 0; plot.setAttribute('role', 'group');
    plot.setAttribute('aria-label', label + '. Use the arrow keys to read each one.');
    const live = html('p', 'cx-live'); live.setAttribute('aria-live', 'polite');
    if (controls) bar.append(controls);
    let asTable = null;
    if (table) {
      const b = html('button', 'cx-swap'); b.type = 'button';
      const face = on => { b.innerHTML = Icon.svg(on ? 'target' : 'table'); b.append(html('span', '', on ? 'Show chart' : 'Show table')); b.setAttribute('aria-pressed', on); };
      face(false);
      b.addEventListener('click', () => {
        const on = !asTable;
        if (on) { asTable = html('div', 'table-scroll cx-table'); asTable.append(tableOf(table())); plot.after(asTable); }
        else { asTable.remove(); asTable = null; }
        plot.hidden = on; if (keyRow) keyRow.hidden = on; face(on); if (!on) paint();
      });
      bar.append(b);
    }
    const keyRow = key ? html('p', 'cx-key') : null;
    if (keyRow) key.forEach(([cls, words]) => { const s = html('span'); s.append(html('i', cls), words); keyRow.append(s); });
    host.append(...[bar.childNodes.length ? bar : null, plot, keyRow, live].filter(Boolean));

    let marks = [], at = -1, width = 0;
    const cross = () => plot.querySelectorAll('.cx-on').forEach(n => n.classList.remove('cx-on'));
    function hide() { at = -1; tip.hidden = true; cross(); plot.querySelector('.cx-cross')?.setAttribute('visibility', 'hidden'); }
    function show(i, speak) {
      const m = marks[i]; if (!m) return hide();
      at = i; cross(); m.node?.classList.add('cx-on');
      const line = plot.querySelector('.cx-cross');
      if (line) { line.setAttribute('x1', m.x); line.setAttribute('x2', m.x); line.setAttribute('visibility', 'visible'); }
      tip.replaceChildren(html('strong', '', m.big), ...m.lines.map(t => html('span', '', t)));
      tip.hidden = false;
      const w = tip.offsetWidth, h = tip.offsetHeight;
      tip.style.left = Math.max(0, Math.min(m.x - w / 2, width - w)) + 'px';
      tip.style.top = (m.y - h - 14 < 0 ? m.y + 16 : m.y - h - 14) + 'px';
      if (speak) live.textContent = [m.big, ...m.lines].join(', ');
    }
    const nearest = e => {
      const r = plot.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      let best = -1, d = Infinity;
      marks.forEach((m, i) => { const q = Math.abs(m.x - x) + (m.twoWay ? Math.abs(m.y - y) : 0); if (q < d) { d = q; best = i; } });
      return best;
    };
    plot.addEventListener('pointermove', e => show(nearest(e)));
    plot.addEventListener('pointerdown', e => show(nearest(e)));
    plot.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
    plot.addEventListener('blur', hide);
    plot.addEventListener('click', e => { const m = marks[nearest(e)]; if (m?.href && e.pointerType === 'mouse') location.hash = m.href; });
    plot.addEventListener('keydown', e => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (step) { e.preventDefault(); show(at < 0 ? marks.length - 1 : Math.max(0, Math.min(marks.length - 1, at + step)), true); }
      else if (e.key === 'Enter' && marks[at]?.href) location.hash = marks[at].href;
      else if (e.key === 'Escape') hide();
    });
    function paint() {
      if (!plot.isConnected || plot.hidden) return;
      width = Math.floor(plot.clientWidth); if (width < 40) return;
      plot.replaceChildren(); marks = draw(plot, width) || []; plot.append(tip); hide();
    }
    paint();
    /* A card that is animated in, or opened later, has no width yet. */
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (Math.floor(plot.clientWidth) !== width) paint(); }).observe(plot);
    return { paint };
  }
  function tableOf({ head, rows }) {
    const t = html('table', 'table'), h = html('tr'), b = html('tbody');
    head.forEach((x, i) => h.append(html('th', i ? 'num' : '', x)));
    rows.forEach(r => { const tr = html('tr'); r.forEach((x, i) => tr.append(html('td', i ? 'num' : '', x))); b.append(tr); });
    const th = html('thead'); th.append(h); t.append(th, b); return t;
  }
  const svgOf = (w, h, label) => el('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}`, class: 'cx-svg', role: 'img', 'aria-label': label });

  /* ---------------- timeline ----------------
     points: [{date, percent, title, note, href}], oldest first.
     Few results: the line joins them. Six or more: the results become dots
     and the line is the average of the last five, because a hundred and
     thirty-nine stations joined up is a scribble and the question was
     whether they are rising. */
  function timeline(host, points, opts = {}) {
    if (!host) return;
    const pass = opts.pass ?? 70, noun = opts.noun || 'set';
    if (points.length < 2) { host.replaceChildren(html('p', 'chart-empty', opts.empty || 'Finish two sets and your scores appear here.')); return; }
    const avg = points.map((_, i) => mean(points.slice(Math.max(0, i - 4), i + 1).map(p => p.percent)));
    const smooth = points.length >= 6;
    const spans = [10, 30, 100].filter(n => n < points.length);
    let take = points.length > 45 ? 30 : points.length, api = null, controls = null;
    if (spans.length) {
      controls = html('div', 'cx-seg'); controls.setAttribute('role', 'group'); controls.setAttribute('aria-label', 'How many to show');
      [...spans, points.length].forEach(n => {
        const b = html('button', '', n === points.length ? 'All' : 'Last ' + n); b.type = 'button';
        b.setAttribute('aria-pressed', n === take);
        b.addEventListener('click', () => { take = n; controls.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); api.paint(); });
        controls.append(b);
      });
    }
    api = frame(host, {
      label: `${points.length} ${noun} scores, oldest to newest. The newest is ${points.at(-1).percent}%`, controls,
      key: smooth ? [['is-dot', `One ${noun}`], ['is-line', 'Average of the last 5']] : null,
      table: () => ({ head: [noun[0].toUpperCase() + noun.slice(1), 'Date', 'Score', ...(smooth ? ['Average of 5'] : [])],
        rows: points.map((p, i) => [p.title || noun, day(p.date), p.percent + '%', ...(smooth ? [Math.round(avg[i]) + '%'] : [])]).reverse() }),
      draw(plot, W) {
        const from = points.length - take, list = points.slice(from), mid = avg.slice(from);
        const H = W < 480 ? 210 : 250, L = 34, R = 62, T = 14, B = 28, iw = W - L - R, ih = H - T - B;
        const x = i => L + (list.length < 2 ? iw / 2 : i / (list.length - 1) * iw), y = v => T + ih - v / 100 * ih;
        const svg = svgOf(W, H, `${list.length} ${noun} scores`);
        const id = 'cx' + Math.random().toString(36).slice(2, 8);
        const defs = el('defs'), g = el('linearGradient', { id, x1: 0, y1: 0, x2: 0, y2: 1 });
        g.append(el('stop', { offset: 0, class: 'cx-w1' }), el('stop', { offset: 1, class: 'cx-w2' })); defs.append(g); svg.append(defs);
        [0, 25, 50, 75, 100].forEach(v => {
          svg.append(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v ? 'cx-grid' : 'cx-base' }));
          svg.append(el('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'cx-ax' }, v));
        });
        const line = smooth ? mid : list.map(p => p.percent);
        const d = line.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
        svg.append(el('path', { d: `${d}L${x(list.length - 1)},${y(0)}L${x(0)},${y(0)}Z`, fill: `url(#${id})` }));
        svg.append(el('line', { x1: L, x2: W - R, y1: y(pass), y2: y(pass), class: 'cx-pass' }));
        svg.append(el('line', { x1: 0, x2: 0, y1: T, y2: H - B, class: 'cx-cross', visibility: 'hidden' }));
        const small = list.length > 60;
        const dots = list.map((p, i) => el('circle', { cx: x(i), cy: y(p.percent), r: small ? 2.5 : 4, class: 'cx-dot' + (smooth ? ' is-soft' : '') }));
        if (smooth) svg.append(...dots);
        svg.append(el('path', { d, class: 'cx-line' }));
        if (!smooth) svg.append(...dots);
        const n = list.length - 1, end = line[n];
        svg.append(el('circle', { cx: x(n), cy: y(end), r: 5, class: 'cx-end' }));
        /* The two names in the right margin, kept apart when the average has
           arrived at the pass mark. */
        const py = y(pass), near = Math.abs(y(end) - py) < 17;
        svg.append(el('text', { x: W - R + 9, y: (near ? py + (end >= pass ? 13 : -9) : py) + 4, class: 'cx-ax' }, `Pass ${pass}%`));
        svg.append(el('text', { x: W - R + 9, y: (near ? py + (end >= pass ? -7 : 10) : y(end)) + 5, class: 'cx-now' }, Math.round(end) + '%'));
        const ticks = Math.min(list.length, Math.max(2, Math.floor(iw / 110))); let said = '';
        for (let k = 0; k < ticks; k++) {
          const i = Math.round(k / (ticks - 1 || 1) * n), t = day(list[i].date);
          if (t && t !== said) svg.append(el('text', { x: x(i), y: H - 8, 'text-anchor': k === 0 ? 'start' : k === ticks - 1 ? 'end' : 'middle', class: 'cx-ax' }, t));
          said = t;
        }
        plot.append(svg);
        return list.map((p, i) => ({ x: x(i), y: y(p.percent), node: dots[i], href: p.href, big: p.percent + '%',
          lines: [p.title || '', [p.note, day(p.date, { day: 'numeric', month: 'short', year: 'numeric' })].filter(Boolean).join(', '),
            p.percent >= pass ? 'At or above the pass mark' : `${pass - p.percent} below the pass mark`,
            ...(smooth ? [`Average of the last 5: ${Math.round(mid[i])}%`] : [])].filter(Boolean) }));
      }
    });
  }

  /* ---------------- spread ----------------
     How many results fall in each band. Bands of five marks once there are
     enough to fill them, ten before that. Bars at or above the pass mark
     are the accent; the rest recede. */
  function spread(host, values, opts = {}) {
    if (!host || !values.length) return;
    const pass = opts.pass ?? 70, noun = opts.noun || 'set', size = values.length >= 40 ? 5 : 10;
    const bins = Array.from({ length: 100 / size }, (_, i) => ({ lo: i * size, hi: i === 100 / size - 1 ? 100 : i * size + size - 1, n: 0 }));
    values.forEach(v => { bins[Math.min(bins.length - 1, Math.max(0, Math.floor(v / size)))].n++; });
    const max = Math.max(...bins.map(b => b.n)), many = n => `${n} ${noun}${n === 1 ? '' : 's'}`;
    frame(host, {
      label: `How ${values.length} ${noun} scores are spread`,
      key: [['is-bar', `At or above ${pass}%`], ['is-bar is-off', `Below ${pass}%`]],
      table: () => ({ head: ['Marks', noun[0].toUpperCase() + noun.slice(1) + 's'], rows: bins.filter(b => b.n).reverse().map(b => [`${b.lo} to ${b.hi}%`, b.n]) }),
      draw(plot, W) {
        const H = W < 480 ? 210 : 250, L = 34, R = 10, T = 26, B = 28, iw = W - L - R, ih = H - T - B, slot = iw / bins.length;
        const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].find(s => max / s <= 4) || Math.ceil(max / 4), top = Math.ceil(max / step) * step;
        const y = v => T + ih - v / top * ih, svg = svgOf(W, H, 'Scores by band');
        for (let v = 0; v <= top; v += step) {
          svg.append(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v ? 'cx-grid' : 'cx-base' }));
          svg.append(el('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'cx-ax' }, v));
        }
        const w = Math.min(24, slot - 3);
        const marks = bins.map((b, i) => {
          const cx = L + slot * (i + .5), h = b.n / top * ih, r = Math.min(4, h, w / 2), x0 = cx - w / 2, y0 = y(b.n);
          const node = el('path', { class: 'cx-col' + (b.lo >= pass ? '' : ' is-off'),
            d: b.n ? `M${x0},${y(0)}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + w - r}Q${x0 + w},${y0} ${x0 + w},${y0 + r}V${y(0)}Z` : '' });
          svg.append(node);
          return b.n ? { x: cx, y: y0, node, big: many(b.n), lines: [`Scored ${b.lo} to ${b.hi}%`, `${Math.round(b.n / values.length * 100)}% of them all`] } : null;
        });
        [0, 20, 40, 60, 80, 100].forEach(v => svg.append(el('text', { x: L + v / 100 * iw, y: H - 8, 'text-anchor': v === 100 ? 'end' : v ? 'middle' : 'start', class: 'cx-ax' }, v + '%')));
        const px = L + pass / 100 * iw;
        svg.append(el('line', { x1: px, x2: px, y1: T - 8, y2: y(0), class: 'cx-pass' }));
        svg.append(el('text', { x: px, y: T - 13, 'text-anchor': 'middle', class: 'cx-ax' }, `Pass ${pass}%`));
        plot.append(svg);
        return marks.filter(Boolean);
      }
    });
  }

  /* ---------------- calendar ----------------
     days: Map 'YYYY-MM-DD' (local) → [what was done]. One square a day, a
     column a week, as many weeks as fit. One hue, deeper for more. */
  const keyOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  function calendar(host, days) {
    if (!host) return;
    const level = n => !n ? 0 : n < 2 ? 1 : n < 4 ? 2 : n < 7 ? 3 : 4;
    frame(host, {
      label: 'Days practised', key: null,
      draw(plot, W) {
        const L = 34, T = 20, weeks = Math.max(8, Math.min(53, Math.floor((W - L) / 15))), step = Math.min(21, (W - L) / weeks), cell = step - 3;
        const today = new Date(); today.setHours(12, 0, 0, 0);
        const start = new Date(today); start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - (weeks - 1) * 7);
        const svg = svgOf(W, T + step * 7, 'Practice calendar'), marks = [];
        ['Mon', '', 'Wed', '', 'Fri', '', ''].forEach((t, i) => t && svg.append(el('text', { x: 0, y: T + step * i + cell * .8, class: 'cx-ax' }, t)));
        let month = -1, lastX = -99;
        for (let i = 0; i < weeks * 7; i++) {
          const d = new Date(start); d.setDate(start.getDate() + i); if (d > today) break;
          const c = Math.floor(i / 7), r = i % 7, x = L + c * step, y = T + r * step, done = days.get(keyOf(d)) || [];
          if (r === 0 && d.getMonth() !== month) {
            month = d.getMonth();
            if (x - lastX > 34 && x < W - 26) { svg.append(el('text', { x, y: 11, class: 'cx-ax' }, d.toLocaleDateString(undefined, { month: 'short' }))); lastX = x; }
          }
          const node = el('rect', { x, y, width: cell, height: cell, rx: 3.5, class: 'cx-day is-' + level(done.length) });
          svg.append(node);
          const by = {}; done.forEach(k => { by[k] = (by[k] || 0) + 1; });
          marks.push({ x: x + cell / 2, y: y + cell / 2, twoWay: true, node,
            big: done.length ? Object.entries(by).map(([k, n]) => `${n} ${k}${n === 1 ? '' : 's'}`).join(', ') : 'No practice',
            lines: [day(d, { weekday: 'long', day: 'numeric', month: 'long' })] });
        }
        plot.append(svg);
        return marks;
      }
    });
    const k = html('p', 'cx-key cx-less'); k.append('Less');
    for (let i = 0; i < 5; i++) k.append(html('i', 'cx-day is-' + i));
    k.append('More'); host.append(k);
  }

  /* ---------------- ring ---------------- */

  /** A single-value donut: percent in centre, arc in the accent. */
  function ring(container, percent, caption) {
    container.innerHTML = '';
    const size = 132, r = 54, c = 2 * Math.PI * r;
    const svg = el('svg', { viewBox: `0 0 ${size} ${size}`, class: 'ring-svg', role: 'img',
      'aria-label': `${caption}: ${percent === null ? 'no data yet' : percent + ' percent'}` });
    svg.append(el('circle', { cx: size / 2, cy: size / 2, r, fill: 'none', stroke: INK.grid, 'stroke-width': 10 }));
    if (percent !== null) svg.append(el('circle', { cx: size / 2, cy: size / 2, r, fill: 'none',
      stroke: INK.series, 'stroke-width': 10, 'stroke-linecap': 'round', 'stroke-dasharray': `${(percent / 100) * c} ${c}`,
      transform: `rotate(-90 ${size / 2} ${size / 2})`, class: 'ring-arc' }));
    svg.append(el('text', { x: size / 2, y: size / 2 + 2, 'text-anchor': 'middle', fill: INK.primary, 'font-size': 26, 'font-weight': 700 }, percent === null ? '—' : percent + '%'));
    svg.append(el('text', { x: size / 2, y: size / 2 + 22, 'text-anchor': 'middle', fill: INK.muted, 'font-size': 12 }, caption));
    container.append(svg);
  }

  return { timeline, spread, calendar, ring, dayKey: t => keyOf(new Date(t)) };
})();
