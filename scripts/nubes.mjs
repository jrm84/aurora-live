// Rejilla fina de nubes para el mapa (la ejecuta GitHub Actions 4 veces al día).
// Pide a Open-Meteo el modelo MET Nordic (metno_seamless) en ~1.300 puntos sobre Laponia y el norte de Noruega,
// en tandas para respetar su límite por minuto, y escribe un JSON compacto (bytes 0-100, 255 = sin dato, en base64).
import { writeFile, mkdir } from 'node:fs/promises';

const R = { la0: 65.6, la1: 71.6, dla: 0.2, lo0: 10.0, lo1: 31.6, dlo: 0.4 };
const HORAS = 24, TANDA = 150, PAUSA = 20000;
const UA = { 'User-Agent': 'aurora-live/1.0 (personal non-commercial use)' };
const ny = Math.round((R.la1 - R.la0) / R.dla) + 1, nx = Math.round((R.lo1 - R.lo0) / R.dlo) + 1;
const puntos = [];
for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) puntos.push([+(R.la0 + j * R.dla).toFixed(2), +(R.lo0 + i * R.dlo).toFixed(2)]);
console.log(`Rejilla ${ny}×${nx} = ${puntos.length} puntos`);

const espera = ms => new Promise(s => setTimeout(s, ms));
async function pedir(trozo) {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${trozo.map(p => p[0]).join(',')}&longitude=${trozo.map(p => p[1]).join(',')}` +
    `&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid&models=metno_seamless&forecast_hours=${HORAS + 1}&timezone=GMT`;
  for (let i = 1; ; i++) {
    try { const r = await fetch(u, { headers: UA }); if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 120)); const j = await r.json(); return Array.isArray(j) ? j : [j] }
    catch (e) { if (i >= 4) throw e; console.log('Reintento', i, e.message); await espera(30000 * i) }
  }
}

const res = [];
for (let k = 0; k < puntos.length; k += TANDA) {
  if (k) await espera(PAUSA);
  res.push(...await pedir(puntos.slice(k, k + TANDA)));
  console.log(`${Math.min(k + TANDA, puntos.length)}/${puntos.length}`);
}
const tiempos = res[0].hourly.time.map(t => Date.parse(t + 'Z'));
const nh = tiempos.length, n = ny * nx;
const capa = clave => {
  const a = new Uint8Array(nh * n).fill(255);
  res.forEach((p, idx) => { const s = p.hourly[clave]; for (let h = 0; h < nh; h++) { const v = s?.[h]; if (v != null) a[h * n + idx] = Math.max(0, Math.min(100, Math.round(v))) } });
  return Buffer.from(a).toString('base64');
};
const out = { gen: new Date().toISOString(), modelo: 'MET Nordic (metno_seamless) vía Open-Meteo', la0: R.la0, dla: R.dla, ny, lo0: R.lo0, dlo: R.dlo, nx, t0: tiempos[0], nh,
  b: capa('cloud_cover_low'), m: capa('cloud_cover_mid'), t: capa('cloud_cover') };
await mkdir('salida', { recursive: true });
await writeFile('salida/nubes.json', JSON.stringify(out));
console.log('Escrito salida/nubes.json', JSON.stringify(out).length, 'bytes');
