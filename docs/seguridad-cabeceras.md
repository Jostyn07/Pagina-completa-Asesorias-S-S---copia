# Cabeceras de seguridad (vercel.json)

Se aplican a todas las rutas: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY`,
`Permissions-Policy` (cámara, micrófono, geolocalización, pagos y USB desactivados; la app no los usa)
y `Content-Security-Policy-Report-Only` (solo informa, NO bloquea nada).

## Revisar violaciones de la CSP
1. Abrir el sitio desplegado, DevTools > Consola, navegar por las pantallas (pólizas, calendario, análisis, chat IA, documentos, Xiris...).
2. Buscar mensajes "[Report Only] Refused to load/connect ..." : cada uno indica un origen o recurso que la política bloquearía.
3. Si el origen es legítimo, añadirlo a la directiva correspondiente en `vercel.json`; si no, investigarlo (posible script ajeno).
4. Nota: `X-Frame-Options: DENY` y `frame-ancestors 'none'` impiden incrustar el sitio en iframes ajenos; si Xiris u otra app lo incrusta, hay que cambiarlo.

## Paso siguiente
Tras 1-2 semanas sin violaciones legítimas, renombrar la cabecera a `Content-Security-Policy` (bloqueante).
Después, valorar quitar `'unsafe-inline'` (requiere mover scripts/estilos en línea a archivos o usar nonces).
