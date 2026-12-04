/**
 * GOLDSMP Serverless License Broker (Cloudflare Worker - Piano Gratuito 0€/mese)
 *
 * Collega LemonSqueezy (pagamenti + gestione attivazioni) alla firma offline Ed25519.
 * La chiave privata Ed25519 vive SOLO nei Secret di Cloudflare Workers.
 *
 * Endpoints:
 *   GET  /                      -> Pagina web per attivazione air-gapped (genera file license.lic)
 *   POST /api/producer/activate -> Chiamato dal binario GOLDSMP via GOLDSMP_LICENSE_SERVER_URL
 */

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

async function activateWithLemonSqueezy(key, deviceId, env) {
  const body = new URLSearchParams();
  body.set('license_key', key);
  body.set('instance_name', deviceId);

  const resp = await fetch('https://api.lemonsqueezy.com/v1/licenses/activate', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  const val = await resp.json();
  if (!val.activated) {
    throw new Error(
      val.error || 'Chiave LemonSqueezy non valida o limite attivazioni raggiunto'
    );
  }

  if (env.LEMON_STORE_ID && env.LEMON_STORE_ID.trim()) {
    const storeId = String(val?.meta?.store_id ?? '');
    if (storeId !== env.LEMON_STORE_ID.trim()) {
      throw new Error('Questa chiave non appartiene allo store ufficiale GOLDSMP');
    }
  }

  const variantId = String(val?.meta?.variant_id ?? '');
  const variantName = String(val?.meta?.variant_name ?? '').toLowerCase();
  const productName = String(val?.meta?.product_name ?? '').toLowerCase();

  const isNode =
    (env.LEMON_NODE_VARIANT_ID &&
      env.LEMON_NODE_VARIANT_ID.trim() === variantId) ||
    variantName.includes('node') ||
    productName.includes('node');

  const isBasic =
    (env.LEMON_BASIC_VARIANT_ID &&
      env.LEMON_BASIC_VARIANT_ID.trim() === variantId) ||
    variantName.includes('basic') ||
    productName.includes('basic');

  if (isNode) {
    return {
      tier: 'node',
      max_instances: 0,
    };
  }

  return {
    tier: isBasic ? 'basic' : 'full',
    max_instances: isBasic ? 4 : 0,
  };
}

async function issueSignedLicense(key, deviceId, env) {
  if (!env.ED25519_PRIVATE_KEY_PKCS8) {
    throw new Error('Worker non configurato: manca ED25519_PRIVATE_KEY_PKCS8');
  }

  const normKey = String(key || '').trim().toUpperCase();
  const normDevice = String(deviceId || '').trim().toUpperCase();
  if (!normKey || !normDevice) {
    throw new Error('Parametri key e device_id obbligatori');
  }

  const { tier, max_instances } = await activateWithLemonSqueezy(normKey, normDevice, env);
  const activated_at = new Date().toISOString();
  const key_masked = maskKey(normKey);

  const leaseObj = {
    version: 1,
    key_masked,
    tier,
    max_instances,
    device_id: normDevice,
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
    <p>Per server in LAN chiusa senza internet. Inserisci la tua chiave LemonSqueezy e il Device ID mostrato dal pannello GOLDSMP.</p>
    <form id="f">
      <label>License Key</label>
      <input id="key" required placeholder="XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX" />
      <label>Device ID del server LAN</label>
      <input id="dev" required placeholder="es. A1B2C3D4E5F6..." />
      <button type="submit">Genera file license.lic</button>
    </form>
    <div id="err" class="err"></div>
    <div id="ok" class="ok">
      <label>Token Offline (incollalo nel pannello oppure scarica license.lic)</label>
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
    };
  </script>
</body>
</html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/') {
      return new Response(OFFLINE_PORTAL_HTML, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    if (request.method === 'POST' && url.pathname === '/api/producer/activate') {
      try {
        const { key, device_id } = await request.json();
        const result = await issueSignedLicense(key, device_id, env);
        return new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (err) {
        return new Response(err.message || 'Attivazione fallita', {
          status: 400,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    }

    return new Response('Not Found', { status: 404 });
  },
};
