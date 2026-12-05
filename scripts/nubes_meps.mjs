// Nubes bajas y medias de MEPS (2,5 km, MET Noruega) cada 5 km sobre Laponia y el norte de Noruega.
// MET Nordic solo da nubes totales; MEPS separa bajas / medias / altas. OPeNDAP del THREDDS de MET Noruega (gratis, CC BY 4.0).
// Se guarda en la rejilla original (cónica de Lambert a 63,3°N); la web convierte lat/lon -> x/y.
// Formato: un carácter por celda = '0' + round(nubes% / 2) (0-50), '~' = sin dato. Campos b (bajas) y m (medias).
import { writeFile, mkdir } from 'node:fs/promises';

const RAIZ = 'https://thredds.met.no/thredds';
const UA = { 'User-Agent': 'aurora-live/1.0 (personal non-commercial use)' };
const Y = [632, 948], X = [326, 730], PASO = 2, HORAS = 16;
const enc = q => q.replace(/\[/g, '%5B').replace(/\]/g, '%5D');
const espera = ms => new Promise(s => setTimeout(s, ms));
async function texto(url) {
  for (let i = 1; ; i++) {
    try { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(r.status); return await r.text() }
    catch (e) { if (i >= 3) throw e; console.log('Reintento', i, e.message); await espera(20000 * i) }
  }
}
const numeros = s => s.split(',').map(Number);

// 1) últimas pasadas deterministas (cada 3 h); la más nueva puede estar a medio escribir, así que se prueban varias
const cat = await texto(`${RAIZ}/catalog/mepslatest/catalog.xml`);
const pasadas = [...new Set(cat.match(/meps_det_2_5km_\d{8}T\d{2}Z\.ncml/g) || [])].sort().reverse().slice(0, 3);
if (!pasadas.length) throw new Error('No hay pasadas de MEPS en el catálogo');

let out = null;
for (const p of pasadas) {
  try { out = await leer(`${RAIZ}/dodsC/mepslatest/${p}`, p); break }
  catch (e) { console.log('Falla', p, e.message) }
}
if (!out) throw new Error('Ninguna pasada de MEPS sirvió');
await mkdir('salida', { recursive: true });
await writeFile('salida/nubes_meps.json', JSON.stringify(out));
console.log('Escrito salida/nubes_meps.json', JSON.stringify(out).length, 'bytes');

async function leer(BASE, nombre) {
  const sel = `[${Y[0]}:${PASO}:${Y[1]}][${X[0]}:${PASO}:${X[1]}]`;
  const cab = await texto(BASE + '.ascii?' + enc(`time,x[${X[0]}:${PASO}:${X[1]}],y[${Y[0]}:${PASO}:${Y[1]}]`));
  const bloque = n => { const m = cab.match(new RegExp(`^${n}\\[\\d+\\]\\n([^\\n]+)`, 'm')); return numeros(m[1]) };
  const tiempos = bloque('time').map(s => s * 1000), xs = bloque('x'), ys = bloque('y');
  const ahora = Date.now(), t0i = tiempos.findIndex(t => t > ahora - 3600e3);
  if (t0i < 0) throw new Error('pasada vieja');
  const t1i = Math.min(tiempos.length - 1, t0i + HORAS - 1), nh = t1i - t0i + 1, n = ys.length * xs.length;
  console.log(`MEPS ${nombre}: ${tiempos.length} horas, uso ${t0i}-${t1i}; rejilla ${ys.length}×${xs.length}`);
  const capa = async v => {
    const txt = await texto(BASE + '.ascii?' + enc(`${v}[${t0i}:1:${t1i}][0]${sel}`));
    const a = new Array(nh * n).fill('~'); let filas = 0, nulas = 0;
    for (const l of txt.split('\n')) {
      const m = l.match(/^\[(\d+)\]\[0\]\[(\d+)\], (.*)$/); if (!m) continue;
      const h = +m[1], j = +m[2];
      numeros(m[3]).forEach((x, i) => { if (x >= 0 && x <= 1.0001) a[h * n + j * xs.length + i] = String.fromCharCode(48 + Math.round(x * 50)); else nulas++ });
      filas++;
    }
    if (filas !== nh * ys.length) throw new Error(`${v}: esperaba ${nh * ys.length} filas y llegaron ${filas}`);
    if (nulas > n * nh / 4) throw new Error(`${v}: demasiadas celdas sin dato (${nulas})`);
    return a.join('');
  };
  const b = await capa('low_type_cloud_area_fraction');
  await espera(3000);
  const m = await capa('medium_type_cloud_area_fraction');
  return { gen: new Date().toISOString(), pasada: nombre, fuente: 'MEPS 2,5 km (MET Norway, CC BY 4.0), cada 5 km',
    proj: { lat0: 63.3, lon0: 15, lat1: 63.3, R: 6371000 }, x0: xs[0], dx: xs[1] - xs[0], nx: xs.length, y0: ys[0], dy: ys[1] - ys[0], ny: ys.length,
    t0: tiempos[t0i], nh, b, m };
}
