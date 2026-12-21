// Modelo de aurora compartido por la web y por la tarea de avisos (GitHub Actions).
// Calibrado con el proyecto de estadísticas (webcams de Laponia + magnetómetro ABK, nov-dic 2026).
// Todo en funciones puras: recibe datos, devuelve números. Sin DOM ni red.

export const ABISKO = { lat: 68.35, lng: 18.83 };

// Ajustes que se pueden tocar sin cambiar la lógica.
export const CONFIG = {
  // Minutos desde que el satélite (L1) mide un dato hasta que la aurora responde, según la velocidad.
  // Medido en nuestras pasadas: <400 km/s ~2h20, 400-500 ~2h, >500 ~1h30.
  retraso: v => (v == null ? 120 : v < 400 ? 140 : v < 500 ? 120 : 90),
  nTEncima: 50,        // |dx| del magnetómetro de Abisko a partir del que las cámaras ya ven aurora
  nTFuerte: 150,
  oscuro: -6,          // altura del sol (grados) por debajo de la cual se ve la aurora
  aviso: { ahora: 60, ya: 30, h30: 75, h60: 75, h120: 80, p120: 60, hp: 75 },   // umbrales de aviso push (hp en GW)
  // subtormenta: caída brusca (nT) en Abisko y Kiruna a la vez en ~15 min
  sub: { ambos: 40, abk: 60, kir: 25, solo: 60 },   // solo: caída exigida si solo hay datos recientes de una estación
  // preaviso: Newell medio 1 h (ya en la Tierra) y Abisko empezando a moverse tras la calma
  pre: { newell: 6, abk: 10, calma: 30 },
  repetir: { ahora: 45, ya: 60, sub: 45, pre: 90, h30: 90, h60: 90, hp: 120, h120: 120, p120: 120 }, // minutos sin repetir el mismo aviso
};

export function newell(v, by, bz) {
  const bt = Math.hypot(by, bz), th = Math.atan2(by, bz);
  return Math.pow(v, 4 / 3) * Math.pow(bt, 2 / 3) * Math.pow(Math.abs(Math.sin(th / 2)), 8 / 3) / 1000;
}

// Une las series de 1 minuto de NOAA RTSW (mag + plasma) en una lista ordenada por tiempo.
export function unirViento(mag, wind) {
  const vel = new Map();
  for (const r of wind) if (r.active && r.proton_speed != null) vel.set(r.time_tag, { v: +r.proton_speed, n: r.proton_density == null ? null : +r.proton_density });
  const out = [];
  for (const r of mag) {
    if (!r.active || r.bz_gsm == null) continue;
    const w = vel.get(r.time_tag);
    out.push({ t: Date.parse(r.time_tag + 'Z'), bt: +r.bt, bz: +r.bz_gsm, by: r.by_gsm == null ? null : +r.by_gsm, v: w ? w.v : null, n: w ? w.n : null, sat: r.source });
  }
  out.sort((a, b) => a.t - b.t);
  let lv = null, ln = null;
  for (const o of out) {
    if (o.v != null) { lv = o.v; ln = o.n } else { o.v = lv; o.n = ln }
    o.ne = o.v != null && o.by != null ? newell(o.v, o.by, o.bz) : null;
  }
  return out;
}

export function media(serie, t0, t1, k) {
  let s = 0, n = 0;
  for (const o of serie) if (o.t >= t0 && o.t <= t1 && o[k] != null) { s += o[k]; n++ }
  return { m: n ? s / n : null, n };
}

// Magnetómetro de Abisko (INTERMAGNET, formato IAGA-2002 de BGS).
export function parseIaga(txt) {
  const out = [];
  for (const l of txt.split('\n')) {
    if (!/^\d{4}-/.test(l)) continue;
    const c = l.trim().split(/\s+/), x = +c[3];
    if (!(x < 90000)) continue;
    out.push({ t: Date.parse(c[0] + 'T' + c[1].slice(0, 8) + 'Z'), x });
  }
  return out;
}
export function estadoAbk(s) {
  if (s.length < 600) return null;
  const xs = s.map(o => o.x).sort((a, b) => a - b), base = xs[Math.floor(xs.length / 2)];
  const ult = s[s.length - 1], h = s.filter(o => o.t >= ult.t - 3600e3);
  let ext = h[0]; for (const o of h) if (Math.abs(o.x - base) > Math.abs(ext.x - base)) ext = o;
  let max10 = 0; for (const o of s) if (o.t >= ult.t - 600e3) max10 = Math.max(max10, Math.abs(o.x - base));
  return { t: ult.t, dx: Math.round(ult.x - base), max1h: Math.round(ext.x - base), max10: Math.round(max10),
    serie: s.filter(o => o.t >= ult.t - 24 * 3600e3).map(o => ({ t: o.t, dx: o.x - base })) };
}

const hora = t => parseInt(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/Stockholm' }).format(t), 10) % 24;

// Tabla v3.1 (Newell medio 2 h x actividad ABK x franja horaria x tendencia), 75.221 casos OMNI+ABK 2023-2025.
export function pTabla(T, newell2h, abkMax1h, abkAhora, h) {
  const ia = abkMax1h == null ? -1 : (a => a < 25 ? 0 : a < 50 ? 1 : a < 100 ? 2 : 3)(Math.abs(abkMax1h));
  const ih = h >= 16 && h <= 18 ? 0 : h >= 19 && h <= 21 ? 1 : (h >= 22 || h === 0) ? 2 : 3;
  let ib = 0; while (ib < 7 && newell2h > T.cortes[ib]) ib++;
  const rT = abkAhora != null && abkMax1h ? Math.abs(abkAhora) / Math.abs(abkMax1h) : null;
  const irs = ia === 0 ? [2] : rT != null ? [rT < 0.35 ? 0 : rT < 0.7 ? 1 : 2] : [0, 1, 2];
  const js = ia >= 0 ? [ia] : [0, 1, 2, 3];
  let n = 0, s = 0;
  for (const j of js) for (const r of irs) { n += T.n[ib][j][ih][r]; s += T.si[ib][j][ih][r] }
  if (n < 30) { n = 0; s = 0; for (const j of js) for (let x = 0; x < 4; x++) for (const r of irs) { n += T.n[ib][j][x][r]; s += T.si[ib][j][x][r] } }
  return n ? Math.round(100 * s / n) : null;
}

// Probabilidad para dentro de 30, 60 y 120 min: usa el viento solar que llegará en ese momento
// (medido en L1 hace "retraso - h" minutos). Si aún no se ha medido, usa lo último.
export function horizontes(T, viento, abk, ahora = Date.now()) {
  const ult = viento.length ? viento[viento.length - 1] : null;
  const v = ult ? ult.v : null, ret = CONFIG.retraso(v);
  return [30, 60, 120].map(h => {
    const tParcela = ahora + (h - ret) * 60e3, tUlt = ult ? ult.t : ahora;
    const tRef = Math.min(tParcela, tUlt);
    const nw = media(viento, tRef - 120 * 60e3, tRef, 'ne'), bz = media(viento, tRef - 30 * 60e3, tRef, 'bz');
    const p = nw.n >= 40 ? pTabla(T, nw.m, abk ? abk.max1h : null, abk ? abk.dx : null, hora(ahora + h * 60e3)) : null;
    let banda = 0; while (nw.m != null && banda < 7 && nw.m > T.cortes[banda]) banda++;   // 0-7: franja del acoplamiento (Newell) en el histórico
    const vel = media(viento, tRef - 30 * 60e3, tRef, 'v');
    return { h, p, medido: tParcela <= tUlt, bz: bz.m, v: vel.m, newell: nw.m, banda, oscuro: alturaSol(ahora + h * 60e3, ABISKO.lat, ABISKO.lng) < CONFIG.oscuro };
  });
}

export function alturaSol(ms, lat, lng) {
  const d = (ms - 946728000000) / 86400000, r = Math.PI / 180;
  const g = (357.529 + 0.98560028 * d) * r, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = (23.439 - 0.00000036 * d) * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
  const ha = (gmst * 15 + lng) * r - ra, la = lat * r;
  return Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha)) / r;
}

// Estado global: nivel 0-4 y textos. Lo usan la portada y los avisos.
export function estado(T, viento, abk, ahora = Date.now()) {
  const hz = horizontes(T, viento, abk, ahora), ult = viento[viento.length - 1] || null;
  const oscuro = alturaSol(ahora, ABISKO.lat, ABISKO.lng) < CONFIG.oscuro;
  const encima = abk && abk.max10 >= CONFIG.nTEncima;
  // Solo cuentan los horizontes en los que allí ya es de noche: de día la aurora puede estar, pero no se ve.
  const pmax = Math.max(0, ...hz.filter(x => x.oscuro).map(x => x.p ?? 0));
  const pDia = Math.max(0, ...hz.map(x => x.p ?? 0));
  let nivel = pmax >= 80 ? 3 : pmax >= 55 ? 2 : pmax >= 30 ? 1 : 0;
  if (encima && oscuro) nivel = 4;
  const retraso = CONFIG.retraso(ult ? ult.v : null);
  const noche = proximaNoche(ahora);
  const dia = !oscuro && !hz.some(x => x.oscuro);
  const titulo = encima && oscuro ? (abk.max10 >= CONFIG.nTFuerte ? 'Aurora fuerte sobre Abisko' : 'Aurora sobre Abisko ahora')
    : dia ? 'De día en Laponia'
    : ['Calma', 'Posible más tarde', 'Probable', 'Muy probable'][nivel];
  const sub = encima ? `El magnetómetro marca ${abk.max10} nT. ${oscuro ? 'Mira al norte.' : 'Hay aurora, pero allí aún hay luz.'}`
    : dia ? `No se verá hasta que oscurezca${noche ? ` (sol bajo −6° hacia las ${hhmmSto(noche)}, hora de Abisko)` : ''}. ${pDia >= 30 ? `La actividad ahora está en un ${Math.min(99, pDia)} %: si sigue así al anochecer, buena señal.` : 'La actividad ahora es baja.'}`
    : nivel >= 2 ? `Lo que mide ahora el satélite se notará aquí en unas ${fmtMin(retraso)} (≈1 h de viaje + lo que tarda la magnetosfera en reaccionar).` : 'El viento solar no empuja ahora mismo.';
  return { hz, nivel, titulo, sub, oscuro, encima, retraso, ult, noche, dia };
}
// Primer momento (en las próximas 24 h) con el sol por debajo de −6° en Abisko.
export function proximaNoche(ahora = Date.now()) {
  for (let m = 0; m <= 24 * 60; m += 10) if (alturaSol(ahora + m * 60e3, ABISKO.lat, ABISKO.lng) < CONFIG.oscuro) return ahora + m * 60e3;
  return null;
}
const hhmmSto = t => new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' }).format(t);
// Texto corto: en qué se basa la probabilidad de un horizonte
export function porQue(x, abk) {
  const fuerza = ['muy bajo', 'bajo', 'bajo', 'medio', 'medio', 'alto', 'alto', 'muy alto'][x.banda ?? 0];
  const a = abk ? Math.abs(abk.max1h) : null;
  return { bz: x.bz, v: x.v, fuerza, abk: a, abkTxt: a == null ? 'sin dato' : a < 25 ? 'tranquilo' : a < 50 ? 'algo activo' : a < 100 ? 'activo' : 'muy activo' };
}
export const fmtMin = m => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) : ''}`;

// Qué avisos tocan ahora (la tarea de GitHub los manda a ntfy; la web los muestra si está abierta).
// extra: { hp: parseHP(...), sub: subtormenta(abk, kir), pre: preaviso(viento, abk), kir: estadoAbk(Kiruna) }
export function avisos(e, abk, ahora = Date.now(), extra = {}) {
  const A = CONFIG.aviso, out = [];
  // ¡Sal ya!: salta con el primero de los dos magnetómetros (Abisko o Kiruna, a ~90 km) que pase el umbral
  const est = [['Abisko', abk], ['Kiruna', extra.kir]].filter(([n, s]) => s && ahora - s.t < (n === 'Abisko' ? 90 : 45) * 60e3 && s.max10 >= A.ahora).sort((x, y) => y[1].max10 - x[1].max10);
  if (est.length && e.oscuro) out.push({ tipo: 'ahora', prio: 5, titulo: `¡Sal ya! Aurora sobre ${est.map(x => x[0]).join(' y ')}`, texto: `Magnetómetro ${est.map(([n, s]) => `${n} ${s.max10} nT`).join(', ')}. Mira al norte.` });
  // Ya en marcha: actividad moderada (>= 30 nT). En los registros nov–dic, con cielo despejado y |Abisko| >= 30 nT las cámaras
  // de Abisko ven aurora ~6 de cada 10 veces, igual que con >= 60. Antes solo salía «en 30 min» con la aurora ya visible.
  const estYa = est.length ? [] : [['Abisko', abk], ['Kiruna', extra.kir]].filter(([n, s]) => s && ahora - s.t < (n === 'Abisko' ? 90 : 45) * 60e3 && s.max10 >= A.ya).sort((x, y) => y[1].max10 - x[1].max10);
  if (estYa.length && e.oscuro) out.push({ tipo: 'ya', prio: 4, titulo: `Aurora ya en marcha sobre ${estYa.map(x => x[0]).join(' y ')}`, texto: `Magnetómetro ${estYa.map(([n, s]) => `${n} ${s.max10} nT`).join(', ')}. Con cielo despejado, así ya se ve aurora más de la mitad de las veces. Mira al norte.` });
  const yaVisible = e.oscuro && (est.length > 0 || estYa.length > 0);
  const s = extra.sub;
  if (s && e.oscuro) out.push({ tipo: 'sub', prio: 5, titulo: '¡Subtormenta empezando!', texto: `Caída brusca del campo: ${[s.abk != null && `Abisko ${s.abk} nT`, s.kir != null && `Kiruna ${s.kir} nT`].filter(Boolean).join(' y ')} en ${s.min} min. La aurora suele estallar ahora: mira al norte.` });
  const [h30, h60, h120] = e.hz;
  const pr = extra.pre;
  if (pr && e.oscuro && !est.length) out.push({ tipo: 'pre', prio: 4, titulo: 'Preaviso: puede estallar en la próxima hora', texto: `La energía del viento solar ya está entrando (acoplamiento ${fx(pr.newell)}) y ${pr.est} empieza a moverse (${pr.abk} nT). En el histórico, 1 de cada 3 veces así estalla en menos de 1 h. Prepárate.` });
  // si ya se ve, «en 30 min / 1 h / 2 h» confunde: no se mandan (el 10 dic llegaron después de «¡Sal ya!», al revés)
  if (h30.p >= A.h30 && h30.oscuro && !yaVisible) out.push({ tipo: 'h30', prio: 4, titulo: `Aurora en ~30 min (${h30.p} %)`, texto: `Bz ${fx(h30.bz)} nT en el viento que está llegando.` });
  if (h60.p >= A.h60 && h60.oscuro && !yaVisible) out.push({ tipo: 'h60', prio: 4, titulo: `Aurora en ~1 h (${h60.p} %)`, texto: `Bz ${fx(h60.bz)} nT medido por el satélite.` });
  const hp = extra.hp;
  if (hp && e.oscuro && ahora - hp.t < 30 * 60e3 && Math.max(hp.n, hp.prev ?? 0) >= A.hp)
    out.push({ tipo: 'hp', prio: 4, titulo: `Potencia auroral alta: ${Math.max(hp.n, hp.prev ?? 0)} GW`, texto: `Ahora ${hp.n} GW${hp.prev != null ? `, prevista ${hp.prev} GW a las ${hhUTC(hp.tf)}` : ''}. Por encima de 75 suele ser buena noche en Laponia si está despejado.` });
  if (h120.p >= A.h120 && h120.oscuro && !yaVisible) out.push({ tipo: 'h120', prio: 3, titulo: `Aurora probable en ~2 h (${h120.p} %)`, texto: `Viento ${e.ult ? Math.round(e.ult.v) : '?'} km/s, Bz ${e.ult ? fx(e.ult.bz) : '?'} nT.` });
  // Preaviso suave (21 dic): con p120 >= 60 % se avisa antes; en 5–20 dic habría anticipado 7 de 9 subidas (>= 50 nT) en vez de 4, con ~1 falsa alarma más cada 2 noches
  else if (h120.p >= A.p120 && h120.oscuro && !yaVisible) out.push({ tipo: 'p120', prio: 2, titulo: `Posible aurora en ~2 h (${h120.p} %)`, texto: `Preaviso: aún no es seguro. Viento ${e.ult ? Math.round(e.ult.v) : '?'} km/s, Bz ${e.ult ? fx(e.ult.bz) : '?'} nT. Si sube, te llegará otro aviso.` });
  return out;
}
const hhUTC = t => new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Stockholm' }).format(t);

// Potencia hemisférica de NOAA (aurora-nowcast-hemi-power.txt): GW que caen en forma de aurora.
// Columnas: hora de observación, hora prevista (~50 min después), norte, sur. El valor es para la hora prevista.
export function parseHP(txt) {
  const out = [];
  for (const l of txt.split('\n')) {
    const m = l.match(/^(\d{4}-\d\d-\d\d)_(\d\d:\d\d)\s+(\d{4}-\d\d-\d\d)_(\d\d:\d\d)\s+(\d+)\s+(\d+)/); if (!m) continue;
    out.push({ t: Date.parse(`${m[1]}T${m[2]}Z`), tf: Date.parse(`${m[3]}T${m[4]}Z`), n: +m[5], s: +m[6] });
  }
  // el valor de cada fila es para su hora prevista (tf): «ahora» = la última fila cuya tf ya pasó; «prev» = la última fila
  if (!out.length) return null;
  const ahora = Date.now(), act = out.filter(o => o.tf <= ahora).at(-1) || out[0], ult = out.at(-1);
  return { serie: out, t: ult.t, n: act.n, prev: ult.tf > ahora ? ult.n : null, tf: ult.tf };
}

// Subtormenta: el campo cae de golpe (bahía negativa) en Abisko y Kiruna a la vez.
// Caída = mínimo de los últimos 5 min menos el máximo de los 15 min anteriores.
// Abisko (BGS) llega en bloques de 1 h y Kiruna con ~20 min de retraso: se usa lo que esté reciente (< 45 min).
// Si solo hay Kiruna, hace falta una caída mayor (CONFIG.sub.solo).
export function subtormenta(abk, kir, ahora = Date.now()) {
  const caida = st => {
    if (!st?.serie?.length) return null;
    const t = st.serie.at(-1).t; if (ahora - t > 45 * 60e3) return null;
    const rec = st.serie.filter(o => o.t > t - 5 * 60e3), ant = st.serie.filter(o => o.t <= t - 5 * 60e3 && o.t > t - 20 * 60e3);
    if (!rec.length || !ant.length) return null;
    return Math.round(Math.min(...rec.map(o => o.dx)) - Math.max(...ant.map(o => o.dx)));
  };
  const a = caida(abk), k = caida(kir), S = CONFIG.sub;
  if (a != null && k != null) return (a <= -S.ambos && k <= -S.ambos) || (a <= -S.abk && k <= -S.kir) ? { abk: a, kir: k, min: 20 } : null;
  if (a != null && a <= -S.solo) return { abk: a, kir: null, min: 20 };
  if (k != null && k <= -S.solo) return { abk: null, kir: k, min: 20 };
  return null;
}


// Preaviso: la energía ya está entrando (Newell medio de la última hora que ha llegado a la Tierra >= 6)
// y Abisko empieza a moverse (10-30 nT) tras una hora tranquila. Histórico 2023-2025: ~31-36 % de estallido
// (>= 100 nT) en la hora siguiente, frente al 2,5 % normal. Ver auroras/analisis/anticipo.ps1.
// Usa Abisko si su dato es reciente; si no (llega en bloques de 1 h), Kiruna (~20 min de retraso, a 90 km).
export function preaviso(viento, abkIn, ahora = Date.now(), kir = null) {
  const [est, abk] = abkIn && ahora - abkIn.t < 30 * 60e3 ? ['Abisko', abkIn] : kir && ahora - kir.t < 45 * 60e3 ? ['Kiruna', kir] : [null, null];
  if (!viento?.length || !abk) return null;
  const P = CONFIG.pre, ult = viento[viento.length - 1];
  const viaje = (ult.v ? 1.5e6 / ult.v / 60 : 60) * 60e3;       // L1 -> Tierra (1,5 millones de km), en ms
  const tRef = Math.min(ahora - viaje, ult.t);
  const nw = media(viento, tRef - 60 * 60e3, tRef, 'ne');
  if (nw.n < 40 || nw.m < P.newell) return null;
  if (Math.abs(abk.max1h) >= P.calma) return null;             // ya está activo: eso lo cubren otros avisos
  if (abk.max10 < P.abk && abk.dx > -P.abk) return null;
  return { newell: Math.round(nw.m * 10) / 10, abk: abk.max10, dx: abk.dx, est };
}

// Avisos oficiales de NOAA (products/alerts.json) traducidos: imp 2 = importante para auroras, 1 = interesante, 0 = no afecta.
export function noticiaNOAA(a) {
  const msg = a.message || '', cod = (msg.match(/Message Code:\s*(\w+)/) || [])[1] || a.product_id || '';
  const serial = (msg.match(/Serial Number:\s*(\d+)/) || [])[1] || '';
  const t = Date.parse(String(a.issue_datetime).replace(' ', 'T') + 'Z');
  const linea = (msg.split(/\r?\n/).map(l => l.trim()).find(l => /^(EXTENDED WARNING|WARNING|WATCH|ALERT|SUMMARY|CANCEL|CONTINUED ALERT)/.test(l)) || '').replace(/\s+/g, ' ');
  const ext = /^(EXTENDED|CONTINUED)/.test(linea), cancel = /^CANCEL/.test(linea);
  let tit = null, imp = 0, k;
  if (/^WATA/.test(cod)) { const g = { '20': 'G1', '30': 'G2', '50': 'G3', '99': 'G4' }[cod.slice(4, 6)] || ''; tit = `Vigilancia de tormenta geomagnética ${g}: viene una CME o viento rápido`; imp = 2 }
  else if ((k = cod.match(/^WARK0?(\d)/))) { k = +k[1]; tit = `${ext ? 'Sigue el aviso' : 'Aviso'}: se espera Kp ${k}${k >= 5 ? ' (tormenta)' : ''}`; imp = k >= 4 && !ext ? 2 : 1 }
  else if ((k = cod.match(/^ALTK0?(\d)/))) { k = +k[1]; tit = `Alcanzado Kp ${k}${k >= 5 ? ' (tormenta)' : ''}`; imp = k >= 5 ? 2 : 1 }
  else if (cod === 'WARSUD') { tit = 'Aviso: llega una CME o un choque (impulso repentino esperado)'; imp = 2 }
  else if (cod === 'SUMSUD') { tit = 'Ha llegado una CME o un choque (impulso repentino observado)'; imp = 2 }
  else if (cod === 'ALTXMF') { tit = 'Fulguración fuerte: rayos X M5 o mayor'; imp = 1 }
  else if (/^SUMX/.test(cod)) { tit = 'Fulguración clase X'; imp = 2 }
  else if (/^ALTTP2/.test(cod)) { tit = 'Estallido de radio tipo II: probable CME saliendo del Sol'; imp = 1 }
  else if (/^ALTTP4/.test(cod)) { tit = 'Estallido de radio tipo IV: probable CME grande'; imp = 1 }
  else if (/^(WARPX|ALTPX|SUMPX|ALTEF|WARPC|ALTPC)/.test(cod)) { tit = 'Partículas energéticas (no afecta a la aurora)'; imp = 0 }
  else if (/^ALT10|^SUM10/.test(cod)) { tit = 'Estallido de radio 10 cm (sin efecto directo en la aurora)'; imp = 0 }
  if (cancel) { tit = 'Cancelado: ' + (tit || linea); imp = 0 }
  return { t, cod, serial, id: cod + '-' + serial, tit: tit || linea || cod, en: linea, imp, ext };
}
const fx = x => x == null ? '?' : x.toFixed(1).replace('.', ',');
