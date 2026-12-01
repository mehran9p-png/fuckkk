export interface EncryptedBackupEnvelope {
  format: 'wmi-encrypted-backup-v1';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt_b64: string;
  iv_b64: string;
  ciphertext_b64: string;
}

const ITERATIONS = 120_000;

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptBackup(plaintextJson: string, password: string): Promise<string> {
  if (!password || password.length < 6) {
    throw new Error('Backup password must be at least 6 characters.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    new TextEncoder().encode(plaintextJson)
  );
  const envelope: EncryptedBackupEnvelope = {
    format: 'wmi-encrypted-backup-v1',
    kdf: 'PBKDF2-SHA256',
    iterations: ITERATIONS,
    salt_b64: toBase64(salt),
    iv_b64: toBase64(iv),
    ciphertext_b64: toBase64(new Uint8Array(cipherBuf)),
  };
  return JSON.stringify(envelope, null, 2);
}

export async function decryptBackup(rawJson: string, password: string): Promise<string> {
  const env = JSON.parse(rawJson) as Partial<EncryptedBackupEnvelope>;
  if (env.format !== 'wmi-encrypted-backup-v1' || !env.salt_b64 || !env.iv_b64 || !env.ciphertext_b64) {
    throw new Error('Invalid encrypted backup envelope.');
  }
  const salt = fromBase64(env.salt_b64);
  const iv = fromBase64(env.iv_b64);
  const ciphertext = fromBase64(env.ciphertext_b64);
  const key = await deriveKey(password, salt, env.iterations || ITERATIONS);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    ciphertext as BufferSource
  );
  return new TextDecoder().decode(plainBuf);
}
