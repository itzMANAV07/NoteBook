Source URL(s): https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/encrypt , https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/importKey
Retrieval date: 2026-12-15
Library / Spec version: W3C Web Cryptography API (Browser Native)
Verified: yes

# WebCrypto AES-GCM & URL Fragment Key Flow (M7 Stretch)

## 1. Zero-Knowledge Fragment Property

- The URL fragment (`window.location.hash`, everything after `#`) is **never transmitted** by browsers in HTTP requests to the server or included in `Referer` headers.
- Storing the symmetric 256-bit AES-GCM key in the URL fragment (`#k=<base64url>`) ensures the server only ever stores opaque authenticated ciphertext (`iv + ciphertext`), fulfilling OWASP A02 for Private Link mode.

## 2. Cryptographic Requirements

- **Algorithm**: `AES-GCM` with `256`-bit key (`{ name: 'AES-GCM', length: 256 }`).
- **IV (Nonce)**: Generate a fresh cryptographically random **12-byte (96-bit)** IV (`crypto.getRandomValues(new Uint8Array(12))`) for **every** encryption operation under the same key. Never reuse an `(key, iv)` pair in GCM mode.
- **Key Encoding**: Use `base64url` (`-`, `_`, no `=`) via JWK `k` property or `Uint8Array` base64url helper so keys are safe in URL fragments.
- **Storage Payload Format**: Versioned JSON or binary envelope stored as pad content (e.g., `{"v":1,"alg":"A256GCM","iv":"...","ct":"..."}`) so the server validates size (`<= 512 KB`) and version without ever decrypting.
- **Error handling**: Authentication tag verification failures (`OperationError` from `subtle.decrypt`) indicate either a wrong/missing fragment key or tampered ciphertext — display a clear non-destructive notice without discarding local state.
