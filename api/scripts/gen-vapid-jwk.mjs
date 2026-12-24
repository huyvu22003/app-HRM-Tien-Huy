// Tạo khoá VAPID (P-256) dạng JWK và ghi ra stdout để chuyển thẳng vào
// `wrangler secret put VAPID_PRIVATE_JWK`. Không ghi ra file, không in ra log.
const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const { kty, crv, d, x, y } = await crypto.subtle.exportKey("jwk", pair.privateKey);
process.stdout.write(JSON.stringify({ kty, crv, d, x, y }));
