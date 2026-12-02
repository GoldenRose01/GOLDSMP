# GOLDSMP License Worker (0€/mese su Cloudflare Workers + LemonSqueezy)

Questo worker fa da ponte tra **LemonSqueezy** e i tuoi binari **GOLDSMP** che girano in LAN chiusa.
La chiave privata **Ed25519** resta *solo* su Cloudflare (mai nel repo pubblico, mai nel binario del cliente).

## Setup rapido (1 volta sola)

1. **Genera la coppia di chiavi Ed25519**:
   ```bash
   node keygen.mjs
   ```
   Salva la **chiave pubblica** (`GOLDSMP_LICENSE_PUBKEY`) e la **chiave privata** (`ED25519_PRIVATE_KEY_PKCS8`).

2. **Deploy su Cloudflare Workers (piano Free)**:
   ```bash
   npx wrangler login
   npx wrangler secret put ED25519_PRIVATE_KEY_PKCS8
   # incolla la chiave privata generata al punto 1
   npx wrangler deploy
   ```

3. **Compila il binario Pro chiuso di GOLDSMP**:
   ```bash
   GOLDSMP_LICENSE_PUBKEY="<TUA_CHIAVE_PUBBLICA_HEX>" \
   GOLDSMP_LICENSE_SERVER_URL="https://goldsmp-license-worker.<tuo-account>.workers.dev" \
   ./build.sh --pro
   ```

## Come funziona in LAN chiusa?
- **LAN con internet alla prima attivazione:** l'utente inserisce la chiave LemonSqueezy nel pannello GOLDSMP -> il binario contatta il Worker -> riceve la licenza firmata Ed25519 -> da quel momento funziona **100% offline in LAN**.
- **LAN completamente isolata (air-gapped):** l'utente apre l'URL del tuo Worker dal proprio PC/telefono, inserisce License Key + Device ID, scarica `license.lic` e lo carica nel pannello (oppure lo copia in `goldsmp-data/license.lic`).
