// Llamadas a la API de Stripe.
export async function stripe(env, method, path, params) {
  const res = await fetch(`${env.STRIPE_API || "https://api.stripe.com"}/v1/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params ? params.toString() : undefined,
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error?.message || `Stripe ${res.status}`);
  return body;
}
