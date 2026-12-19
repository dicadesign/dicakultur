# Panel admin de dica kultur

Desde el panel cambias los textos y las fotos de cada página, y gestionas los productos y paquetes de la tienda.
Todo funciona con el **plan gratuito de Cloudflare**: si algún día se superara un límite, Cloudflare no cobra; simplemente deja de responder hasta el día siguiente.

**Dirección del panel:** https://dicakultur.maria-andrea.workers.dev/admin

## Cómo funciona

1. Entras con tu **usuario**, tu **contraseña** y un **código 2FA** de tu móvil.
2. Editas y pulsas **Guardar**. Lo guardado todavía **no** se ve en la web.
3. Cuando quieras, pulsa **Publicar cambios** (arriba a la derecha). La web se regenera en 1–2 minutos.
   Los precios del pago (Stripe) también cambian en ese momento, nunca antes.

## Primera vez (solo una vez)

### 1. Clave inicial en Cloudflare

1. Cloudflare → Workers & Pages → **dicakultur** → **Settings** → **Variables and Secrets** → **+ Add**.
2. Type: **Secret** · Name: `ADMIN_CLAVE_INICIAL` · Value: una clave que inventes (por ejemplo, una frase larga).
3. Pulsa **Deploy**.

Esta clave solo sirve para crear tu cuenta. No la compartas.

### 2. Crear tu cuenta

1. Abre https://dicakultur.maria-andrea.workers.dev/admin
2. Escribe la clave inicial, tu usuario y una contraseña nueva (mínimo 12 caracteres).
3. Escanea el código QR con **Google Authenticator** o **Microsoft Authenticator** y escribe el código de 6 cifras.
4. **Guarda los 10 códigos de recuperación** (descárgalos o cópialos en tu gestor de contraseñas). Sirven para entrar si pierdes el móvil; cada uno vale una sola vez.

### 3. (Recomendado) Publicación al instante

Sin este paso, la web se actualiza sola en un máximo de unos 15 minutos después de pulsar «Publicar cambios». Con él, en 1–2 minutos.

1. En GitHub: foto de perfil → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. Nombre: `dicakultur-panel` · Expiración: la más larga posible (anota la fecha para renovarlo).
3. **Resource owner:** `dicadesign` · **Repository access:** *Only select repositories* → `dicakultur`.
4. **Permissions → Repository permissions → Actions:** *Read and write*.
5. **Generate token** y copia el valor (empieza por `github_pat_`).
6. En Cloudflare (igual que en el paso 1) añade un **Secret** llamado `GITHUB_TOKEN` con ese valor. No lo pegues en ningún otro sitio.

## Seguridad

- Contraseña guardada cifrada (PBKDF2); nadie puede leerla, tampoco desde Cloudflare.
- Tras 5 intentos fallidos, el acceso se bloquea 15 minutos.
- La sesión caduca a las 12 horas.
- Si cambias la contraseña (Mi cuenta), se cierran las sesiones abiertas en otros dispositivos.
- ¿Perdiste el móvil y los códigos? En Cloudflare → Workers & Pages → D1 → base de datos del Worker → consola, ejecuta `DELETE FROM usuarios;` y vuelve a crear la cuenta con la clave inicial.

## Para desarrolladores

- Servidor: `worker/` (Cloudflare Worker). Base de datos D1 (`DB`), fotos en KV (`MEDIA`), panel en `worker/public/admin/`.
- Al publicar, el panel guarda una copia (`publicado`) y lanza el workflow de GitHub. `scripts/importar.mjs` trae esa copia (y las fotos) a `data/` y `assets/uploads/` antes de `node build.mjs`.
- `data/config.json → contenidoApi` activa la importación. Si está vacío, la web se genera con lo que hay en el repositorio.
