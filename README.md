# dica kultur · sitio web

Sitio de [dicakultur.com](https://dicakultur.com), construido a partir del prototipo «Sitio web · Estilo prototipo» de Claude Design.

Es un sitio estático (HTML, CSS y un poco de JavaScript, sin dependencias). Se publica solo en GitHub Pages cada vez que se sube un cambio a la rama `main`.

## Dónde cambiar cada cosa

| Qué quieres cambiar | Archivo |
| --- | --- |
| Productos: nombre, precio, descripción, imagen, «Qué incluye», «Para quién es» | `data/productos.json` |
| Paquetes y su precio (`"precio": null` muestra «[PRECIO]») | `data/productos.json` |
| Recomendador «¿Qué recurso va contigo?» | `data/productos.json` → `recomendador` |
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
