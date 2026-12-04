// Tarea de avisos: la ejecuta GitHub Actions cada 10 min por la noche.
// Lee NOAA + magnetómetro de Abisko, calcula el estado con el mismo modelo que la web
// y manda una notificación a ntfy si toca (sin repetir el mismo aviso seguido).
import { readFile } from 'node:fs/promises';
import { unirViento, parseIaga, estadoAbk, estado, avisos, CONFIG } from '../js/modelo.mjs';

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
let abk = null;
try {
  const d = new Date(Date.now() - 2 * 86400e3).toISOString().slice(0, 10);
  abk = estadoAbk(parseIaga(await get(`https://imag-data.bgs.ac.uk/GIN_V1/GINServices?Request=GetData&observatoryIagaCode=ABK&samplesPerDay=minute&dataStartDate=${d}&dataDuration=3&format=iaga2002`, 'text')));
} catch (e) { console.log('ABK no disponible:', e.message) }

const e = estado(T, viento, abk);
const lista = avisos(e, abk);
console.log(JSON.stringify({ nivel: e.nivel, titulo: e.titulo, hz: e.hz.map(x => [x.h, x.p, x.oscuro]), abk: abk && { dx: abk.dx, max1h: abk.max1h, max10: abk.max10 }, avisos: lista.map(a => a.tipo) }));
if (!lista.length) process.exit(0);
if (!TOPIC) { console.log('Sin NTFY_TOPIC: no se envía nada'); process.exit(0) }

// Qué se ha mandado ya (ntfy guarda los mensajes 12 h)
let enviados = [];
try { enviados = (await get(`https://ntfy.sh/${encodeURIComponent(TOPIC)}/json?poll=1&since=3h`, 'text')).split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(m => m.event === 'message') }
catch (e) { console.log('No se pudo leer el historial de ntfy:', e.message) }
const ahora = Date.now() / 1000;
// Solo el aviso más urgente que no se haya mandado hace poco
for (const a of lista) {
  const ya = enviados.some(m => (m.tags || []).includes(a.tipo) && ahora - m.time < CONFIG.repetir[a.tipo] * 60);
  if (ya) continue;
  const r = await fetch('https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json', ...UA },
    body: JSON.stringify({ topic: TOPIC, title: a.titulo, message: a.texto, priority: a.prio, tags: [a.tipo, a.tipo === 'ahora' ? 'rotating_light' : 'milky_way'], click: WEB }) });
  console.log('Enviado', a.tipo, r.status);
  break;
}
