# Activar los pagos con Stripe

La web ya está preparada: la bolsa envía los productos a un pequeño servidor de pago (carpeta `worker/`). Ese servidor crea el pago en Stripe con los precios de `data/productos.json`, que nadie puede cambiar desde el navegador. Después del pago, el cliente llega a **dicakultur.com/gracias/** y descarga sus archivos.

Faltan 3 cosas que solo puedes hacer tú, porque son cuentas a tu nombre.

---

## 1. Cuenta de Stripe

1. Crea tu cuenta en [stripe.com](https://dashboard.stripe.com/register) (país: Alemania) y completa la verificación (identidad, datos del negocio y cuenta bancaria).
2. **Métodos de pago**: Configuración → Pagos → [Métodos de pago](https://dashboard.stripe.com/settings/payment_methods)
   - Activa **PayPal** (te pedirá conectar tu cuenta de PayPal).
   - **Tarjetas** (Visa, Mastercard…) ya vienen activadas.
   - Opcional: Apple Pay, Google Pay, Klarna y SEPA.
3. **Recibos por correo**: Configuración → [Correos a clientes](https://dashboard.stripe.com/settings/emails) → activa «Pagos correctos».
4. **Imagen**: Configuración → [Marca](https://dashboard.stripe.com/settings/branding): sube el logo y usa los colores `#0f2f62` y `#ffcd05`.
5. **Claves**: Desarrolladores → [Claves de API](https://dashboard.stripe.com/test/apikeys). Primero usaremos la **clave secreta de prueba** (`sk_test_…`). **No me la envíes por el chat**: la pegarás directamente en Cloudflare (paso 3).

> Stripe decide el orden de los métodos según el cliente (país, dispositivo). PayPal y las tarjetas aparecen siempre, pero no se puede fijar que PayPal salga primero.

## 2. Archivos de los productos

Sube cada PDF a un lugar con enlace privado, por ejemplo Google Drive → «Cualquier persona con el enlace». Copia el enlace de cada producto.

## 3. Cuenta de Cloudflare (gratis) para el servidor de pago

1. Crea una cuenta en [dash.cloudflare.com](https://dash.cloudflare.com/sign-up).
2. Ve a **Workers & Pages → Create → Import a repository**, conecta GitHub y elige **dicadesign/dicakultur**.
   - **Project name**: `dicakultur-pagos`
   - **Root directory** (o «Path»): `worker`
   - Pulsa **Deploy**.
3. Cuando termine, abre el Worker → **Settings → Variables and Secrets** y añade dos **Secret**:
   - `STRIPE_SECRET_KEY` → tu clave `sk_test_…`
   - `DESCARGAS` → los enlaces de tus archivos, con este formato exacto:
     ```
     {"planner-semanal":"https://…","habitos-que-funcionan":"https://…","tu-dinero-con-claridad":"https://…","mentalidad-alemana-aplicada":"https://…","deep-work-toolkit":"https://…","tu-plan-de-crecimiento":"https://…"}
     ```
4. Copia la dirección del Worker (algo como `https://dicakultur-pagos.TU-NOMBRE.workers.dev`) y envíamela. **Esta dirección sí la puedes compartir.**

## 4. Lo que hago yo después

- Conecto la web con esa dirección y desactivo el «modo demostración».
- Hacemos una compra de prueba con la tarjeta de prueba `4242 4242 4242 4242` y con PayPal en modo prueba.
- Si todo va bien, cambias en Cloudflare la clave por la **real** (`sk_live_…`), y ya se puede vender.

## Antes de vender de verdad

- **Precios de los paquetes**: ahora están en `null`, así que no se pueden comprar hasta que tengan precio.
- **Páginas legales**: aviso legal (Impressum), privacidad, condiciones y desistimiento. Son obligatorias en Alemania.
- **IVA**: Stripe no calcula el IVA automáticamente si no activas Stripe Tax. Si eres «Kleinunternehmer» (§ 19 UStG), indícalo en las facturas (Configuración → Facturas). Si no, consulta con tu asesor fiscal.
- **Desistimiento**: el pago muestra el aviso de que, al recibir el contenido digital de inmediato, el cliente pierde el derecho de desistimiento. Cuando tengas la página de condiciones, añade su URL en Stripe (Configuración → Datos públicos) y en Cloudflare pon la variable `TERMINOS` = `si` para que el cliente tenga que marcar la casilla.
