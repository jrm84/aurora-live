// Tarea de avisos: la ejecuta GitHub Actions cada 10 min por la noche.
// Lee NOAA + magnetómetro de Abisko, calcula el estado con el mismo modelo que la web
// y manda una notificación a ntfy si toca (sin repetir el mismo aviso seguido).
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { unirViento, parseIaga, estadoAbk, estado, avisos, CONFIG, parseHP, subtormenta, noticiaNOAA, preaviso, media } from '../js/modelo.mjs';

const TOPIC = (process.env.NTFY_TOPIC || '').trim();
const WEB = process.env.WEB_URL || 'https://jrm84.github.io/aurora-live/';
const UA = { 'User-Agent': 'aurora-live/1.0 (personal non-commercial use)' };
// NOAA a veces sirve el JSON cortado: se reintenta hasta 3 veces.
const get = async (u, tipo = 'json') => {
  for (let i = 1; ; i++) {
    try { const r = await fetch(u, { headers: UA }); if (!r.ok) throw new Error(`${r.status}`); const t = await r.text(); return tipo === 'json' ? JSON.parse(t) : t }
    catch (e) { if (i >= 3) throw new Error(`${e.message.slice(0, 80)} en ${u.split('?')[0]}`); await new Promise(s => setTimeout(s, 4000 * i)) }
  }
};

const T = JSON.parse(await readFile(new URL('../data/tabla_newell.json', import.meta.url)));
const [mag, wind] = await Promise.all([get('https://services.swpc.noaa.gov/json/rtsw/rtsw_mag_1m.json'), get('https://services.swpc.noaa.gov/json/rtsw/rtsw_wind_1m.json')]);
const viento = unirViento(mag, wind);
const d = new Date(Date.now() - 2 * 86400e3).toISOString().slice(0, 10);
const urlMag = c => `https://imag-data.bgs.ac.uk/GIN_V1/GINServices?Request=GetData&observatoryIagaCode=${c}&samplesPerDay=minute&dataStartDate=${d}&dataDuration=3&format=iaga2002`;
const opc = async (nombre, f) => { try { return await f() } catch (e) { console.log(nombre, 'no disponible:', e.message); return null } };
const [abk, kir, hp, alertas] = await Promise.all([
  opc('ABK', async () => estadoAbk(parseIaga(await get(urlMag('ABK'), 'text')))),
  opc('KIR', async () => estadoAbk(parseIaga(await get(urlMag('KIR'), 'text')))),
  opc('HP', async () => parseHP(await get('https://services.swpc.noaa.gov/text/aurora-nowcast-hemi-power.txt', 'text'))),
  opc('Alertas NOAA', () => get('https://services.swpc.noaa.gov/products/alerts.json')),
]);

const e = estado(T, viento, abk);
const sub = subtormenta(abk, kir);
const pre = preaviso(viento, abk, Date.now(), kir);
const lista = avisos(e, abk, Date.now(), { hp, sub, pre, kir });
// noticias oficiales de NOAA importantes para la aurora, de las últimas 12 h
const noticias = (alertas || []).map(noticiaNOAA).filter(n => n.imp >= 2 && Date.now() - n.t < 12 * 3600e3).sort((a, b) => a.t - b.t);
console.log(JSON.stringify({ nivel: e.nivel, titulo: e.titulo, hz: e.hz.map(x => [x.h, x.p, x.oscuro]), abk: abk && { dx: abk.dx, max1h: abk.max1h, max10: abk.max10 },
  kir: kir && { dx: kir.dx, max10: kir.max10 }, hp: hp && { n: hp.n, prev: hp.prev }, sub, pre, avisos: lista.map(a => a.tipo), noticias: noticias.map(n => n.id + ' ' + n.tit) }));
// Registro cada 10 min (lo publica el workflow en la rama "registro", un CSV por mes)
{
  const u = viento.at(-1) || {}, ahora = Date.now(), r1 = x => x == null || Number.isNaN(x) ? '' : Math.round(x * 10) / 10;
  const ult10 = viento.filter(o => o.t > ahora - 10 * 60e3);
  const bzs = ult10.filter(o => o.bz != null).map(o => o.bz), bzMin = bzs.length ? Math.min(...bzs) : null;
  const viaje = (u.v ? 1.5e6 / u.v / 60 : 60) * 60e3, tRef = Math.min(ahora - viaje, u.t ?? ahora);
  const fila = [new Date(ahora).toISOString().slice(0, 16) + 'Z', r1(u.bt), r1(u.bz), r1(u.by), r1(u.v), r1(u.n), r1(bzMin),
    r1(media(viento, ahora - 10 * 60e3, ahora, 'ne').m), r1(media(viento, tRef - 60 * 60e3, tRef, 'ne').m),
    abk?.dx ?? '', abk?.max10 ?? '', kir?.dx ?? '', kir?.max10 ?? '', hp?.n ?? '', hp?.prev ?? '',
    ...e.hz.map(x => x.p ?? ''), e.nivel, e.oscuro ? 1 : 0, sub ? 1 : 0, pre ? 1 : 0, lista.map(a => a.tipo).join('+')];
  await mkdir(new URL('../salida/', import.meta.url), { recursive: true });
  await writeFile(new URL('../salida/fila.csv', import.meta.url), fila.join(',') + '\n');
}
if (!lista.length && !noticias.length) process.exit(0);
if (!TOPIC) { console.log('Sin NTFY_TOPIC: no se envía nada'); process.exit(0) }

// Qué se ha mandado ya (ntfy guarda los mensajes 12 h)
let enviados = [];
try { enviados = (await get(`https://ntfy.sh/${encodeURIComponent(TOPIC)}/json?poll=1&since=12h`, 'text')).split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(m => m.event === 'message') }
catch (e) { console.log('No se pudo leer el historial de ntfy:', e.message) }
const ahora = Date.now() / 1000;

// Noticias NOAA: cada una se manda una sola vez (etiqueta con su código y número de serie)
for (const n of noticias.slice(-2)) {
  const tag = 'noaa-' + n.id;
  if (enviados.some(m => (m.tags || []).includes(tag))) continue;
  const r = await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json', ...UA },
    body: JSON.stringify({ topic: TOPIC, title: 'NOAA: ' + n.tit, message: `${n.en}\nEmitido ${new Date(n.t).toLocaleString('es-ES', { timeZone: 'Europe/Stockholm', dateStyle: 'short', timeStyle: 'short' })} (hora de Suecia). Más en la pestaña Sol.`,
      priority: 4, tags: [tag, 'noaa', 'sunny'], click: WEB + '#sol' }) });
  console.log('Noticia enviada', n.id, r.status);
}
// Solo el aviso más urgente que no se haya mandado hace poco
for (const a of lista) {
  // No repetir, ni mandar uno menos urgente después de otro más urgente reciente:
  // «ya en marcha» tras «¡Sal ya!», o «en 2 h» tras «en 1 h» / «en 30 min» (el 10 dic llegaron 30 min → 1 h → 2 h, al revés).
  const MAS = { ya: ['ahora'], h30: ['ahora', 'ya', 'sub'], h60: ['ahora', 'ya', 'sub', 'h30'], h120: ['ahora', 'ya', 'sub', 'h30', 'h60'], p120: ['ahora', 'ya', 'sub', 'h30', 'h60', 'h120', 'pre'] };
  const ya = enviados.some(m => [a.tipo, ...(MAS[a.tipo] || [])].some(t => (m.tags || []).includes(t)) && ahora - m.time < CONFIG.repetir[a.tipo] * 60);
  if (ya) continue;
  const r = await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json', ...UA },
    body: JSON.stringify({ topic: TOPIC, title: a.titulo, message: a.texto, priority: a.prio, tags: [a.tipo, a.tipo === 'ahora' || a.tipo === 'sub' ? 'rotating_light' : a.tipo === 'pre' || a.tipo === 'p120' ? 'warning' : 'milky_way'], click: WEB }) });
  console.log('Enviado', a.tipo, r.status);
  break;
}
