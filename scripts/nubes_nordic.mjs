// Nubes totales de MET Nordic (1 km, MET Noruega) cada 4 km sobre Laponia y el norte de Noruega.
// Una sola petición OPeNDAP al servidor THREDDS de MET Noruega (gratis, CC BY 4.0).
// Se guarda en la rejilla original (proyección cónica de Lambert); la web convierte lat/lon -> x/y.
// Formato: un carácter por celda = '0' + round(nubes% / 2) (0-50), '~' = sin dato.
import { writeFile, mkdir } from 'node:fs/promises';

const BASE = 'https://thredds.met.no/thredds/dodsC/metpplatest/met_forecast_1_0km_nordic_latest.nc';
const UA = { 'User-Agent': 'aurora-live/1.0 (personal non-commercial use)' };
const Y = [1380, 2160], X = [660, 1660], PASO = 4, HORAS = 16;
const enc = q => q.replace(/\[/g, '%5B').replace(/\]/g, '%5D');
async function texto(q) {
  for (let i = 1; ; i++) {
    try { const r = await fetch(BASE + '.ascii?' + enc(q), { headers: UA }); if (!r.ok) throw new Error(r.status); return await r.text() }
    catch (e) { if (i >= 3) throw e; console.log('Reintento', i, e.message); await new Promise(s => setTimeout(s, 20000 * i)) }
  }
}
const numeros = s => s.split(',').map(Number);

// 1) tiempos y coordenadas de la rejilla
const cab = await texto(`time,x[${X[0]}:${PASO}:${X[1]}],y[${Y[0]}:${PASO}:${Y[1]}]`);
const bloque = nombre => { const m = cab.match(new RegExp(`^${nombre}\\[\\d+\\]\\n([^\\n]+)`, 'm')); return numeros(m[1]) };
const tiempos = bloque('time').map(s => s * 1000), xs = bloque('x'), ys = bloque('y');
const ahora = Date.now(), t0i = Math.max(0, tiempos.findIndex(t => t > ahora - 3600e3)), t1i = Math.min(tiempos.length - 1, t0i + HORAS - 1);
console.log(`MET Nordic: ${tiempos.length} horas, uso ${t0i}-${t1i}; rejilla ${ys.length}×${xs.length}`);

// 2) nubes
const txt = await texto(`cloud_area_fraction[${t0i}:1:${t1i}][${Y[0]}:${PASO}:${Y[1]}][${X[0]}:${PASO}:${X[1]}]`);
const nh = t1i - t0i + 1, n = ys.length * xs.length, v = new Array(nh * n).fill('~');
let filas = 0;
for (const l of txt.split('\n')) {
  const m = l.match(/^\[(\d+)\]\[(\d+)\], (.*)$/); if (!m) continue;
  const h = +m[1], j = +m[2], vals = numeros(m[3]);
  vals.forEach((x, i) => { if (x >= 0 && x <= 1.0001) v[h * n + j * xs.length + i] = String.fromCharCode(48 + Math.round(x * 50)) });
  filas++;
}
if (filas !== nh * ys.length) throw new Error(`Esperaba ${nh * ys.length} filas y llegaron ${filas}`);
const out = { gen: new Date().toISOString(), fuente: 'MET Nordic 1 km (MET Norway, CC BY 4.0), cada 4 km',
  proj: { lat0: 63, lon0: 15, lat1: 63, R: 6371000 }, x0: xs[0], dx: xs[1] - xs[0], nx: xs.length, y0: ys[0], dy: ys[1] - ys[0], ny: ys.length,
  t0: tiempos[t0i], nh, v: v.join('') };
await mkdir('salida', { recursive: true });
await writeFile('salida/nubes_nordic.json', JSON.stringify(out));
console.log('Escrito salida/nubes_nordic.json', JSON.stringify(out).length, 'bytes; vacías', v.filter(c => c === '~').length);
