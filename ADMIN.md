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

## Pedidos y clientes

- **Pedidos:** cada compra pagada con fecha, cliente, artículos (cantidad y precio), forma de pago, descuentos, cupón/código (bono), total y **nº de factura** (editable). Pulsa un pedido para ver el detalle. **Exportar a Excel** descarga un CSV.
- **Clientes:** nombre, email, país y dirección que dejan al pagar, con su historial y notas internas.
- Los pedidos entran solos al volver el cliente a la página de «gracias», y con **Actualizar desde Stripe** se recoge cualquiera que faltara. Stripe sigue siendo el registro oficial de los cobros.
- Los bonos/códigos de descuento se crean en Stripe (Productos → Cupones → Códigos promocionales); el cliente los escribe al pagar.

## Estadísticas y SEO

En **Análisis → Estadísticas**: visitantes, páginas vistas, origen (Google, Instagram…), país, dispositivo, campañas, el camino hasta la compra (bolsa → pago → compra), conversión por producto y uso de la plantilla gratis.

- **Sin cookies:** no se guarda la IP ni ningún dato personal. Para contar visitantes únicos se usa una huella que cambia cada día y no se puede revertir. Las visitas se borran a los 400 días.
- **Live-View** (Análisis → Live-View): visitantes de los últimos 5 minutos en un globo que se puede girar, qué páginas están viendo, quién tiene algo en la bolsa o está pagando y las ventas de hoy. Se actualiza cada 10 segundos.
- **Datos de cada visita:** aparato, sistema operativo, navegador, idioma, tamaño de pantalla, país, región y ciudad aproximadas, origen, hora, tiempo en la página, rebote, búsquedas en la tienda y clics hacia fuera.
- **Campañas:** añade `?utm_source=instagram&utm_campaign=navidad` a los enlaces que compartas para ver cuánta gente llega por cada uno.
- Coste: 0 €. Entra en el plan gratuito de Cloudflare (si algún día se supera el límite diario, ese día simplemente dejan de contarse visitas).

### Conectar Google Search Console (datos de SEO)

1. **Verificar el dominio.** Entra en [Search Console](https://search.google.com/search-console) → *Añadir propiedad* → **Dominio** → `dicakultur.com`. Google te da un registro **TXT**: en IONOS → Dominios → dicakultur.com → DNS → *Añadir registro* → tipo TXT, nombre `@`, valor el texto de Google. Vuelve a Search Console y pulsa *Verificar* (puede tardar unos minutos).
2. **Enviar el sitemap.** En Search Console → *Sitemaps* → escribe `sitemap.xml` → *Enviar*.
3. **Crear la cuenta de servicio (gratis).** En [Google Cloud Console](https://console.cloud.google.com/) crea un proyecto `dicakultur`. Busca **Google Search Console API** → *Habilitar*. Ve a *IAM y administración → Cuentas de servicio* → *Crear cuenta de servicio* (nombre `dicakultur-panel`, sin roles). Ábrela → *Claves* → *Agregar clave* → *JSON*. Se descarga un archivo `.json`.
4. **Darle permiso de lectura.** Copia el correo de la cuenta de servicio (termina en `iam.gserviceaccount.com`). En Search Console → *Configuración → Usuarios y permisos* → *Añadir usuario* → pega el correo → permiso **Restringido**.
5. **Pegar la clave en Cloudflare.** Workers → **dicakultur** → Settings → Variables and Secrets → *Add* → Type **Secret** · Name `GSC_CUENTA` · Value: todo el contenido del archivo `.json` (ábrelo con el Bloc de notas y cópialo entero). *Deploy*. Después borra el archivo de tu ordenador.

Google muestra los datos con 2–3 días de retraso; el panel los guarda 6 horas para no hacer consultas de más.

## Impuestos (IVA según el país del comprador)

En **Ventas → Impuestos**. El IVA lo calcula **Stripe Tax** según la dirección que el cliente indica al pagar.

1. En Stripe → **Settings → Tax**: indica la dirección de tu empresa y añade tus **registros** (por ejemplo, Alemania + OSS de la UE).
2. Cuando el panel muestre «Listo», activa **Calcular el IVA según el país del comprador** y guarda. Se aplica al instante, sin publicar.
3. Elige si tus precios **ya incluyen el IVA** (recomendado) o si el IVA **se suma al pagar**.
4. El **Informe de IVA por país** agrupa los pedidos por trimestre y país, para la declaración OSS. Se puede exportar a Excel.

Coste: Stripe Tax cobra 0,5 % por transacción donde calcula impuestos. Consulta siempre con tu asesor fiscal (p. ej. Kleinunternehmer, umbral de 10.000 € en la UE).

## Invitar a otra persona

1. En el panel, abre **Usuarios** → **+ Invitar a alguien** y escribe tu código 2FA.
2. Copia el enlace y envíaselo (WhatsApp, correo…). Sirve **una sola vez** y caduca a los **7 días**.
3. La persona abre el enlace, crea su usuario y contraseña y activa su propio 2FA.

Desde **Usuarios** también puedes **quitar el acceso** a alguien (se cierra su sesión al momento) o anular las invitaciones que no se han usado.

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
