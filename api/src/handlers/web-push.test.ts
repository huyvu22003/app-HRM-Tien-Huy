import { describe, expect, it } from "vitest";
import { b64urlDecode, b64urlEncode, encryptPayload, loadVapidKeys, vapidAuthorization } from "./web-push";

// Ví dụ trong RFC 8291 mục 5 (khoá, salt cố định → bản mã xác định).
const RFC = {
  plaintext: "When I grow up, I want to be a watermelon",
  asPrivate: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  asPublic: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  uaPublic: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  salt: "DGv6ra1nlYgDCS1FRnbzlw",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

describe("web push encryption (RFC 8291)", () => {
  it("reproduces the RFC 8291 example message byte for byte", async () => {
    const pub = b64urlDecode(RFC.asPublic);
    const asPrivateJwk = { kty: "EC", crv: "P-256", d: RFC.asPrivate, x: b64urlEncode(pub.slice(1, 33)), y: b64urlEncode(pub.slice(33)) };
    const out = await encryptPayload({ p256dh: RFC.uaPublic, auth: RFC.auth }, new TextEncoder().encode(RFC.plaintext), { salt: b64urlDecode(RFC.salt), asPrivateJwk });
    expect(b64urlEncode(out)).toBe(RFC.body);
  });

  it("rejects malformed subscription keys", async () => {
    await expect(encryptPayload({ p256dh: "AAAA", auth: RFC.auth }, new Uint8Array([1]))).rejects.toThrow();
  });
});

describe("VAPID", () => {
  it("signs an ES256 JWT for the push service origin that verifies with the public key", async () => {
    const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const keys = await loadVapidKeys(JSON.stringify(jwk));
    expect(keys).not.toBeNull();
    const header = await vapidAuthorization("https://fcm.googleapis.com/fcm/send/abc", keys!, "https://example.test", 1_700_000_000_000);
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
    expect(m).not.toBeNull();
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(m[2])));
    expect(claims).toEqual({ aud: "https://fcm.googleapis.com", exp: 1_700_000_000 + 43200, sub: "https://example.test" });
    expect(b64urlDecode(m[4]).length).toBe(65);
    const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, b64urlDecode(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`));
    expect(ok).toBe(true);
  });

  it("returns null for a missing or broken key", async () => {
    expect(await loadVapidKeys(undefined)).toBeNull();
    expect(await loadVapidKeys("{")).toBeNull();
    expect(await loadVapidKeys(JSON.stringify({ kty: "EC", crv: "P-256", x: "a", y: "b" }))).toBeNull();
  });
});
