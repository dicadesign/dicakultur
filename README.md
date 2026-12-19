# dica kultur · sitio web

Sitio de [dicakultur.com](https://dicakultur.com), construido a partir del prototipo «Sitio web · Estilo prototipo» de Claude Design.

Es un sitio estático (HTML, CSS y un poco de JavaScript, sin dependencias). Se publica solo en GitHub Pages cada vez que se sube un cambio a la rama `main`.

## Panel admin

Lo normal es cambiar textos, fotos y productos desde el panel: https://dicakultur.maria-andrea.workers.dev/admin (ver [ADMIN.md](ADMIN.md)). Los archivos de `data/` son la copia inicial y el respaldo.

## Dónde cambiar cada cosa

| Qué quieres cambiar | Archivo |
| --- | --- |
| Productos: nombre, precio, descripción, imagen, «Qué incluye», «Para quién es» | `data/productos/<slug>.json` |
| Paquetes y su precio (`"precio": null` muestra «[PRECIO]») | `data/paquetes/<id>.json` |
| Textos e imágenes de cada página (incluido el recomendador) | `data/contenido/<página>.json` |
| Correo de contacto, redes sociales, newsletter, enlace de pago, modo demostración | `data/config.json` |
| Textos de las páginas | `build.mjs` |
| Colores y estilos comunes | `assets/styles.css` |
| Imágenes | `assets/img/` |

### `data/config.json`

- `tiendaDemo`: `true` muestra los avisos «modo demostración». Ponlo en `false` cuando los pagos estén activos.
- `email`: correo de contacto (aparece en el pie de página y en Ayuda).
- `newsletterAction`: URL del formulario de tu proveedor de newsletter (por ejemplo Brevo, MailerLite o Kit). Mientras esté vacío, el formulario no guarda correos.
- `checkoutApi`: dirección del servidor de pago (Cloudflare Worker, carpeta `worker/`). Mientras esté vacía, el botón «Finalizar compra» está desactivado. Consulta [PAGOS.md](PAGOS.md).
- `redes`: enlaces de Instagram, TikTok, YouTube y Pinterest.

## Pendiente de contenido

Los textos entre corchetes, como `[PRECIO]` o `[Respuesta]`, vienen del prototipo y esperan el contenido real. Las páginas legales (`/legal/...`) son obligatorias en Alemania y deben completarse antes de vender.

## Ver el sitio en tu computadora

```
node build.mjs
npx serve _site
```

## Dominio

El archivo `static/CNAME` contiene `dicakultur.com`. En el proveedor del dominio hay que apuntar los registros DNS a GitHub Pages:

- Registros `A` de `dicakultur.com`: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
- Registro `CNAME` de `www`: `dicadesign.github.io`
