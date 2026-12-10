import { unirViento, parseIaga, estadoAbk, estado, avisos, CONFIG, fmtMin, alturaSol, porQue, parseHP, subtormenta, noticiaNOAA, preaviso } from './modelo.mjs?v=42';
import { grafica } from './grafica.mjs?v=42';

const VERSION = '1.0.0';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (x, d = 1) => x == null || isNaN(x) ? '—' : Number(x).toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
const hhmm = t => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const ls = { get: k => { try { return localStorage.getItem(k) } catch { return null } }, set: (k, v) => { try { localStorage.setItem(k, v) } catch { } } };
// NOAA a veces sirve el JSON cortado: un reintento.
const getJ = async (u, n = 2) => { try { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return JSON.parse(await r.text()) } catch (e) { if (n > 1) { await new Promise(s => setTimeout(s, 2500)); return getJ(u, n - 1) } throw e } };
const getT = async u => { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return r.text() };

const S = { T: null, viento: [], abk: null, kp: null, kpMax24: null, e: null, cams: [], t: 0 };

/* ---------- navegación ---------- */
function ir(v) {
  if (!['ahora', 'mapa', 'cams', 'sol', 'info'].includes(v)) v = 'ahora';
  document.querySelectorAll('.vista').forEach(x => x.classList.toggle('activa', x.id === 'v-' + v));
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  if (v === 'mapa') iniciarMapa();
  if (v === 'sol') cargarSol();
}
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => { location.hash = b.dataset.v === 'ahora' ? '' : b.dataset.v; ir(b.dataset.v) }));
addEventListener('hashchange', () => ir(location.hash.slice(1)));

/* ---------- datos en directo ---------- */
async function cargarViento() {
  const [mag, wind] = await Promise.all([getJ('https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json'), getJ('https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json')]);
  S.viento = unirViento(mag, wind);
}
async function cargarAbk() {
  const d = new Date(Date.now() - 2 * 86400e3).toISOString().slice(0, 10);
  const url = c => `https://imag-data.bgs.ac.uk/GIN_V1/GINServices?Request=GetData&observatoryIagaCode=${c}&samplesPerDay=minute&dataStartDate=${d}&dataDuration=3&format=iaga2002`;
  // Kiruna (KIR, 95 km al este de Abisko) es solo para comparar: el modelo sigue usando Abisko
  const [abk, kir] = await Promise.allSettled([getT(url('ABK')), getT(url('KIR'))]);
  if (kir.status === 'fulfilled') S.kir = estadoAbk(parseIaga(kir.value));
  if (abk.status === 'rejected') throw abk.reason;
  S.abk = estadoAbk(parseIaga(abk.value));
}
async function cargarKp() {
  const k = await getJ('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json');
  S.kp = k[k.length - 1];
  const f = await getJ('https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json');
  const ahora = Date.now();
  S.kpF = f.map(r => ({ t: Date.parse(r.time_tag + 'Z'), kp: +r.kp, prev: r.observed === 'predicted' })).filter(r => !isNaN(r.t) && !isNaN(r.kp));
  S.kpMax24 = Math.max(...f.filter(r => { const t = Date.parse(r.time_tag + 'Z'); return t > ahora && t < ahora + 86400e3 }).map(r => +r.kp));
}
// Potencia hemisférica norte (NOAA, cada 5 min, con previsión a ~50 min)
async function cargarHP() { S.hp = parseHP(await getT('https://services.swpc.noaa.gov/text/aurora-nowcast-hemi-power.txt')) }
const extraAvisos = () => ({ hp: S.hp, sub: subtormenta(S.abk, S.kir), pre: preaviso(S.viento, S.abk, Date.now(), S.kir), kir: S.kir });

async function refrescar(todo) {
  const tareas = [cargarViento().catch(e => console.warn('viento', e))];
  if (todo) tareas.push(cargarAbk().catch(e => console.warn('abk', e)), cargarKp().catch(e => console.warn('kp', e)), cargarHP().catch(e => console.warn('hp', e)));
  await Promise.all(tareas);
  if (!S.T || !S.viento.length) { $('#act').textContent = 'Sin datos: reintentando…'; return }
  S.e = estado(S.T, S.viento, S.abk);
  S.t = Date.now();
  pintarAhora();
  comprobarAvisos();
}

/* ---------- portada ---------- */
function pintarAhora() {
  const e = S.e, u = e.ult, a = S.abk;
  $('#hero').dataset.n = e.nivel;
  $('#titulo').textContent = e.titulo;
  $('#sub').textContent = e.sub;
  $('#hz').innerHTML = e.hz.map(x => { const et = x.h === 120 ? '2 h' : x.h === 60 ? '1 h' : '30 min', p = x.p == null ? null : Math.min(99, x.p);
    return x.oscuro
      ? `<div class="hzc"><small>en ${et}</small><b>${p == null ? '—' : p + '%'}</b><div class="bar"><i style="width:${p ?? 0}%"></i></div><em>${x.medido ? 'viento ya medido' : 'estimado'}</em></div>`
      : `<div class="hzc dia"><small>en ${et}</small><b>de día</b><div class="bar"></div><em>actividad ${p == null ? '—' : p + ' %'}</em></div>` }).join('');
  const pq = e.hz.map(x => porQue(x, a)), f = v => v == null ? '—' : nf(v);
  $('#porque').innerHTML = `<b>En qué se basa:</b> el satélite ya ha medido el viento solar que irá llegando. Su Bz en cada momento:<span class="bzl"><span>dentro de 30 min <b>${f(pq[0].bz)}</b></span><span>dentro de 1 h <b>${f(pq[1].bz)}</b></span><span>dentro de 2 h <b>${f(pq[2].bz)}</b>${e.hz[2].medido ? '' : ' (estimado)'}</span></span>No es el Bz que hace falta: es el que traerá el viento de cada momento (negativo = sur = bueno). La probabilidad también cuenta la velocidad (${nf(pq[0].v, 0)} km/s), el acoplamiento de las últimas 2 h (<b>${pq[0].fuerza}</b> respecto al histórico) y el magnetómetro de Abisko (<b>${pq[0].abkTxt}</b>${pq[0].abk == null ? '' : `, ${nf(pq[0].abk, 0)} nT en la última hora`}).`;
  const lista = avisos(e, a, Date.now(), extraAvisos());
  const bar = $('#avisobar'); bar.hidden = !lista.length; bar.textContent = lista.length ? lista[0].titulo + ' · ' + lista[0].texto : '';
  const bz = u.bz, kp = S.kp ? +S.kp.Kp : null;
  // [etiqueta, valor, unidad, escala, valor para la escala, detalle]
  const tiles = [
    ['Bz', nf(bz), 'nT', 'bz', bz, 'imf'],
    ['Bt', nf(u.bt), 'nT', 'bt', u.bt, 'imf'],
    ['Velocidad', nf(u.v, 0), 'km/s', 'v', u.v, 'v'],
    ['Densidad', nf(u.n), 'p/cm³', 'n', u.n, 'n'],
    ['Llega en', fmtMin(e.retraso), '', null, null, 'v'],
    ['Abisko', a ? nf(a.max10, 0) : '—', 'nT', 'abk', a?.max10, 'abk'],
    ['Kp', nf(kp), `máx 24 h ${nf(S.kpMax24)}`, 'kp', kp, 'kp'],
    ['Potencia auroral', S.hp ? nf(S.hp.n, 0) : '—', S.hp?.prev != null ? `GW · prev. ${S.hp.prev}` : 'GW', 'hp', S.hp?.n, 'hp'],
  ];
  $('#tiles').innerHTML = tiles.map(([l, v, un, es, x, k]) => { const i = es ? nivel(es, x) : null;
    const c = i == null ? '' : i >= 2 ? 'top' : i === 1 ? 'bien' : es === 'bz' ? 'mal' : '';
    return `<button class="dato ${c}" data-k="${k}"><small>${l}</small><b>${esc(v)}</b><span>${un}</span>${i == null ? '<em>&nbsp;</em>' : `<em class="n${i}">${NIV[i]}</em>`}</button>` }).join('');
  const t1 = Date.now(), t0 = t1 - 3 * 3600e3;
  grafica($('#gBz'), { series: DET.imf.series(), t0, t1, cero: true });
  grafica($('#gVel'), { series: DET.v.series(), t0, t1 });
  grafica($('#gAbk'), { series: DET.abk.series(), t0, t1, cero: true, umbral: CONFIG.nTEncima });
  if (!$('#det').hidden) abrirDet(detK);
  const sol = alturaSol(Date.now(), 68.35, 18.83);
  $('#kpCard').innerHTML = `<div class="ch"><b>Cielo en Abisko</b><span class="mut">sol a ${nf(sol, 0)}°</span></div><p class="sm" style="margin:6px 0 0">${sol < -12 ? 'Noche cerrada: buen momento.' : sol < CONFIG.oscuro ? 'Crepúsculo: ya se ve aurora fuerte.' : 'De día: la aurora no se ve aunque esté.'} Satélite ${esc(u.sat || '')}, dato de las ${hhmm(u.t)}.</p>`;
  const edad = (Date.now() - u.t) / 60000;
  $('#act').textContent = `Actualizado ${hhmm(S.t)}`; $('#act').classList.toggle('viejo', edad > 10);
}

/* ---------- escala de referencia para Laponia (auroras/REFERENCIAS.md) ---------- */
const NIV = ['Baja', 'Normal', 'Buena', 'Muy buena'];
const ESCALA = {
  bz: { nom: 'Bz (dirección)', un: 'nT', cortes: [0, -2, -5], inv: true, txt: ['norte (≥ 0)', '0 a −2', '−2 a −5', '≤ −5'] },
  bt: { nom: 'Bt (fuerza del campo)', un: 'nT', cortes: [4, 6, 10], txt: ['< 4', '4 – 6', '6 – 10', '> 10'] },
  v: { nom: 'Velocidad', un: 'km/s', cortes: [350, 450, 600], txt: ['< 350', '350 – 450', '450 – 600', '> 600'] },
  n: { nom: 'Densidad', un: 'p/cm³', cortes: [5, 10, 20], txt: ['< 5', '5 – 10', '10 – 20', '> 20'] },
  kp: { nom: 'Kp', un: '', cortes: [1, 2, 4], txt: ['< 1', '1 – 2', '2 – 4', '≥ 4'] },
  abk: { nom: 'Magnetómetro Abisko', un: 'nT', cortes: [25, 50, 150], txt: ['< 25', '25 – 50', '50 – 150', '> 150'] },
  hp: { nom: 'Potencia auroral', un: 'GW', cortes: [20, 50, 75], txt: ['< 20', '20 – 50', '50 – 75', '> 75'] },
};
function nivel(k, v) { if (v == null || isNaN(v)) return null; const E = ESCALA[k]; let i = 0; while (i < 3 && (E.inv ? v < E.cortes[i] : v >= E.cortes[i])) i++; return i }
const filaEscala = k => { const E = ESCALA[k]; return `<tr><td class="h">${E.nom}${E.un ? ` <span class="mut">${E.un}</span>` : ''}</td>${E.txt.map((t, i) => `<td class="n${i}">${t}</td>`).join('')}</tr>` };
$('#escalaTabla').innerHTML = `<table><tr><th></th>${NIV.map((n, i) => `<th class="n${i}">${n}</th>`).join('')}</tr>${Object.keys(ESCALA).map(filaEscala).join('')}</table>`;
const escalaDe = ks => `<div class="tabla escala"><table><tr><th></th>${NIV.map((n, i) => `<th class="n${i}">${n}</th>`).join('')}</tr>${ks.map(filaEscala).join('')}</table></div>`;

/* ---------- detalle de cada dato (tocar un recuadro) ---------- */
const kpColor = v => v >= 5 ? '#ff5a6e' : v >= 4 ? '#e8e35a' : '#2bd48a';
const serieV = k => S.viento.filter(o => o[k] != null).map(o => [o.t, o[k]]);
const DET = {
  imf: { tit: 'Campo magnético: Bz y Bt', un: 'nT', cero: true,
    series: () => [{ pts: serieV('bt'), nombre: 'Bt', un: 'nT', dec: 1, color: '#eaf0fa', guion: true }, { pts: serieV('bz'), nombre: 'Bz', un: 'nT', dec: 1, color: '#eaf0fa', sur: true }],
    ley: '<span><i style="background:#ff6b7d"></i>Bz sur (bueno)</span><span><i style="background:#eaf0fa"></i>Bz norte</span><span><i class="g"></i>Bt (fuerza total)</span>',
    val: () => { const u = S.viento.at(-1); return `Bz ${nf(u?.bz)}<span>nT · Bt ${nf(u?.bt)} nT</span>` },
    stat: 'Bz', txt: 'Bz negativo (hacia el sur, en rojo) es lo que más enciende la aurora; si se mantiene por debajo de −3 nT durante 30 min o más, suele haber aurora en Laponia. Bt es la fuerza total del campo: cuanto más alto, más fuerte puede ser la aurora cuando Bz gira al sur. Lo que ves aquí llega a la Tierra con el retraso de «Llega en».' },
  v: { tit: 'Velocidad del viento solar', un: 'km/s',
    series: () => [{ pts: serieV('v'), nombre: 'Velocidad', un: 'km/s', dec: 0, color: '#e8e35a' }],
    val: () => `${nf(S.viento.at(-1)?.v, 0)}<span>km/s · llega en ${S.e ? fmtMin(S.e.retraso) : '—'}</span>`,
    txt: 'Más de 400 km/s ayuda y más de 500 km/s da auroras más activas. Cuanto más rápido, antes llega a la Tierra lo que mide el satélite: unas 2 h 20 min por debajo de 400 km/s y 1 h 30 min por encima de 500 km/s.' },
  n: { tit: 'Densidad del viento solar', un: 'p/cm³',
    series: () => [{ pts: serieV('n'), nombre: 'Densidad', un: 'p/cm³', dec: 1, color: '#5ab0ff' }],
    val: () => `${nf(S.viento.at(-1)?.n)}<span>partículas/cm³</span>`,
    txt: 'Una densidad alta (más de 10) junto con Bz al sur intensifica la aurora. Un salto brusco de densidad y velocidad suele marcar la llegada de una eyección (CME).' },
  abk: { tit: 'Magnetómetros: Abisko y Kiruna', un: 'nT', cero: true, umbral: CONFIG.nTEncima, stat: 'Abisko',
    series: () => [S.kir && { pts: S.kir.serie.map(o => [o.t, o.dx]), nombre: 'Kiruna', un: 'nT', dec: 0, color: '#5ab0ff' },
      S.abk && { pts: S.abk.serie.map(o => [o.t, o.dx]), nombre: 'Abisko', un: 'nT', dec: 0, color: '#2bd48a' }].filter(Boolean),
    ley: '<span><i style="background:#2bd48a"></i>Abisko</span><span><i style="background:#5ab0ff"></i>Kiruna</span>',
    val: () => S.abk ? `${nf(S.abk.dx, 0)}<span>nT Abisko ahora · máx. 10 min ${nf(S.abk.max10, 0)} nT${S.kir ? ` · Kiruna ${nf(S.kir.dx, 0)} nT` : ''}</span>` : '—',
    txt: 'Miden cuánto se aparta el campo magnético de lo normal en el suelo. Si pasa de ±50 nT (líneas verdes), la aurora está encima de Laponia; más de ±150 nT, muy fuerte. Es la confirmación de que «ha llegado». Kiruna está a 95 km de Abisko: si los dos se mueven a la vez, la actividad es amplia; si solo uno, es más local.' },
  hp: { tit: 'Potencia auroral (hemisferio norte)', un: 'GW',
    series: () => S.hp ? [{ pts: S.hp.serie.map(o => [o.tf, o.n]), nombre: 'Potencia', un: 'GW', dec: 0, color: '#c58bff' }] : [],
    val: () => S.hp ? `${nf(S.hp.n, 0)}<span>GW ahora${S.hp.prev != null ? ` · prevista ${S.hp.prev} GW a las ${hhmm(S.hp.tf)}` : ''}</span>` : '—',
    umbral: 75, futuro: true,
    txt: 'Energía total que está cayendo en forma de aurora sobre el hemisferio norte, calculada por NOAA con el viento solar (modelo OVATION). La última parte de la gráfica es la previsión para los próximos ~50 min. Por encima de 50 GW hay actividad clara; por encima de 75 GW (línea) suele ser buena noche en Laponia si está despejado. Es un dato global: lo que confirma que la aurora está encima de ti son los magnetómetros.' },
  kp: { tit: 'Índice Kp', un: '', sinRango: true,
    series: () => [{ pts: (S.kpF || []).map(r => [r.t, r.kp]), nombre: 'Kp', dec: 2, barras: 3 * 3600e3, colorDe: kpColor, futuro: (S.kpF || []).find(r => r.prev)?.t }],
    ley: '<span><i style="background:#2bd48a"></i>&lt; 4</span><span><i style="background:#e8e35a"></i>4–5</span><span><i style="background:#ff5a6e"></i>≥ 5</span><span class="mut">más claro = previsión</span>',
    val: () => `${nf(S.kp ? +S.kp.Kp : null)}<span>máx. previsto 24 h ${nf(S.kpMax24)}</span>`,
    txt: 'Actividad geomagnética global en bloques de 3 horas (0 a 9). En Laponia hemos visto aurora incluso con Kp 1–2: allí importa más Bz y el magnetómetro. Kp 4 o más suele traer aurora fuerte en todo el norte. Va con retraso: es un resumen, no un aviso.' },
};
let detK = 'imf', detH = +(ls.get('detH') || 3);
function abrirDet(k) {
  const D = DET[k]; if (!D) return; detK = k;
  $('#det').hidden = false; document.body.style.overflow = 'hidden';
  $('#detTit').textContent = D.tit; $('#detVal').innerHTML = D.val();
  $('#detLey').innerHTML = D.ley || ''; $('#detRango').hidden = !!D.sinRango;
  document.querySelectorAll('#detRango button').forEach(b => b.classList.toggle('on', +b.dataset.h === detH));
  const ahora = Date.now(), series = D.series();
  const [t0, t1] = D.sinRango ? [ahora - 48 * 3600e3, ahora + 48 * 3600e3] : [ahora - detH * 3600e3, D.futuro ? ahora + 3600e3 : ahora];
  grafica($('#gDet'), { series, t0, t1, cero: D.cero, umbral: D.umbral, min: k === 'kp' || k === 'hp' ? 0 : undefined, ahora: D.sinRango || D.futuro ? ahora : undefined });
  // mín / máx / media de la serie principal en el rango
  const s = series.find(x => x.nombre === D.stat) || series[series.length - 1];
  const v = s ? s.pts.filter(p => p[0] >= t0 && p[0] <= Math.min(t1, ahora)).map(p => p[1]) : [];
  const st = v.length ? [['Mínimo', Math.min(...v)], ['Máximo', Math.max(...v)], ['Media', v.reduce((a, b) => a + b, 0) / v.length]] : [];
  let extra = '';
  if (k === 'imf' && v.length) { const sur = v.filter(x => x < 0).length; extra = `<p class="sm" style="margin:6px 0 0">Bz al sur el <b>${Math.round(100 * sur / v.length)} %</b> del tiempo en ${D.sinRango ? 'el rango' : 'las últimas ' + detH + ' h'}.</p>` }
  $('#detStats').innerHTML = st.map(([l, x]) => `<div><small>${l}${s.nombre === 'Bz' || s.nombre === 'Abisko' ? ' ' + s.nombre : ''}</small><b>${nf(x, s.dec ?? 1)}</b> <span class="mut sm">${s.un || ''}</span></div>`).join('');
  const esK = { imf: ['bz', 'bt'], v: ['v'], n: ['n'], abk: ['abk'], kp: ['kp'], hp: ['hp'] }[k];
  $('#detTxt').innerHTML = esc(D.txt) + extra + (esK ? `<p class="sm" style="margin:10px 0 2px"><b>¿Es bueno?</b> Escala para Laponia:</p>${escalaDe(esK)}` : '');
}
function cerrarDet() { $('#det').hidden = true; document.body.style.overflow = '' }
$('#tiles').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) abrirDet(b.dataset.k) });
document.querySelectorAll('.mas').forEach(b => b.addEventListener('click', () => abrirDet(b.dataset.k)));
document.querySelectorAll('#detRango button').forEach(b => b.addEventListener('click', () => { detH = +b.dataset.h; ls.set('detH', detH); abrirDet(detK) }));
$('#detCerrar').addEventListener('click', cerrarDet); $('#detFondo').addEventListener('click', cerrarDet);
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#det').hidden) cerrarDet() });

/* ---------- avisos con la web abierta ---------- */
async function comprobarAvisos() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const lista = avisos(S.e, S.abk, Date.now(), extraAvisos()); if (!lista.length) return;
  const a = lista[0], k = 'aviso_' + a.tipo, ult = +(ls.get(k) || 0);
  if (Date.now() - ult < CONFIG.repetir[a.tipo] * 60e3) return;
  ls.set(k, Date.now());
  try { const reg = await navigator.serviceWorker.ready; reg.showNotification(a.titulo, { body: a.texto, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag: a.tipo, vibrate: [200, 100, 200] }) }
  catch { new Notification(a.titulo, { body: a.texto }) }
}
$('#btnAvisos').addEventListener('click', async () => {
  if (!('Notification' in window)) { $('#btnAvisos').textContent = 'Este navegador no permite avisos: instala la app (Info)'; return }
  const r = await Notification.requestPermission();
  $('#btnAvisos').textContent = r === 'granted' ? 'Avisos activados con la app abierta ✓' : 'Avisos bloqueados en este móvil';
});
if ('Notification' in window && Notification.permission === 'granted') $('#btnAvisos').textContent = 'Avisos activados con la app abierta ✓';

/* ---------- mapa: óvalo, cámaras y nubes ---------- */
let mapa = null, capaOval = null, capaCams = null, OV = null, marcaToque = null, capaRelieve = null;
// verde (bajo) -> amarillo -> rojo (alto), con transparencia creciente para que se vea el mapa debajo
function colorOv(v) {
  const a = Math.min(.7, .12 + v / 90);
  const mezcla = (c1, c2, k) => c1.map((x, i) => Math.round(x + (c2[i] - x) * k)).join(',');
  const V = [43, 212, 138], A = [232, 227, 90], R = [255, 90, 110];
  const rgb = v < 25 ? V.join(',') : v < 45 ? mezcla(V, A, (v - 25) / 20) : mezcla(A, R, Math.min(1, (v - 45) / 25));
  return `rgba(${rgb},${a})`;
}
async function cargarOvation() {
  const j = await getJ('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json');
  OV = new Uint8Array(360 * 181);
  for (const [lo, la, v] of j.coordinates) OV[lo * 181 + (la + 90)] = v;
  $('#ovHora').textContent = 'previsión ' + hhmm(Date.parse(j['Forecast Time']));
}
// interpolación bilineal en la rejilla de 1° para que el óvalo se vea suave
const celda = (x, y) => OV[(((x % 360) + 360) % 360) * 181 + Math.max(0, Math.min(180, y + 90))];
const valOv = (la, lo) => {
  if (!OV || la < -89 || la > 89) return 0;
  const x0 = Math.floor(lo), y0 = Math.floor(la), fx = lo - x0, fy = la - y0;
  return celda(x0, y0) * (1 - fx) * (1 - fy) + celda(x0 + 1, y0) * fx * (1 - fy) + celda(x0, y0 + 1) * (1 - fx) * fy + celda(x0 + 1, y0 + 1) * fx * fy;
};
function iniciarMapa() {
  if (mapa) { setTimeout(() => mapa.invalidateSize(), 50); return }
  mapa = L.map('mapa', { zoomControl: false, worldCopyJump: true, attributionControl: true }).setView([67.5, 18], 4);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16, attribution: 'Mapa © Esri · Óvalo NOAA SWPC' }).addTo(mapa);
  mapa.createPane('nombres'); mapa.getPane('nombres').style.zIndex = 350; mapa.getPane('nombres').style.pointerEvents = 'none';
  // Con nubes: copia del mapa base por encima, en modo «multiplicar», para que costas y lagos se vean a través de la nube (como en Windy)
  mapa.createPane('relieve'); Object.assign(mapa.getPane('relieve').style, { zIndex: 340, pointerEvents: 'none', mixBlendMode: 'multiply' });
  capaRelieve = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16, pane: 'relieve', className: 'relieve' });
  window.__mapa = mapa;
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', { maxZoom: 16, pane: 'nombres' }).addTo(mapa);
  const Oval = L.GridLayer.extend({
    createTile(c) {
      const t = document.createElement('canvas'), s = this.getTileSize(); t.width = s.x; t.height = s.y;
      const ctx = t.getContext('2d'), nw = c.scaleBy(s), paso = 3;
      for (let y = 0; y < s.y; y += paso) for (let x = 0; x < s.x; x += paso) {
        const ll = mapa.unproject(nw.add([x + 1.5, y + 1.5]), c.z), v = valOv(ll.lat, ll.lng);
        if (v >= 4) { ctx.fillStyle = colorOv(v); ctx.fillRect(x, y, paso, paso) }
      }
      return t;
    }
  });
  capaOval = new Oval({ opacity: .85, zIndex: 300 });
  cargarOvation().then(() => { if (document.querySelector('[data-capa=oval]').classList.contains('on')) capaOval.addTo(mapa) }).catch(() => $('#ovHora').textContent = 'óvalo no disponible');
  capaCams = L.layerGroup().addTo(mapa); ponerCams();
  // Estilo Windy: se calcula a 64×64 por tesela y el navegador lo suaviza al ampliar.
  const Nub = L.GridLayer.extend({
    createTile(c) {
      const s = this.getTileSize(), R = 64, k = s.x / R, nw = c.scaleBy(s);
      const peq = document.createElement('canvas'); peq.width = peq.height = R;
      const pc = peq.getContext('2d'), img = pc.createImageData(R, R), d = img.data;
      for (let y = 0; y < R; y++) for (let x = 0; x < R; x++) {
        const ll = mapa.unproject(nw.add([(x + .5) * k, (y + .5) * k]), c.z), v = valNub(ll.lat, ll.lng);
        if (v == null) continue;
        const a = Math.max(0, Math.min(1, (v - 12) / 80)), w = a * a * (3 - 2 * a), g = 125 + 117 * w, o = (y * R + x) * 4;
        d[o] = g; d[o + 1] = g + 6; d[o + 2] = g + 13; d[o + 3] = 215 * w;
      }
      pc.putImageData(img, 0, 0);
      const t = document.createElement('canvas'); t.width = s.x; t.height = s.y;
      const ctx = t.getContext('2d'); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(peq, 0, 0, s.x, s.y);
      return t;
    }
  });
  capaNub = new Nub({ zIndex: 400 });
  mapa.on('moveend', () => { if (capaNub._map) { clearTimeout(nubTimer); nubTimer = setTimeout(cargarNubesMapa, 500) } });
  mapa.on('click', ev => { const { lat, lng } = ev.latlng; if (marcaToque) marcaToque.setLatLng(ev.latlng); else marcaToque = L.circleMarker(ev.latlng, { radius: 7, color: '#fff', weight: 2, fillColor: '#2bd48a', fillOpacity: 1 }).addTo(mapa); nubes(lat, lng) });
  setTimeout(() => mapa.invalidateSize(), 50);
}
// Óvalo y Nubes no se muestran a la vez (demasiados colores): al encender uno se apaga el otro; al apagar Nubes vuelve el óvalo.
function ponerCapa(nombre, on) {
  const b = document.querySelector(`[data-capa=${nombre}]`), capa = { oval: capaOval, cams: capaCams, nubes: capaNub }[nombre];
  b.classList.toggle('on', on);
  if (mapa && capa) on ? capa.addTo(mapa) : mapa.removeLayer(capa);
  if (nombre === 'oval') $('#leyOv').hidden = !on;
  if (nombre === 'nubes') { $('#nubPanel').hidden = !on; if (mapa && capaRelieve) on ? capaRelieve.addTo(mapa) : mapa.removeLayer(capaRelieve); if (on) cargarNubesMapa() }
}
document.querySelectorAll('[data-capa]').forEach(b => b.addEventListener('click', () => {
  const n = b.dataset.capa, on = !b.classList.contains('on');
  if (n === 'nubes' && on) ponerCapa('oval', false);
  if (n === 'oval' && on) ponerCapa('nubes', false);
  ponerCapa(n, on);
  if (n === 'nubes' && !on) ponerCapa('oval', true);
}));

/* Mapa de nubes (MET Nordic):
   1) Rejilla fina (~20 km) de Laponia y el norte de Noruega, que genera GitHub Actions 4 veces al día (rama "nubes"): carga al instante.
   2) Fuera de esa zona, una rejilla gruesa de 15×15 puntos sobre lo que se ve, pedida en directo a Open-Meteo.
   Se pinta suave (bilineal); la barra elige la hora (0 = hora actual). */
const URL_FINA = 'https://raw.githubusercontent.com/jrm84/aurora-live/nubes/nubes.json';
const URL_NORDIC = 'https://raw.githubusercontent.com/jrm84/aurora-live/nubes/nubes_nordic.json';
const URL_MEPS = 'https://raw.githubusercontent.com/jrm84/aurora-live/nubes/nubes_meps.json';
let NN = null;   // nubes totales MET Nordic cada 4 km (proyección cónica de Lambert)
let NM = null;   // nubes bajas y medias MEPS cada 5 km (otra cónica de Lambert)
// Proyección cónica de Lambert tangente (MET Nordic: 63°N; MEPS: 63,3°N), meridiano 15°E, esfera R = 6.371 km
const lccDe = ({ lat1 = 63, lon0 = 15, R = 6371000 } = {}) => { const r = Math.PI / 180, f1 = lat1 * r, n = Math.sin(f1), F = Math.cos(f1) * Math.pow(Math.tan(Math.PI / 4 + f1 / 2), n) / n, rho0 = R * F / Math.pow(Math.tan(Math.PI / 4 + f1 / 2), n);
  return (la, lo) => { const rho = R * F / Math.pow(Math.tan(Math.PI / 4 + la * r / 2), n), th = n * (lo - lon0) * r; return [rho * Math.sin(th), rho0 - rho * Math.cos(th)] } };
let capaNub = null, NB = null, FN = null, fnCargada = 0, nubTimer = null, nubH = 0, nubPidiendo = false, nubTipo = ls.get('nubTipo') || 'bm';
const pintarTipo = () => document.querySelectorAll('#nubTipo button').forEach(b => b.classList.toggle('on', b.dataset.t === nubTipo));
pintarTipo();
document.querySelectorAll('#nubTipo button').forEach(b => b.addEventListener('click', () => { nubTipo = b.dataset.t; ls.set('nubTipo', nubTipo); pintarTipo(); pintarFuente(); capaNub && capaNub.redraw() }));
const horaNub = () => Math.floor(Date.now() / 3600e3) * 3600e3 + nubH * 3600e3;
// valor de una rejilla en (la, lo): undefined si queda fuera; bilineal repartiendo el peso si falta algún punto
// B-spline cúbica: suaviza (no pasa exactamente por cada punto), así una rejilla de 20 km no se ve a cuadros
// y las nubes salen con formas redondeadas como en Windy. Si falta algún punto, bilineal repartiendo el peso.
const cub = (p0, p1, p2, p3, t) => { const t2 = t * t, t3 = t2 * t, u = 1 - t; return (u * u * u * p0 + (3 * t3 - 6 * t2 + 4) * p1 + (-3 * t3 + 3 * t2 + 3 * t + 1) * p2 + t3 * p3) / 6 };
// posición (en celdas) de un punto en una rejilla: lat/lon normal o proyectada (MET Nordic)
function posRej(G, la, lo) { if (G.lcc) { const [x, y] = G.lcc(la, lo); return [(x - G.x0) / G.dx, (y - G.y0) / G.dy] } return [(lo - G.lo0) / G.dlo, (la - G.la0) / G.dla] }
function enRejilla(G, la, lo, dato) {
  const [fx, fy] = posRej(G, la, lo);
  if (fx < 0 || fy < 0 || fx > G.nx - 1 || fy > G.ny - 1) return undefined;
  const x0 = Math.min(G.nx - 2, Math.floor(fx)), y0 = Math.min(G.ny - 2, Math.floor(fy)), ax = fx - x0, ay = fy - y0;
  const cx = i => Math.max(0, Math.min(G.nx - 1, i)), cy = j => Math.max(0, Math.min(G.ny - 1, j));
  const filas = [];
  for (let j = -1; j <= 2; j++) { const f = []; for (let i = -1; i <= 2; i++) f.push(dato(cy(y0 + j) * G.nx + cx(x0 + i))); filas.push(f) }
  if (filas.every(f => f.every(v => v != null))) return Math.max(0, Math.min(100, cub(...filas.map(f => cub(...f, ax)), ay)));
  const c = [filas[1][1], filas[1][2], filas[2][1], filas[2][2]], w = [(1 - ax) * (1 - ay), ax * (1 - ay), (1 - ax) * ay, ax * ay];
  let s = 0, sw = 0; for (let i = 0; i < 4; i++) if (c[i] != null) { s += c[i] * w[i]; sw += w[i] }
  return sw > .05 ? s / sw : null;
}
// distancia (en celdas) al borde de la rejilla, para fundir la fina con la gruesa sin cortes
const bordeRej = (G, la, lo) => { const [fx, fy] = posRej(G, la, lo); return Math.min(fx, G.nx - 1 - fx, fy, G.ny - 1 - fy) };
function valNub(la, lo) {
  const base = valBase(la, lo);
  // rejilla de 4-5 km para el tipo elegido: totales = MET Nordic; bajas, medias y bajas+medias = MEPS
  const G = nubTipo === 't' ? NN : NM;
  if (!G) return base;
  const h = Math.round((horaNub() - G.t0) / 3600e3); if (h < 0 || h >= G.nh) return base;
  const o = h * G.nx * G.ny, pc = (s, i) => { const c = s.charCodeAt(o + i); return c === 126 ? null : (c - 48) * 2 };
  const vn = enRejilla(G, la, lo, G === NN ? i => pc(NN.v, i)
    : nubTipo === 'b' ? i => pc(NM.b, i) : nubTipo === 'm' ? i => pc(NM.m, i)
    : i => { const b = pc(NM.b, i), m = pc(NM.m, i); return b == null || m == null ? b ?? m : Math.min(100, b + m) });
  if (vn == null) return base;
  const k = Math.min(1, bordeRej(G, la, lo) / 8);   // borde fundido con la rejilla de 20 km
  return k >= 1 || base == null ? vn * (base == null ? k : 1) : vn * k + base * (1 - k);
}
function valBase(la, lo) {
  const vf = valFina(la, lo), vg = valGruesa(la, lo);
  if (vf === undefined) return vg;
  const k = Math.min(1, bordeRej(FN, la, lo) / 4);   // las 4 últimas celdas se funden con la rejilla gruesa
  if (k >= 1 || vf == null) return vf ?? vg;
  return vg == null ? vf * k : vf * k + vg * (1 - k);   // sin datos fuera: el borde se difumina en vez de cortar
}
function valGruesa(la, lo) {
  if (!NB) return null;
  const k = Math.round((horaNub() - NB.horas[0]) / 3600e3), g = NB.v[nubTipo][k];
  return g ? enRejilla(NB, la, lo, i => g[i]) ?? null : null;
}
function valFina(la, lo) {
  const T = horaNub();
  if (FN) {
    const h = Math.round((T - FN.t0) / 3600e3);
    if (h >= 0 && h < FN.nh) {
      const n = FN.ny * FN.nx, o = h * n, nul = x => x === 255 ? null : x;
      const v = enRejilla(FN, la, lo, i => {
        const b = nul(FN.b[o + i]), m = nul(FN.m[o + i]), t = nul(FN.t[o + i]);
        return nubTipo === 'b' ? b : nubTipo === 'm' ? m : nubTipo === 't' ? t : b == null && m == null ? t : Math.min(100, (b ?? 0) + (m ?? 0));
      });
      return v;
    }
  }
  return undefined;
}
function pintarFuente() {
  const f = t => hhmm(Date.parse(t));
  $('#nubFuente').textContent = nubTipo === 't' && NN ? `MET Nordic cada 4 km · MET Noruega (de las ${f(NN.gen)})`
    : nubTipo !== 't' && NM ? `MEPS cada 5 km · MET Noruega (pasada de las ${hhmm(Date.UTC(...NM.pasada.match(/(\d{4})(\d\d)(\d\d)T(\d\d)/).slice(1).map((x, i) => i === 1 ? x - 1 : +x)))})`
    : FN ? `MET Nordic · Laponia cada 20 km (de las ${f(FN.gen)})` : 'MET Nordic';
}
async function cargarFina() {
  if (FN && Date.now() - fnCargada < 30 * 60e3) return;
  try {
    const j = await getJ(URL_FINA + '?h=' + Math.floor(Date.now() / 600e3));
    const dec = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    if (Date.now() - Date.parse(j.gen) > 30 * 3600e3) throw new Error('rejilla vieja');
    FN = { ...j, b: dec(j.b), m: dec(j.m), t: dec(j.t) }; fnCargada = Date.now();
    pintarFuente();
  } catch (e) { console.warn('rejilla fina', e) }
  try {
    const j = await getJ(URL_NORDIC + '?h=' + Math.floor(Date.now() / 600e3));
    if (Date.now() - Date.parse(j.gen) > 30 * 3600e3) throw new Error('MET Nordic viejo');
    NN = { ...j, lcc: lccDe(j.proj) }; pintarFuente();
  } catch (e) { console.warn('rejilla fina', e) }
  try {
    const j = await getJ(URL_MEPS + '?h=' + Math.floor(Date.now() / 600e3));
    if (Date.now() - Date.parse(j.gen) > 30 * 3600e3) throw new Error('MEPS viejo');
    NM = { ...j, lcc: lccDe(j.proj) }; pintarFuente();
  } catch (e) { console.warn('rejilla MEPS', e) }
}
const dentroFina = b => FN && b.getSouth() >= FN.la0 && b.getNorth() <= FN.la0 + FN.dla * (FN.ny - 1) && b.getWest() >= FN.lo0 && b.getEast() <= FN.lo0 + FN.dlo * (FN.nx - 1);
async function cargarNubesMapa() {
  if (!mapa || nubPidiendo) return;
  nubPidiendo = true;
  try {
    await cargarFina(); pintarHoraNub(); capaNub.redraw();
    const b = mapa.getBounds(), z = mapa.getZoom();
    if (dentroFina(b)) return;
    if (NB && NB.z === z && b.getSouth() >= NB.la0 && b.getNorth() <= NB.la0 + NB.dla * (NB.ny - 1) && b.getWest() >= NB.lo0 && b.getEast() <= NB.lo0 + NB.dlo * (NB.nx - 1)) return;
    const p = b.pad(.25), N = 10;   // 100 puntos = 100 consultas de Open-Meteo (límite gratis: 10.000/día, 5.000/hora)
    const la0 = Math.max(-80, p.getSouth()), la1 = Math.min(85, p.getNorth());
    let lo0 = p.getWest(), lo1 = p.getEast(); if (lo1 - lo0 > 359) { lo0 = -180; lo1 = 179 }
    const dla = (la1 - la0) / (N - 1), dlo = (lo1 - lo0) / (N - 1), las = [], los = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { las.push((la0 + j * dla).toFixed(2)); los.push((((lo0 + i * dlo + 540) % 360) - 180).toFixed(2)) }
    $('#nubHora').textContent = FN ? $('#nubHora').textContent + ' · cargando resto…' : 'cargando…';
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${las.join(',')}&longitude=${los.join(',')}&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid&models=metno_seamless&forecast_hours=14&timezone=GMT`;
    let r = await getJ(u); if (!Array.isArray(r)) r = [r];
    const tiempos = r[0].hourly.time.map(t => Date.parse(t + 'Z')), i0 = Math.max(0, tiempos.findIndex(t => t > Date.now() - 3600e3));
    const horas = tiempos.slice(i0, i0 + 13);
    const serie = f => horas.map((_, k) => r.map(p => f(p.hourly, i0 + k)));
    const v = {
      b: serie((h, i) => h.cloud_cover_low?.[i] ?? null),
      m: serie((h, i) => h.cloud_cover_mid?.[i] ?? null),
      t: serie((h, i) => h.cloud_cover?.[i] ?? null),
      bm: serie((h, i) => { const b2 = h.cloud_cover_low?.[i], m = h.cloud_cover_mid?.[i]; return b2 == null && m == null ? h.cloud_cover?.[i] ?? null : Math.min(100, (b2 ?? 0) + (m ?? 0)) }),
    };
    NB = { la0, lo0, dla, dlo, nx: N, ny: N, z, v, horas };
    pintarHoraNub(); capaNub.redraw();
  } catch (e) { console.warn('nubes', e); if (!FN) $('#nubHora').textContent = 'no disponible, mueve el mapa para reintentar'; else pintarHoraNub() }
  finally { nubPidiendo = false }
}
function pintarHoraNub() { $('#nubHora').textContent = `${hhmm(horaNub())} · ${nubH === 0 ? 'ahora' : '+' + nubH + ' h'}` }
$('#nubT').addEventListener('input', e => { nubH = +e.target.value; pintarHoraNub(); capaNub && capaNub.redraw() });
$('#btnYo').addEventListener('click', () => {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(p => { const { latitude: la, longitude: lo } = p.coords; mapa.setView([la, lo], 7); L.circleMarker([la, lo], { radius: 8, color: '#fff', fillColor: '#5ab0ff', fillOpacity: 1 }).addTo(mapa); nubes(la, lo) },
    () => { $('#btnYo').textContent = 'Ubicación no permitida' }, { enableHighAccuracy: false, timeout: 10000 });
});
$('#cerrarHoja').addEventListener('click', () => $('#hoja').hidden = true);

// Qué fuente de nubes acierta más en cada zona (evaluación con las webcams, 1.804 casos, a 3-dic-2026).
// Lectura 'bx' = máx(bajas, medias): la misma con la que se midieron los cortes (antes se sumaban, y salía más tapado).
const ZONAS = [
  { z: 'Abisko-Kiruna', la: 68.0, lo: 19.5, m: 'yr', l: 't', c: 90, txt: 'Yr (79,6 %) y MET Nordic (79 %)' },
  { z: 'Tromsø', la: 69.4, lo: 19.0, m: 'yr', l: 'bx', c: 20, txt: 'Yr (79,3 %)' },
  { z: 'Finnmark', la: 70.6, lo: 24.5, m: 'metno', l: 't', c: 90, txt: 'MET Nordic (81,9 %) y Yr (80,9 %)' },
  { z: 'Bodø-Saltfjellet', la: 67.0, lo: 14.9, m: 'dmi', l: 'bx', c: 80, txt: 'DMI HARMONIE (79,5 %)' },
  { z: 'Vesterålen-Narvik', la: 68.6, lo: 15.8, m: 'gfs', l: 'bx', c: 100, txt: 'GFS (76 %) y Yr (72,7 %)' },
  { z: 'Finlandia', la: 68.4, lo: 25.5, m: 'yr', l: 't', c: 80, txt: 'Yr (91,5 %)' },
  { z: 'Svalbard', la: 78.2, lo: 15.6, m: 'yr', l: 'bx', c: 60, txt: 'Yr (77,8 %)' },
];
// Segunda referencia: qué fuente acierta más contra las nubes OBSERVADAS en aeropuertos (METAR, 16-nov a 10-dic-2026).
// Lectura 'bx' = máx(bajas, medias), la misma con la que se calculó el corte. No sustituye a la de webcams: se muestran las dos.
const ZONAS_AERO = {
  'Abisko-Kiruna': { m: 'ecmwf', l: 't', c: 95, txt: 'ECMWF (84,7 % en Kiruna)' },
  'Tromsø': { m: 'yr', l: 'bx', c: 60, txt: 'Yr (86,2 % en Tromsø)' },
  'Finnmark': { m: 'ecmwf', l: 'bx', c: 90, txt: 'ECMWF (70 % en Alta)' },
  'Bodø-Saltfjellet': { m: 'yr', l: 'bx', c: 70, txt: 'Yr (79,4 % en Bodø)' },
  'Vesterålen-Narvik': { m: 'yr', l: 'bx', c: 70, txt: 'Yr (83,1 % en Evenes)' },
  'Finlandia': { m: 'yr', l: 't', c: 80, txt: 'Yr (82,4 % en Kittilä)' },
  'Svalbard': { m: 'yr', l: 'bx', c: 80, txt: 'Yr (70 % en Longyearbyen)' },
};
// Aeropuertos con parte METAR (nubes observadas cada 30 min), servido por MET Norway
const AEROS = [
  ['ESNQ', 'Kiruna', 67.822, 20.337], ['ESNG', 'Gällivare', 67.132, 20.815], ['ENTC', 'Tromsø', 69.683, 18.919],
  ['ENDU', 'Bardufoss', 69.056, 18.540], ['ENEV', 'Evenes', 68.491, 16.678], ['ENAN', 'Andøya', 69.293, 16.144],
  ['ENBO', 'Bodø', 67.269, 14.365], ['ENAT', 'Alta', 69.976, 23.372], ['EFIV', 'Ivalo', 68.607, 27.405],
  ['EFKT', 'Kittilä', 67.701, 24.847], ['ENSB', 'Longyearbyen', 78.246, 15.466], ['ENSS', 'Vardø', 70.355, 31.045],
  ['ENKR', 'Kirkenes', 69.726, 29.891], ['ENHF', 'Hammerfest', 70.680, 23.669],
  ['ENLK', 'Leknes', 68.153, 13.609], ['ENSK', 'Stokmarknes', 68.579, 15.033], ['ENSH', 'Svolvær', 68.243, 14.669],
  ['EFRO', 'Rovaniemi', 66.565, 25.830], ['ESPA', 'Luleå', 65.544, 22.122], ['EFET', 'Enontekiö', 68.363, 23.424],
];
const km = (la, lo, a, b) => Math.hypot((la - a) * 111, (lo - b) * 111 * Math.cos(la * Math.PI / 180));
// Lee un METAR: cobertura máxima (0 despejado … 4 cubierto) y texto
function leerMetar(m) {
  const cuerpo = m.replace(/\s(RMK|TEMPO|BECMG|NOSIG)\b.*$/, '');
  const capas = [...cuerpo.matchAll(/\b(FEW|SCT|BKN|OVC|VV)(\d{3}|\/\/\/)/g)];
  const COB = { FEW: 1, SCT: 2, BKN: 3, OVC: 4, VV: 4 };
  let cob = /\b(CAVOK|NSC|NCD|SKC|CLR)\b/.test(cuerpo) ? 0 : null;
  for (const c of capas) cob = Math.max(cob ?? 0, COB[c[1]]);
  const alt = capas.find(c => COB[c[1]] >= 3)?.[2];
  const nieve = /\s[-+]?(SH)?SN\b/.test(cuerpo) ? ', nevando' : /\b(FG|BR)\b/.test(cuerpo) ? ', niebla/neblina' : '';
  const txt = cob == null ? 'sin dato de nubes' : cob <= 1 ? 'despejado' : cob === 2 ? 'nubes sueltas (se ve a ratos)'
    : `${cob === 3 ? 'muy nuboso' : 'cubierto'}${alt && alt !== '///' ? ` a ${Math.round(+alt * 30.48 / 100) * 100} m` : ''}`;
  const hm = m.match(/\b(\d\d)(\d\d)(\d\d)Z\b/), n = new Date();
  let ms = hm ? Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), +hm[1], +hm[2], +hm[3]) : null;
  if (ms > Date.now() + 864e5) ms = Date.UTC(n.getUTCFullYear(), n.getUTCMonth() - 1, +hm[1], +hm[2], +hm[3]);   // parte del mes anterior
  return { cob, txt: txt + nieve, hora: ms ? hhmm(ms) : '' };
}
async function metarCerca(la, lo) {
  const a = AEROS.map(x => [...x, km(la, lo, x[2], x[3])]).sort((p, q) => p[4] - q[4])[0];
  if (!a || a[4] > 60) return null;
  const t = await fetch(`https://api.met.no/weatherapi/tafmetar/1.0/metar.txt?icao=${a[0]}`).then(r => r.ok ? r.text() : '').catch(() => '');
  const ult = t.trim().split('\n').map(s => s.replace(/=\s*$/, '').trim()).filter(s => s.startsWith(a[0])).slice(-3).reverse();
  if (!ult.length) return null;
  return { nombre: a[1], dist: Math.round(a[4]), obs: ult.map(leerMetar) };
}
const MOD = [['yr', 'Yr'], ['metno', 'MET Nordic'], ['ecmwf', 'ECMWF'], ['icon', 'ICON'], ['dmi', 'DMI'], ['ukmo', 'UKMO'], ['gfs', 'GFS']];
const OM = { metno: 'metno_seamless', ecmwf: 'ecmwf_ifs025', icon: 'icon_seamless', dmi: 'dmi_seamless', ukmo: 'ukmo_seamless', gfs: 'gfs_seamless' };
// Lugares para poner nombre al punto tocado (sin servicios externos: la ubicación no sale del móvil).
const LUGARES = [
  ['Riksgränsen', 68.425, 18.125], ['Björkliden', 68.405, 18.68], ['Abisko', 68.35, 18.83], ['Kiruna', 67.856, 20.225], ['Jukkasjärvi', 67.85, 20.6],
  ['Vittangi', 67.68, 21.63], ['Gällivare', 67.133, 20.66], ['Porjus', 66.955, 19.82], ['Jokkmokk', 66.607, 19.83], ['Kvikkjokk', 66.95, 17.72],
  ['Narvik', 68.438, 17.427], ['Bjerkvik', 68.55, 17.56], ['Harstad', 68.80, 16.54], ['Evenes', 68.49, 16.68], ['Bardufoss', 69.06, 18.54],
  ['Setermoen', 68.86, 18.35], ['Tromsø', 69.649, 18.956], ['Sommarøy', 69.635, 18.02], ['Senja', 69.40, 17.40], ['Skibotn', 69.39, 20.27],
  ['Lyngen', 69.58, 20.22], ['Kilpisjärvi', 69.047, 20.80], ['Alta', 69.968, 23.271], ['Kautokeino', 69.01, 23.04], ['Karasjok', 69.47, 25.51],
  ['Hammerfest', 70.66, 23.68], ['Honningsvåg', 70.98, 25.97], ['Kirkenes', 69.727, 30.05], ['Vadsø', 70.07, 29.75], ['Svolvær', 68.234, 14.568],
  ['Leknes', 68.15, 13.61], ['Andenes', 69.31, 16.12], ['Sortland', 68.70, 15.41], ['Bodø', 67.28, 14.40], ['Saltfjellet', 66.68, 15.35],
  ['Mo i Rana', 66.31, 14.14], ['Enontekiö', 68.38, 23.64], ['Muonio', 67.95, 23.68], ['Levi', 67.80, 24.81], ['Ylläs', 67.55, 24.25],
  ['Saariselkä', 68.42, 27.41], ['Ivalo', 68.66, 27.54], ['Inari', 68.905, 27.03], ['Utsjoki', 69.91, 27.03], ['Rovaniemi', 66.50, 25.73],
  ['Luleå', 65.58, 22.15], ['Pajala', 67.21, 23.37], ['Longyearbyen', 78.22, 15.65],
];
function lugarDe(la, lo) {
  let mejor = null, dm = 1e9;
  for (const [n, a, b] of LUGARES) { const d = Math.hypot((la - a) * 111, (lo - b) * 111 * Math.cos(la * Math.PI / 180)); if (d < dm) { dm = d; mejor = n } }
  return dm <= 8 ? mejor : dm <= 40 ? `${Math.round(dm)} km de ${mejor}` : `${nf(la, 2)}, ${nf(lo, 2)}`;
}
function zonaDe(la, lo) {
  let mejor = null, dm = 1e9;
  for (const z of ZONAS) { const d = Math.hypot((la - z.la) * 111, (lo - z.lo) * 111 * Math.cos(la * Math.PI / 180)); if (d < dm) { dm = d; mejor = z } }
  return dm < 220 ? mejor : null;
}
async function nubes(la, lo) {
  const hoja = $('#hoja'), txt = $('#hojaTxt'); hoja.hidden = false; $('#pista').hidden = true;
  txt.innerHTML = `<h3>Nubes en ${esc(lugarDe(la, lo))}</h3><p class="mut sm">Cargando modelos…</p>`;
  const z = zonaDe(la, lo), ref = z || { m: 'yr', l: 'bx', c: 60, txt: 'Yr (76 % en general)' };
  const vars = 'cloud_cover,cloud_cover_low,cloud_cover_mid';
  const uOM = `https://api.open-meteo.com/v1/forecast?latitude=${la.toFixed(3)}&longitude=${lo.toFixed(3)}&hourly=${vars}&models=${Object.values(OM).join(',')}&forecast_hours=18&timezone=GMT`;
  const uYr = `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${la.toFixed(3)}&lon=${lo.toFixed(3)}`;
  const [om, yr, met] = await Promise.all([getJ(uOM).catch(() => null), getJ(uYr).catch(() => null), metarCerca(la, lo).catch(() => null)]);
  const ref2 = z && ZONAS_AERO[z.z];
  const filas = [];
  const ahora = Date.now() - 3600e3;
  if (om) om.hourly.time.forEach((t, i) => {
    const ms = Date.parse(t + 'Z'); if (ms < ahora) return;
    const f = { t: ms };
    for (const [k, nom] of Object.entries(OM)) f[k] = { t: om.hourly['cloud_cover_' + nom]?.[i], b: om.hourly['cloud_cover_low_' + nom]?.[i], m: om.hourly['cloud_cover_mid_' + nom]?.[i] };
    filas.push(f);
  });
  if (yr) for (const s of yr.properties.timeseries) {
    const ms = Date.parse(s.time), f = filas.find(x => x.t === ms); if (!f) continue;
    const d = s.data.instant.details; f.yr = { t: d.cloud_area_fraction, b: d.cloud_area_fraction_low, m: d.cloud_area_fraction_medium };
  }
  if (!filas.length) { txt.innerHTML = `<h3>Nubes</h3><p>No se pudieron cargar los modelos. Prueba otra vez.</p>`; return }
  const lect = (x, l) => x == null || x.t == null ? null : l === 't' ? x.t : l === 'bx' ? Math.max(x.b ?? 0, x.m ?? 0) : Math.min(100, (x.b ?? 0) + (x.m ?? 0));
  const celda = v => v == null ? '<td class="mut">·</td>' : `<td style="background:rgba(${v < 30 ? '43,212,138' : v < 70 ? '143,156,183' : '60,68,90'},${v < 30 ? .35 - v / 200 : .35})">${Math.round(v)}</td>`;
  const sig = filas.slice(0, 12);
  const prox = sig.slice(0, 6).map(f => lect(f[ref.m], ref.l)).filter(v => v != null);
  const despej = prox.filter(v => v < ref.c).length;
  const nomMod = k => MOD.find(m => m[0] === k)[1];
  const prox2 = ref2 ? sig.slice(0, 6).map(f => lect(f[ref2.m], ref2.l)).filter(v => v != null) : [];
  const despej2 = prox2.filter(v => v < ref2.c).length;
  const sol = alturaSol(Date.now(), la, lo);
  const obsHtml = met ? `<div class="veredicto"><b>Observado ahora</b> en el aeropuerto de ${esc(met.nombre)}${met.dist > 5 ? ` (a ${met.dist} km)` : ''}: <b style="color:${met.obs[0].cob == null ? 'inherit' : met.obs[0].cob <= 2 ? 'var(--ver)' : '#c9cfdd'}">${esc(met.obs[0].txt)}</b> <span class="mut">(parte de las ${met.obs[0].hora})</span>${met.obs.length > 1 ? `<br><span class="mut sm">Antes: ${met.obs.slice(1).map(o => `${o.hora} ${esc(o.txt)}`).join(' · ')}</span>` : ''}</div>` : '';
  txt.innerHTML = `<h3>Nubes en ${esc(lugarDe(la, lo))}</h3>
    <p class="mut sm">Datos de este punto exacto (${nf(la, 2)}, ${nf(lo, 2)})${z ? ` · zona ${esc(z.z)}` : ""}. Más fiable aquí según las webcams: <b style="color:var(--ver)">${esc(ref.txt)}</b>${ref2 ? `; según los aeropuertos: <b style="color:var(--ver)">${esc(ref2.txt)}</b>` : ''}. Celdas: % de nubes ${ref.l === 't' ? 'totales' : 'bajas o medias (la mayor)'} (verde = despejado).</p>
    ${obsHtml}
    <div class="veredicto">${prox.length ? `Próximas 6 h según ${esc(nomMod(ref.m))} (ref. webcams): <b>${despej} de ${prox.length} horas con cielo visible</b>.` : 'Sin datos del modelo de referencia.'}${prox2.length ? `<br>Según ${esc(nomMod(ref2.m))} (ref. aeropuertos): <b>${despej2} de ${prox2.length} horas</b>.${Math.abs(despej - despej2) <= 1 ? ' Las dos referencias coinciden.' : ' Las referencias no coinciden: mira el cielo observado y la tabla.'}` : ''} ${sol > CONFIG.oscuro ? 'Ahora es de día allí.' : ''}</div>
    <div class="tabla"><table><thead><tr><th>Hora</th>${MOD.map(([k, n]) => `<th class="${k === ref.m || k === ref2?.m ? 'mejor' : ''}">${n}</th>`).join('')}</tr></thead>
    <tbody>${sig.map(f => `<tr><td class="h">${hhmm(f.t)}</td>${MOD.map(([k]) => celda(lect(f[k], ref.l))).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="mut sm">Datos: MET Norway (Yr y partes METAR de aeropuertos) y Open-Meteo. Hora de tu móvil.</p>`;
}

/* ---------- cámaras ---------- */
let filtroZona = 'Todas';
function pintarCams() {
  const zs = ['Todas', ...new Set(S.cams.map(c => c.zona))];
  $('#zonas').innerHTML = zs.map(z => `<button class="chip ${z === filtroZona ? 'on' : ''}" data-z="${esc(z)}">${esc(z)}</button>`).join('');
  const orden = ['Abisko-Kiruna', 'Tromsø', 'Finnmark', 'Vesterålen-Narvik', 'Finlandia', 'Bodø-Saltfjellet', 'Svalbard', 'Otras'];
  const lista = S.cams.filter(c => filtroZona === 'Todas' || c.zona === filtroZona);
  let h = '';
  for (const z of orden) {
    const g = lista.filter(c => c.zona === z).sort((a, b) => (b.top ? 1 : 0) - (a.top ? 1 : 0) || (b.acierto ?? -1) - (a.acierto ?? -1));
    if (!g.length) continue;
    h += `<p class="zona">${esc(z)}</p>` + g.map((c, i) => `<div class="cam ${c.top ? 'top' : ''}">
      <b>${esc(c.n)}</b>
      <div class="acc2">${c.tipo === 'imagen' ? `<button class="ver" data-img="${esc(c.url)}">Ver</button>` : ''}<a href="${esc(c.web || c.url)}" target="_blank" rel="noopener">${c.tipo === 'directo' ? 'Directo' : c.tipo === 'youtube' ? 'YouTube' : 'Abrir'}</a></div>
      <span class="meta">${c.allsky ? 'All-sky · ' : ''}${c.acierto != null ? `<span class="acc">acierta ${nf(c.acierto, 0)} %</span>` : 'sin datos propios'}${c.fuente ? `<br><span class="mut">de ${esc(c.fuente)}</span>` : ''}</span></div>`).join('');
  }
  $('#listaCams').innerHTML = h;
}
$('#zonas').addEventListener('click', e => { const b = e.target.closest('[data-z]'); if (!b) return; filtroZona = b.dataset.z; pintarCams() });
$('#listaCams').addEventListener('click', e => {
  const b = e.target.closest('[data-img]'); if (!b) return;
  const card = b.closest('.cam'), img = card.querySelector('img');
  if (img) { img.remove(); b.textContent = 'Ver'; return }
  const i = document.createElement('img'); i.alt = 'Imagen actual de la cámara'; i.loading = 'lazy';
  i.onerror = () => { const p = document.createElement('p'); p.className = 'mut sm'; p.textContent = 'Esta cámara no deja ver su imagen dentro de la app. Pulsa «Abrir».'; i.replaceWith(p) };
  i.src = b.dataset.img + (b.dataset.img.includes('?') ? '&' : '?') + 't=' + Date.now();
  card.appendChild(i); b.textContent = 'Ocultar';
});

/* ---------- Sol: imagen SDO, regiones activas, fulguraciones y previsión (NOAA SWPC) ---------- */
const SOL_IMG = {
  HMIIC: 'Luz visible. Las <b>manchas oscuras</b> son zonas con un campo magnético muy intenso: cuantas más y más grandes, más probabilidad de fulguraciones y eyecciones (CME).',
  HMIBC: 'Magnetograma: blanco y negro son polos magnéticos opuestos. Donde se mezclan mucho, la región es más compleja y más «explosiva».',
  '0193': 'Corona (luz ultravioleta). Las <b>zonas oscuras</b> son agujeros coronales: sueltan viento solar rápido, que llega a la Tierra unos 2–4 días después de pasar por el centro del disco. Las brillantes son regiones activas.',
  '0304': 'Cromosfera. Se ven <b>filamentos</b> (líneas oscuras) y protuberancias en el borde. Si un filamento grande se suelta hacia la Tierra, puede salir una CME.',
};
let solImg = ls.get('solImg') || 'HMIIC', solCargado = 0;
function pintarSolImg() {
  document.querySelectorAll('#solImg button').forEach(b => b.classList.toggle('on', b.dataset.i === solImg));
  $('#solFoto').src = `https://sdo.gsfc.nasa.gov/assets/img/latest/latest_512_${solImg}.jpg?h=${Math.floor(Date.now() / 900e3)}`;
  $('#solCap').innerHTML = SOL_IMG[solImg];
}
document.querySelectorAll('#solImg button').forEach(b => b.addEventListener('click', () => { solImg = b.dataset.i; ls.set('solImg', solImg); pintarSolImg() }));
const diaCorto = t => new Date(t).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'numeric' });
async function cargarSol() {
  pintarSolImg();
  if (Date.now() - solCargado < 30 * 60e3) return;
  solCargado = Date.now();
  const W = 'https://services.swpc.noaa.gov';
  const [reg, fl, pr, out, al] = await Promise.allSettled([getJ(W + '/json/solar_regions.json'), getJ(W + '/json/goes/primary/xray-flares-7-day.json'),
    getJ(W + '/json/solar_probabilities.json'), getT(W + '/text/27-day-outlook.txt'), getJ(W + '/products/alerts.json')]);
  // avisos oficiales de NOAA (los que importan para la aurora), últimas 72 h
  if (al.status === 'fulfilled') {
    const ns = al.value.map(noticiaNOAA).filter(n => n.imp >= 1 && Date.now() - n.t < 72 * 3600e3).sort((a, b) => b.t - a.t).slice(0, 8);
    $('#solNot').innerHTML = (ns.length ? ns.map(n => `<p class="sm noti${n.imp >= 2 ? ' imp' : ''}"><b>${esc(n.tit)}</b><br><span class="mut">${diaCorto(n.t)} ${hhmm(n.t)} · ${esc(n.en || n.cod)}</span></p>`).join('')
      : '<p class="sm" style="margin:0">Sin avisos de NOAA que afecten a la aurora en los últimos 3 días.</p>') +
      '<p class="mut sm" style="margin:8px 0 0">Los importantes (vigilancia de tormenta, llegada de CME, Kp 4+ previsto, fulguración X) te llegan también como notificación.</p>';
  } else $('#solNot').innerHTML = '<p class="mut sm">No se pudieron cargar los avisos de NOAA.</p>';
  if (reg.status === 'fulfilled') {
    const dia = reg.value.reduce((m, r) => r.observed_date > m ? r.observed_date : m, '');
    const rs = reg.value.filter(r => r.observed_date === dia && (r.number_spots > 0 || r.area > 0)).sort((a, b) => (b.area || 0) - (a.area || 0));
    const pos = r => { const lo = r.longitude; return lo == null ? '' : Math.abs(lo) <= 30 ? '<b class="ok">frente a la Tierra</b>' : lo > 30 ? 'entrando por el este' : 'saliendo por el oeste' };
    $('#solReg').innerHTML = rs.length ? `<div class="tabla"><table><tr><th>Región</th><th>Posición</th><th>Manchas</th><th>Área</th><th>Prob. M / X</th></tr>${rs.map(r =>
      `<tr><td class="h">${r.region}</td><td>${esc(r.location)}<br><span class="mut">${pos(r)}</span></td><td>${r.number_spots ?? '—'}</td><td>${r.area ?? '—'}</td><td>${r.m_flare_probability ?? 0} % / ${r.x_flare_probability ?? 0} %</td></tr>`).join('')}</table></div>
      <p class="mut sm" style="margin:8px 0 0">Datos del ${new Date(dia).toLocaleDateString('es-ES')}. El Sol gira de este a oeste (~13° al día): las regiones del este irán quedando frente a la Tierra en los próximos días. Una eyección que sale de una región <b>frente a la Tierra</b> es la que puede llegar (1–3 días después) y dar una tormenta.</p>`
      : '<p class="sm">Hoy no hay regiones con manchas.</p>';
  } else $('#solReg').innerHTML = '<p class="mut sm">No se pudieron cargar las regiones.</p>';
  // fulguraciones: últimas 24 h y 7 días
  let hfl = '';
  if (fl.status === 'fulfilled') {
    const ahora = Date.now(), cls = f => (f.max_class || '?')[0];
    const cuenta = arr => ['C', 'M', 'X'].map(c => `<span class="fl ${c}">${c} ${arr.filter(f => cls(f) === c).length}</span>`).join('');
    const d1 = fl.value.filter(f => ahora - Date.parse(f.max_time) < 86400e3);
    const fuertes = fl.value.filter(f => 'MX'.includes(cls(f))).sort((a, b) => Date.parse(b.max_time) - Date.parse(a.max_time)).slice(0, 6);
    const mayor = d1.reduce((m, f) => !m || f.max_xrlong > m.max_xrlong ? f : m, null);
    hfl = `<p class="sm" style="margin:0">Últimas 24 h: ${cuenta(d1)}${mayor ? ` · la mayor <b>${esc(mayor.max_class)}</b> a las ${hhmm(Date.parse(mayor.max_time))}` : ''}</p>
      <p class="sm" style="margin:6px 0 0">Últimos 7 días: ${cuenta(fl.value)}</p>
      ${fuertes.length ? `<p class="sm" style="margin:6px 0 0">Fuertes recientes: ${fuertes.map(f => `<b>${esc(f.max_class)}</b> ${diaCorto(Date.parse(f.max_time))} ${hhmm(Date.parse(f.max_time))}`).join(' · ')}</p>` : ''}`;
  }
  if (pr.status === 'fulfilled' && pr.value.length) {
    const p = pr.value.reduce((m, r) => r.date > m.date ? r : m);
    hfl += `<p class="sm" style="margin:8px 0 0">Probabilidad de fulguración hoy (NOAA): C ${p.c_class_1_day} % · <b>M ${p.m_class_1_day} %</b> · <b>X ${p.x_class_1_day} %</b></p>`;
  }
  $('#solFl').innerHTML = (hfl || '<p class="mut sm">No se pudieron cargar las fulguraciones.</p>') +
    '<p class="mut sm" style="margin:8px 0 0">Clases de menor a mayor: C (pequeña), M (media), X (fuerte). Una M o X en una región frente a la Tierra puede lanzar una CME: si llega, suele hacerlo 1–3 días después y es cuando hay auroras fuertes.</p>';
  // previsión: Kp de 3 días (por bloques) + Kp máximo por día de la previsión de 27 días
  let hp = ''; if (!S.kpF?.length) await cargarKp().catch(() => { });
  if (S.kpF?.length) {
    const porDia = {}; for (const r of S.kpF.filter(r => r.prev)) { const k = new Date(r.t).setHours(0, 0, 0, 0); porDia[k] = Math.max(porDia[k] ?? 0, r.kp) }
    hp += `<p class="sm" style="margin:0"><b>Próximas 72 h</b> (Kp máx por día): ${Object.entries(porDia).slice(0, 3).map(([d, k]) => `${diaCorto(+d)} <b class="kpn n${nivel('kp', k)}">${nf(k, 1)}</b>`).join(' · ')}</p>`;
  }
  if (out.status === 'fulfilled') {
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const dias = [...out.value.matchAll(/^(\d{4} \w{3} \d{2})\s+(\d+)\s+(\d+)\s+(\d+)\s*$/gm)].map(m => { const [a, mes, d] = m[1].split(' '); return { t: Date.UTC(+a, 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(mes) / 3, +d), kp: +m[4] } }).filter(d => d.t >= hoy).slice(0, 21);
    hp += `<p class="sm" style="margin:10px 0 4px"><b>Próximas 3 semanas</b> (Kp máx previsto por día)</p>
      <div class="kpdias">${dias.map(d => `<div class="kpd n${nivel('kp', d.kp)}" title="${diaCorto(d.t)}: Kp ${d.kp}"><i style="height:${Math.max(6, d.kp / 6 * 70)}%"></i><b>${d.kp}</b><small>${new Date(d.t).getDate()}</small></div>`).join('')}</div>
      <p class="mut sm" style="margin:8px 0 0">Previsión de NOAA basada en que el Sol gira cada 27 días: los agujeros coronales y regiones que dieron actividad suelen volver. No ve las CME que aún no han salido. En Laponia, Kp 2 ya es buena noche y 4 o más, muy buena (colores como la escala).</p>`;
  }
  $('#solPrev').innerHTML = hp || '<p class="mut sm">No se pudo cargar la previsión.</p>';
}

/* ---------- info ---------- */
const topic = $('#topic');
topic.value = ls.get('ntfy') || '';
const linkNtfy = () => { $('#abrirNtfy').href = topic.value.trim() ? 'https://ntfy.sh/' + encodeURIComponent(topic.value.trim()) : 'https://ntfy.sh/app' };
topic.addEventListener('input', () => { ls.set('ntfy', topic.value.trim()); linkNtfy() }); linkNtfy();
// Puntos de las cámaras (se rellenan cuando llega webcams.json, aunque el mapa se abra antes)
function ponerCams() {
  if (!capaCams) return; capaCams.clearLayers();
  for (const c of S.cams) L.circleMarker([c.lat, c.lng], { radius: c.top ? 7 : 5, color: '#070b16', weight: 2, fillColor: c.top ? '#2bd48a' : '#eaf0fa', fillOpacity: .95 })
    .bindPopup(`<b>${esc(c.n)}</b><br>${esc(c.zona)}${c.acierto != null ? ` · acierta ${nf(c.acierto, 0)} %` : ''}<br><a href="${esc(c.web || c.url)}" target="_blank" rel="noopener">Abrir cámara</a>`).addTo(capaCams);
}
$('#version').textContent = 'JR Borealis ' + VERSION;

/* ---------- arranque ---------- */
(async () => {
  ir(location.hash.slice(1));
  try { S.T = await getJ('data/tabla_newell.json') } catch (e) { console.error(e) }
  try { S.cams = await getJ('data/webcams.json'); pintarCams(); ponerCams() } catch (e) { console.error(e) }
  await refrescar(true);
  setInterval(() => refrescar(false), 60e3);
  setInterval(() => refrescar(true), 5 * 60e3);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - S.t > 60e3) refrescar(true) });
  addEventListener('resize', () => S.e && pintarAhora());
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
