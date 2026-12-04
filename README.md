# Aurora Live

Web instalable (PWA) para seguir la aurora en Laponia desde el móvil:

- **Ahora**: viento solar en directo (NOAA, 1 min), magnetómetro de Abisko y probabilidad de aurora a 30 min, 1 h y 2 h.
- **Mapa**: óvalo auroral de NOAA (OVATION), webcams y, tocando cualquier punto, las nubes por horas de 7 modelos, marcando el más fiable en esa zona.
- **Cámaras**: lista por zonas, con cuánto acierta cada una según nuestros escaneos.
- **Avisos**: `scripts/avisos.mjs` se ejecuta en GitHub Actions cada 10 min por la noche y manda notificaciones a ntfy (canal en el secreto `NTFY_TOPIC`).

El modelo (`js/modelo.mjs`) es el mismo para la web y para los avisos. Umbrales en `CONFIG`.

Sin servidor, sin coste: GitHub Pages + GitHub Actions + ntfy.sh. Datos: NOAA SWPC, INTERMAGNET/BGS (ABK), MET Norway, Open-Meteo, OpenStreetMap/CARTO.
