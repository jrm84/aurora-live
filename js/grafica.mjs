// Gráficas táctiles: al tocar o arrastrar se ve la hora y el valor de cada serie (como en aurorawebcams).
const hhmm = t => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const fmt = (v, d = 1) => v == null || isNaN(v) ? '—' : Number(v).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
const pasoBonito = (r, n) => { const p = r / n, m = 10 ** Math.floor(Math.log10(p)), f = p / m; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * m };
let nid = 0;

// Punto más cercano a t (lista ordenada por tiempo). Con barras: la barra que contiene t.
function cercano(pts, t, barras) {
  if (!pts.length) return null;
  let a = 0, b = pts.length - 1;
  while (b - a > 1) { const m = (a + b) >> 1; pts[m][0] <= t ? a = m : b = m }
  if (barras) return t >= pts[b][0] ? pts[b] : t >= pts[a][0] && t < pts[a][0] + barras ? pts[a] : null;
  return Math.abs(pts[a][0] - t) <= Math.abs(pts[b][0] - t) ? pts[a] : pts[b];
}

/* series: [{ pts:[[t,v]], nombre, un, dec, color, guion, sur (rojo por debajo de 0), barras (ms), colorDe(v), futuro (t) }]
   opciones: t0, t1, cero, umbral, ejes, min (suelo del eje, p. ej. 0 para Kp), ahora (línea vertical) */
export function grafica(svg, { series, t0, t1, cero, umbral, ejes = true, min, ahora }) {
  const caja = svg.parentElement;
  let tip = caja.querySelector('.tip'); if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; caja.appendChild(tip) }
  tip.hidden = true;
  const W = svg.clientWidth || 320, H = svg.clientHeight || 100;
  const pl = ejes ? 36 : 4, pr = 8, pt = 8, pb = ejes ? 20 : 4;
  series = series.map(s => ({ ...s, pts: s.pts.filter(p => p[1] != null && !isNaN(p[1]) && p[0] >= t0 - (s.barras || 0) && p[0] <= t1) }));
  const vals = series.flatMap(s => s.pts.map(p => p[1]));
  if (vals.length < 2) { svg.innerHTML = `<text x="8" y="${H / 2}" fill="#8f9cb7" font-size="12">Sin datos</text>`; svg.onpointerdown = svg.onpointermove = null; return }
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (cero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0) }
  if (umbral) { hi = Math.max(hi, umbral * 1.15); if (cero) lo = Math.min(lo, -umbral * 1.15) }
  if (hi - lo < 1) { hi += .5; lo -= .5 }
  const mg = (hi - lo) * .08; hi += mg; lo = min != null && lo >= min ? min : lo - mg;
  const X = t => pl + (W - pl - pr) * (t - t0) / (t1 - t0), Y = v => pt + (H - pt - pb) * (hi - v) / (hi - lo);
  const id = 'g' + (++nid);
  let g = '';
  // rejilla y ejes
  const py = pasoBonito(hi - lo, ejes ? 4 : 3);
  for (let v = Math.ceil(lo / py) * py; v <= hi; v += py) {
    g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="#ffffff${v === 0 ? '30' : '0d'}"/>`;
    if (ejes) g += `<text x="${pl - 5}" y="${Y(v) + 4}" fill="#8f9cb7" font-size="11" text-anchor="end">${fmt(v, py < 1 ? 1 : 0)}</text>`;
  }
  if (ejes) {
    const pasos = [10, 15, 30, 60, 120, 180, 360, 720, 1440].map(m => m * 60e3), px = pasos.find(p => (t1 - t0) / p <= 5) || pasos[pasos.length - 1];
    for (let t = Math.ceil(t0 / px) * px; t <= t1; t += px) {
      g += `<line x1="${X(t)}" x2="${X(t)}" y1="${pt}" y2="${H - pb}" stroke="#ffffff0a"/><text x="${X(t)}" y="${H - 5}" fill="#8f9cb7" font-size="11" text-anchor="middle">${px >= 86400e3 ? new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : hhmm(t)}</text>`;
    }
  }
  if (umbral) for (const u of cero ? [umbral, -umbral] : [umbral]) g += `<line x1="${pl}" x2="${W - pr}" y1="${Y(u)}" y2="${Y(u)}" stroke="#2bd48a66" stroke-dasharray="3 4"/>`;
  if (ahora) g += `<line x1="${X(ahora)}" x2="${X(ahora)}" y1="${pt}" y2="${H - pb}" stroke="#e8e35a88" stroke-dasharray="2 3"/><text x="${X(ahora) + 3}" y="${pt + 10}" fill="#e8e35a" font-size="10">ahora</text>`;
  // series
  const y0 = Y(Math.max(lo, Math.min(hi, 0)));
  g += `<clipPath id="${id}n"><rect x="0" y="${y0}" width="${W}" height="${H}"/></clipPath><clipPath id="${id}p"><rect x="0" y="0" width="${W}" height="${y0}"/></clipPath>`;
  series.forEach(s => {
    if (s.barras) {
      for (const [t, v] of s.pts) {
        const x1 = Math.max(pl, X(t) + 1), x2 = Math.min(W - pr, X(t + s.barras) - 1); if (x2 <= x1) continue;
        g += `<rect x="${x1}" y="${Y(v)}" width="${x2 - x1}" height="${Math.max(1, Y(min ?? 0) - Y(v))}" rx="2" fill="${s.colorDe ? s.colorDe(v) : s.color}" opacity="${s.futuro && t >= s.futuro ? .45 : .9}"/>`;
      }
      return;
    }
    let d = '', prev = null;
    for (const [t, v] of s.pts) { d += (prev == null || t - prev > 5 * 60e3 ? 'M' : 'L') + X(t).toFixed(1) + ',' + Y(v).toFixed(1); prev = t }
    const est = `fill="none" stroke-width="${s.guion ? 1.2 : 1.7}" stroke-linejoin="round" ${s.guion ? 'stroke-dasharray="3 3" opacity=".7"' : ''}`;
    if (s.sur) {
      const area = s.pts.length ? `M${X(s.pts[0][0])},${y0}` + d.replace(/M/g, 'L') + `L${X(s.pts[s.pts.length - 1][0])},${y0}Z` : '';
      g += `<path d="${area}" fill="#ff5a6e33" clip-path="url(#${id}n)"/>`;
      g += `<path d="${d}" stroke="${s.color}" ${est} clip-path="url(#${id}p)"/><path d="${d}" stroke="#ff6b7d" ${est} clip-path="url(#${id}n)"/>`;
    } else g += `<path d="${d}" stroke="${s.color}" ${est}/>`;
  });
  g += `<g class="cur" style="display:none"><line y1="${pt}" y2="${H - pb}" stroke="#ffffffaa" stroke-dasharray="3 3"/>${series.map(() => '<circle r="4" stroke="#070b16" stroke-width="2"/>').join('')}</g>`;
  svg.innerHTML = g;

  const cur = svg.querySelector('.cur'), lin = cur.querySelector('line'), cs = cur.querySelectorAll('circle');
  const mover = ev => {
    const r = svg.getBoundingClientRect(), x = Math.max(pl, Math.min(W - pr, ev.clientX - r.left)), t = t0 + (x - pl) / (W - pl - pr) * (t1 - t0);
    const filas = series.map(s => [s, cercano(s.pts, t, s.barras)]).filter(f => f[1]);
    if (!filas.length) return;
    const [s0, p0] = filas[0], tx = p0[0], cx = s0.barras ? X(tx + s0.barras / 2) : X(tx);
    cur.style.display = ''; lin.setAttribute('x1', cx); lin.setAttribute('x2', cx);
    cs.forEach((c, i) => { const f = filas.find(f => f[0] === series[i]); if (!f || f[0].barras) { c.style.display = 'none'; return }
      c.style.display = ''; c.setAttribute('cx', X(f[1][0])); c.setAttribute('cy', Y(f[1][1])); c.setAttribute('fill', f[0].sur && f[1][1] < 0 ? '#ff6b7d' : f[0].color) });
    tip.innerHTML = `<b>${hhmm(tx)}${s0.barras ? '–' + hhmm(tx + s0.barras) : ''}${s0.futuro && tx >= s0.futuro ? ' · previsión' : ''}</b>` +
      filas.map(([s, p]) => `<span><i style="background:${s.sur && p[1] < 0 ? '#ff6b7d' : s.colorDe ? s.colorDe(p[1]) : s.color}"></i>${s.nombre} <b>${fmt(p[1], s.dec)}</b> ${s.un || ''}</span>`).join('');
    tip.hidden = false;
    const tw = tip.offsetWidth, izq = cx + 10 + tw > W ? cx - 10 - tw : cx + 10;
    tip.style.left = Math.max(0, izq) + 'px';
  };
  svg.onpointerdown = mover; svg.onpointermove = mover;
  svg.onpointerleave = e => { if (e.pointerType === 'mouse') { cur.style.display = 'none'; tip.hidden = true } };
}
