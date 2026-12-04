function base64ToBytes(b64) {
  const bin = atob(b64.trim());
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
}

function bytesToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function maskKey(key) {
  const parts = key.trim().split('-');
  if (parts.length >= 5) {
    return `${parts[0]}-${parts[1]}-****-****-${parts[parts.length - 1]}`;
  }
  if (key.length > 8) {
    return `${key.slice(0, 4)}****${key.slice(-4)}`;
  }
  return '****';
}

async function importPrivateKey(pkcs8Base64) {
  const der = base64ToBytes(pkcs8Base64);
  return crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'Ed25519' },
    false,
    ['sign']
  );
}

/**
 * Formato canonico verificato dal binario Rust:
 * v1|{tier}|{max_instances}|{device_id}|{activated_at}|{key_masked}
 */
function canonicalPayload({ tier, max_instances, device_id, activated_at, key_masked }) {
  return `v1|${tier}|${max_instances}|${device_id}|${activated_at}|${key_masked}`;
}

const encoder = new TextEncoder();
const sessionPattern = /^cs_(test|live)_[A-Za-z0-9]{1,200}$/;
const keyPattern = /^GSMP-(BASIC|FULL|NODE)(-[A-F0-9]{8}){4}$/;
const tiers = { basic: 4, full: 0, node: 0 };

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function plain(message, status = 200) {
  return new Response(message, { status, headers: { 'Cache-Control': 'no-store' } });
}

function json(data) {
  return Response.json(data, { headers: { 'Cache-Control': 'no-store' } });
}

async function signLicense(key, deviceId, record, env) {
  const { tier, max_instances, activated_at } = record;
  const key_masked = maskKey(key);
  const leaseObj = {
    version: 1,
    key_masked,
    tier,
    max_instances,
    device_id: deviceId,
    activated_at,
  };

  const payloadStr = canonicalPayload(leaseObj);
  const privKey = await importPrivateKey(env.ED25519_PRIVATE_KEY_PKCS8);
  const sigBuf = await crypto.subtle.sign(
    { name: 'Ed25519' },
    privKey,
    new TextEncoder().encode(payloadStr)
  );
  const signature = bytesToHex(new Uint8Array(sigBuf));

  const signedLease = {
    ...leaseObj,
    sig_type: 'ed25519',
    signature,
  };

  const offline_token = `GSMP1.${bytesToBase64Url(
    new TextEncoder().encode(JSON.stringify(signedLease))
  )}`;

  return {
    ...signedLease,
    offline_token,
  };
}

const OFFLINE_PORTAL_HTML = `<!doctype html>
<html lang="it">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>GOLDSMP — Attivazione Licenza Offline (LAN)</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #0f1117; color: #e6edf3; display: flex; justify-content: center; padding: 40px 16px; }
    .card { width: 100%; max-width: 520px; background: #161b22; border: 1px solid #30363d; border-radius: 10px; padding: 24px; }
    h1 { font-size: 1.25rem; margin: 0 0 8px; }
    p { color: #8b949e; font-size: 0.9rem; line-height: 1.45; }
    label { display: block; font-size: 0.85rem; margin: 14px 0 6px; color: #c9d1d9; }
    input, textarea { width: 100%; box-sizing: border-box; padding: 10px; border-radius: 6px; border: 1px solid #30363d; background: #0d1117; color: #e6edf3; font-family: monospace; }
    button { margin-top: 16px; width: 100%; padding: 11px; border: 0; border-radius: 6px; background: #f5b932; color: #111; font-weight: 700; cursor: pointer; }
    .err { margin-top: 12px; color: #ff7b72; font-size: 0.88rem; }
    .ok { margin-top: 16px; display: none; }
  </style>
</head>
<body>
  <div class="card">
    <h1>GOLDSMP — Generatore Licenza Offline (.lic)</h1>
    <p>Per server in LAN chiusa senza internet. Inserisci la tua chiave GOLDSMP e il Device ID mostrato dal pannello GOLDSMP.</p>
    <form id="f">
      <label for="key">License Key</label>
      <input id="key" required autocomplete="off" />
      <label for="dev">Device ID del server LAN</label>
      <input id="dev" required placeholder="es. A1B2C3D4E5F6..." />
      <button type="submit">Genera file license.lic</button>
    </form>
    <div id="err" class="err"></div>
    <div id="ok" class="ok">
      <label for="tok">Token Offline (incollalo nel pannello oppure scarica license.lic)</label>
      <textarea id="tok" rows="4" readonly></textarea>
      <button type="button" id="dl">Scarica license.lic</button>
    </div>
  </div>
  <script>
    const f = document.getElementById('f');
    const err = document.getElementById('err');
    const ok = document.getElementById('ok');
    const tok = document.getElementById('tok');
    f.onsubmit = async (e) => {
      e.preventDefault();
      err.textContent = '';
      ok.style.display = 'none';
      try {
        const res = await fetch('/api/producer/activate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            key: document.getElementById('key').value.trim(),
            device_id: document.getElementById('dev').value.trim()
          })
        });
        const txt = await res.text();
        if (!res.ok) throw new Error(txt);
        const data = JSON.parse(txt);
        tok.value = data.offline_token;
        ok.style.display = 'block';
      } catch (ex) {
        err.textContent = ex.message;
      }
    };
    document.getElementById('dl').onclick = () => {
      const blob = new Blob([tok.value], { type: 'text/plain' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'license.lic';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  </script>
</body>
</html>`;

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
      'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    },
  });
}

function receipt(key) {
  const body = key
    ? `<h1>Pagamento confermato</h1><label for="key">Chiave di licenza</label>
       <input id="key" readonly value="${key}"><button id="copy">Copia chiave</button>
       <p id="status" role="status"></p><p><a href="/">Genera una licenza offline</a></p>
       <script>document.getElementById('copy').onclick = async () => {
         const key = document.getElementById('key');
         key.select();
         try {
           await navigator.clipboard.writeText(key.value);
           document.getElementById('status').textContent = 'Chiave copiata';
         } catch {
           document.getElementById('status').textContent = 'Copia il testo selezionato';
         }
       };</script>`
    : '<h1>Pagamento in attesa di conferma</h1><p>Torna su questa pagina dopo la conferma di Stripe.</p>';
  return html(`<!doctype html><html lang="it"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Licenza GOLDSMP</title><style>
    body{color-scheme:dark;background:#0f1117;color:#e6edf3;font:1rem system-ui;max-width:38rem;margin:10vh auto;padding:1rem}
    input,button{box-sizing:border-box;font:inherit;padding:.7rem;margin:.5rem 0;width:100%}
    button{background:#f5b932;color:#111;cursor:pointer}a{color:#f5b932}</style><main>${body}</main></html>`, key ? 200 : 202);
}

async function stripeRequest(path, env, body) {
  if (!env.STRIPE_SECRET_KEY) throw new Error('Stripe non configurato');
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: body ? 'POST' : 'GET',
    body,
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
  });
  if (response.status === 404) throw new RequestError(404, 'Sessione Stripe non trovata');
  if (!response.ok) throw new Error('Stripe non disponibile');
  return response.json();
}

function stripePrice(env, tier) {
  return {
    basic: env.STRIPE_BASIC_PRICE_ID,
    full: env.STRIPE_FULL_PRICE_ID,
    node: env.STRIPE_NODE_PRICE_ID,
  }[tier];
}

async function creatorCheckout(request, url, env) {
  const credential = request.headers.get('Authorization') ?? '';
  const token = env.CREATOR_CHECKOUT_TOKEN;
  if (!token || !/^[A-Fa-f0-9]{64}$/.test(token) || !/^Bearer [A-Fa-f0-9]{64}$/.test(credential)) {
    throw new RequestError(401, 'Accesso riservato al creatore');
  }
  const key = await crypto.subtle.importKey('raw', encoder.encode(token),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  const expected = await crypto.subtle.sign('HMAC', key, encoder.encode(token));
  if (!await crypto.subtle.verify('HMAC', key, expected, encoder.encode(credential.slice(7)))) {
    throw new RequestError(401, 'Accesso riservato al creatore');
  }

  const input = await request.json().catch(() => null);
  const tier = input?.tier;
  if (typeof tier !== 'string' || !Object.hasOwn(tiers, tier)) {
    throw new RequestError(400, 'Scegli basic, full o node');
  }
  const price = stripePrice(env, tier);
  if (!price || !env.STRIPE_CREATOR_CUSTOMER_ID || !env.STRIPE_CREATOR_PROMOTION_CODE_ID) {
    throw new Error('Checkout creatore non configurato');
  }
  const params = new URLSearchParams({
    mode: 'payment',
    customer: env.STRIPE_CREATOR_CUSTOMER_ID,
    'line_items[0][price]': price,
    'line_items[0][quantity]': '1',
    'discounts[0][promotion_code]': env.STRIPE_CREATOR_PROMOTION_CODE_ID,
    'metadata[goldsmp_creator]': 'v1',
    success_url: url.origin + '/success?session_id={CHECKOUT_SESSION_ID}',
    cancel_url: url.origin + '/',
  });
  const session = await stripeRequest('checkout/sessions', env, params);
  if (session.amount_total !== 0 || !session.url) {
    throw new Error('Stripe non ha applicato lo sconto al 100%');
  }
  return json({ url: session.url });
}

function creatorCompleted(session, env) {
  return Boolean(env.CREATOR_CHECKOUT_TOKEN && env.STRIPE_CREATOR_CUSTOMER_ID &&
    env.STRIPE_CREATOR_PROMOTION_CODE_ID &&
    session.payment_status === 'no_payment_required' && session.amount_total === 0 &&
    session.amount_subtotal > 0 && session.customer === env.STRIPE_CREATOR_CUSTOMER_ID &&
    session.metadata?.goldsmp_creator === 'v1' && session.payment_link === null);
}

async function fulfill(session, env) {
  if (!sessionPattern.test(session.id) || session.mode !== 'payment') return null;
  if (session.status !== 'complete' ||
      (session.payment_status !== 'paid' && !creatorCompleted(session, env))) return null;
  const lines = await stripeRequest(
    `checkout/sessions/${session.id}/line_items?limit=2&expand[]=data.price.product`, env);
  if (lines.has_more || lines.data.length !== 1 || lines.data[0].quantity !== 1) return null;
  const price = lines.data[0].price;
  const tier = price?.id && Object.keys(tiers).find(name => price.id === stripePrice(env, name));
  if (!tier || price.product?.metadata?.tier !== tier ||
      price.product?.metadata?.max_instances !== String(tiers[tier])) return null;
  return registry(env, 'issue', { session_id: session.id, tier, max_instances: tiers[tier] });
}

async function verifyStripeSignature(raw, header, secret) {
  if (!secret) throw new Error('Webhook Stripe non configurato');
  const fields = (header ?? '').split(',').map(field => field.trim().split('='));
  const timestamp = fields.find(([name]) => name === 't')?.[1];
  if (!/^\d{1,12}$/.test(timestamp ?? '') ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const prefix = encoder.encode(timestamp + '.');
  const payload = new Uint8Array(prefix.length + raw.length);
  payload.set(prefix);
  payload.set(raw, prefix.length);
  for (const [name, value] of fields) {
    if (name !== 'v1' || !/^[a-f0-9]{64}$/i.test(value ?? '')) continue;
    const signature = Uint8Array.from(value.match(/../g), byte => parseInt(byte, 16));
    if (await crypto.subtle.verify('HMAC', key, signature, payload)) return true;
  }
  return false;
}

async function webhook(request, env) {
  const raw = new Uint8Array(await request.arrayBuffer());
  if (!await verifyStripeSignature(raw, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET)) {
    throw new RequestError(400, 'Firma Stripe non valida');
  }
  const event = JSON.parse(new TextDecoder().decode(raw));
  if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
    await fulfill(event.data.object, env);
  }
  return json({ received: true });
}

async function registry(env, operation, payload) {
  const stub = env.LICENSE_REGISTRY.get(env.LICENSE_REGISTRY.idFromName('goldsmp-v1'));
  const response = await stub.fetch('https://registry.internal/' + operation, {
    method: 'POST', body: JSON.stringify(payload),
  });
  if (!response.ok) throw new RequestError(response.status, await response.text());
  return response.json();
}

export class LicenseRegistry {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.storage = ctx.storage;
    this.kv = env.LICENSES_KV;
  }

  async fetch(request) {
    const operation = new URL(request.url).pathname;
    const input = await request.json();
    if (operation === '/issue') {
      return this.ctx.blockConcurrencyWhile(async () => {
        const sessionKey = 'session:' + input.session_id;
        const { key, record } = this.storage.transactionSync(() => {
          const index = this.storage.kv;
          const previous = index.get(sessionKey);
          if (previous) return { key: previous, record: index.get('key:' + previous) };
          const random = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
          const key = `GSMP-${input.tier.toUpperCase()}-${random.match(/.{8}/g).join('-')}`;
          if (index.get('key:' + key)) throw new Error('Collisione chiave');
          const record = { ...input, bound_device_id: null, revoked: false, created_at: new Date().toISOString() };
          index.put('key:' + key, record);
          index.put(sessionKey, key);
          return { key, record };
        });
        if (!this.storage.kv.get('published:' + key)) {
          await this.kv.put('key:' + key, JSON.stringify(record));
          await this.kv.put(sessionKey, key);
          this.storage.kv.put('published:' + key, true);
        }
        return json(key);
      });
    }
    if (operation === '/activate') {
      return this.ctx.blockConcurrencyWhile(async () => {
        const entry = 'key:' + input.key;
        const record = this.storage.kv.get(entry);
        if (!record) return plain('Chiave di licenza inesistente', 404);
        const mirrored = await this.kv.get(entry, 'json');
        if (record.revoked || mirrored?.revoked === true) {
          this.storage.kv.put(entry, { ...record, revoked: true });
          return plain('Chiave di licenza revocata', 403);
        }
        if (record.bound_device_id && record.bound_device_id !== input.device_id) {
          return plain('Chiave già utilizzata su un altro dispositivo', 409);
        }
        if (!record.bound_device_id) {
          record.bound_device_id = input.device_id;
          record.activated_at = new Date().toISOString();
          this.storage.kv.put(entry, record);
        }
        if (!this.storage.kv.get('bound:' + input.key)) {
          const wait = Date.parse(record.created_at) + 1100 - Date.now();
          if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
          await this.kv.put(entry, JSON.stringify(record));
          this.storage.kv.put('bound:' + input.key, true);
        }
        return json(record);
      });
    }
    return plain('Not Found', 404);
  }
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      if (request.method === 'GET' && url.pathname === '/') return html(OFFLINE_PORTAL_HTML);
      if (request.method === 'POST' && url.pathname === '/api/creator/checkout') {
        return await creatorCheckout(request, url, env);
      }
      if (request.method === 'POST' && url.pathname === '/api/stripe/webhook') {
        return await webhook(request, env);
      }
      if (request.method === 'GET' && url.pathname === '/success') {
        const id = url.searchParams.get('session_id');
        if (!sessionPattern.test(id ?? '')) throw new RequestError(400, 'Sessione Stripe non valida');
        const key = await env.LICENSES_KV.get('session:' + id);
        if (key && keyPattern.test(key)) return receipt(key);
        return receipt(await fulfill(await stripeRequest('checkout/sessions/' + id, env), env));
      }
      if (request.method === 'POST' && url.pathname === '/api/producer/activate') {
        const input = await request.json().catch(() => null);
        const key = typeof input?.key === 'string' ? input.key.trim().toUpperCase() : '';
        const deviceId = typeof input?.device_id === 'string' ? input.device_id.trim() : '';
        if (!keyPattern.test(key) || !/^[A-F0-9]{32}$/.test(deviceId)) {
          throw new RequestError(400, 'Chiave o Device ID non valido');
        }
        if (!env.ED25519_PRIVATE_KEY_PKCS8) throw new Error('Firma non configurata');
        const record = await registry(env, 'activate', { key, device_id: deviceId });
        return json(await signLicense(key, deviceId, record, env));
      }
      return plain('Not Found', 404);
    } catch (error) {
      if (error instanceof RequestError) return plain(error.message, error.status);
      return plain('Servizio licenze temporaneamente non disponibile. Riprova.', 503);
    }
  },
};
