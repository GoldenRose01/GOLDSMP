#!/usr/bin/env node
// Genera una coppia di chiavi Ed25519 per GOLDSMP (zero dipendenze esterne).
// Uso: node keygen.mjs

import crypto from 'node:crypto';

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');

// Estrae i 32 byte raw della chiave pubblica (SubjectPublicKeyInfo DER ha 12 byte di header + 32 byte di chiave)
const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
const rawPubKeyHex = spkiDer.subarray(spkiDer.length - 32).toString('hex').toUpperCase();

// Esporta la chiave privata in PKCS#8 Base64 (pronta per Cloudflare Workers WebCrypto)
const pkcs8Der = privateKey.export({ type: 'pkcs8', format: 'der' });
const privKeyBase64 = pkcs8Der.toString('base64');

console.log('=== GOLDSMP Ed25519 License Keypair ===\n');
console.log('1) CHIAVE PUBBLICA (da inserire nel binario Rust in compilazione):');
console.log(`export GOLDSMP_LICENSE_PUBKEY="${rawPubKeyHex}"\n`);
console.log('2) CHIAVE PRIVATA (da salvare SOLO su Cloudflare Worker, MAI nel repo pubblico):');
console.log('   Esegui: npx wrangler secret put ED25519_PRIVATE_KEY_PKCS8');
console.log(`   Valore: ${privKeyBase64}\n`);
