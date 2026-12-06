#!/usr/bin/env bash
# Añade salida/fila.csv al CSV del mes en la rama "registro".
[ -f salida/fila.csv ] || exit 0
url="https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"
rm -rf reg
if ! git clone -q --depth 1 -b registro "$url" reg 2>/dev/null; then mkdir reg && cd reg && git init -q -b registro && git remote add origin "$url" && cd ..; fi
cd reg
f="$(date -u +%Y-%m).csv"
[ -f "$f" ] || echo "t_utc,bt,bz,by,v,n,bz_min10,newell10,newell60_tierra,abk_dx,abk_max10,kir_dx,kir_max10,hp,hp_prev,p30,p60,p120,nivel,oscuro,sub,pre,avisos" > "$f"
cat ../salida/fila.csv >> "$f"
git add "$f"
git -c user.name="aurora-live-bot" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" commit -qm "Registro $(date -u +%FT%H:%MZ)"
git push -q origin registro || echo "No se pudo guardar el registro"
cd .. && rm -rf reg
