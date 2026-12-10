// Referencias diarias para verificar noches aunque el PC esté apagado (desde 2026-12-10).
// Uso: node scripts/referencias.mjs <carpeta>   (la carpeta es la copia de la rama "registro")
//  - referencias/metar-YYYY-MM.csv: nubes OBSERVADAS en aeropuertos de la zona (archivo METAR de IEM).
//  - referencias/keogramas-YYYY-MM.csv: qué keogramas de cielo completo hay en el archivo de FMI/SGO.
//    Solo se guarda el enlace: las imágenes son datos brutos que FMI pide no publicar, y siguen en su archivo.
// Revisa siempre los últimos 4 días, así una ejecución perdida o un keograma que FMI sube tarde se recuperan.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const UA = 'aurora-live/1.0 (personal non-commercial use)';
const DIR = join(process.argv[2] || '.', 'referencias');
const DIAS = Number(process.env.DIAS) || 4;   // DIAS=30 para rellenar hacia atrás
// Aeropuerto → zona de cámaras que representa
const ESTACIONES = {
  ESNQ: 'Kiruna', ESNG: 'Gällivare', ENTC: 'Tromsø', ENDU: 'Bardufoss', ENEV: 'Evenes (Narvik/Harstad)',
  ENAN: 'Andøya', ENBO: 'Bodø', ENAT: 'Alta', EFIV: 'Ivalo', EFKT: 'Kittilä (Levi)', ENSB: 'Longyearbyen',
};
const COB = { SKC: 0, CLR: 0, NSC: 0, NCD: 0, FEW: 1, SCT: 2, BKN: 3, OVC: 4, VV: 4 };

const hoy = new Date();
const desde = new Date(hoy.getTime() - DIAS * 864e5);
const ymd = d => d.toISOString().slice(0, 10);

async function get(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
}

// Une filas nuevas con las del fichero del mes (clave = primeras columnas), ordena y guarda.
function guardar(nombre, cab, filas, nClave) {
  const porMes = {};
  for (const f of filas) (porMes[f[0].slice(0, 7)] ??= []).push(f);
  for (const [mes, nuevas] of Object.entries(porMes)) {
    const ruta = join(DIR, `${nombre}-${mes}.csv`);
    const m = new Map();
    if (existsSync(ruta)) for (const l of readFileSync(ruta, 'utf8').trim().split('\n').slice(1)) {
      const c = l.split(','); m.set(c.slice(0, nClave).join(','), l);
    }
    for (const f of nuevas) m.set(f.slice(0, nClave).join(','), f.join(','));
    const ord = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(e => e[1]);
    writeFileSync(ruta, [cab, ...ord].join('\n') + '\n');
    console.log(`${ruta}: ${nuevas.length} filas revisadas, ${ord.length} en total`);
  }
}

async function metar() {
  const q = new URLSearchParams({ data: 'metar', tz: 'Etc/UTC', format: 'onlycomma', missing: 'empty', trace: 'empty',
    year1: desde.getUTCFullYear(), month1: desde.getUTCMonth() + 1, day1: desde.getUTCDate() });
  for (const s of Object.keys(ESTACIONES)) q.append('station', s);
  // day2 es exclusivo: se pide hasta mañana para incluir lo de hoy
  const fin = new Date(hoy.getTime() + 864e5);
  q.set('year2', fin.getUTCFullYear()); q.set('month2', fin.getUTCMonth() + 1); q.set('day2', fin.getUTCDate());
  const txt = await get(`https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?${q}`);
  const filas = [];
  for (const l of txt.trim().split('\n').slice(1)) {
    const [est, valid, raw = ''] = l.split(',');
    if (!ESTACIONES[est] || !valid) continue;
    const cuerpo = raw.replace(/\s+(RMK|TEMPO|BECMG|NOSIG)\b.*$/, '');
    const capas = [...cuerpo.matchAll(/\b(FEW|SCT|BKN|OVC|VV)(\d{3}|\/\/\/)/g)].map(m => `${m[1]}${m[2]}`);
    let cob = /\b(CAVOK|NSC|NCD|SKC|CLR)\b/.test(cuerpo) ? 0 : null;
    for (const c of capas) cob = Math.max(cob ?? 0, COB[c.replace(/\d+|\/+/g, '')]);
    const cielo = cob == null ? '' : cob <= 1 ? 'despejado' : cob === 2 ? 'parcial' : 'tapado';
    const vis = /\bCAVOK\b/.test(cuerpo) ? '9999' : (cuerpo.match(/\s(\d{4})\s/) || [])[1] || '';
    const tiempo = (cuerpo.match(/\s([-+]?(?:VC)?(?:SH|TS|FZ|BL|DR|MI|BC)?(?:SN|RA|DZ|SG|PL|GR|GS|BR|FG|HZ|UP)+)\b/g) || []).map(s => s.trim()).join(' ');
    filas.push([`${valid.replace(' ', 'T')}Z`, est, cob ?? '', cielo, capas.join(' '), vis, tiempo, `"${raw.trim()}"`]);
  }
  // clave = t_utc + estación; se agrupa por el mes de t_utc
  guardar('metar', 't_utc,estacion,cobertura_max,cielo,capas,visibilidad_m,tiempo,metar', filas, 2);
}

async function keogramas() {
  const meses = new Set([desde, hoy].map(d => d.toLocaleString('en', { month: 'short', timeZone: 'UTC' }).toLowerCase() + String(d.getUTCFullYear()).slice(2)));
  const filas = [];
  for (const m of meses) {
    const base = 'https://space.fmi.fi/MIRACLE/ASC/ASC_keograms/';
    let html;   // FMI no siempre tiene la página de cada mes
    try { html = await get(`${base}keograms_${m}.shtml`); } catch (e) { console.log(`keogramas ${m}: ${e.message}`); continue; }
    for (const x of html.matchAll(/([A-Z]{3})\.(\d{4})\/\1_(\d{2})(\d{2})(\d{2})\.jpg/gi)) {
      const fecha = `20${x[3]}-${x[4]}-${x[5]}`;
      if (fecha < ymd(desde)) continue;
      filas.push([fecha, x[1].toUpperCase(), base + x[0]]);
    }
  }
  guardar('keogramas', 'noche,estacion,url', [...new Map(filas.map(f => [f.join(), f])).values()], 2);
}

mkdirSync(DIR, { recursive: true });
let fallos = 0;
for (const [n, fn] of [['METAR', metar], ['keogramas', keogramas]]) {
  try { await fn(); } catch (e) { fallos++; console.log(`${n} falló: ${e.message}`); }
}
process.exitCode = fallos === 2 ? 1 : 0;
