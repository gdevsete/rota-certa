import { createHmac, timingSafeEqual } from "node:crypto";

export const ADMIN_SESSION_COOKIE = "rota_certa_admin";
const SESSION_DURATION_SECONDS = 8 * 60 * 60;

function sessionSecret() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  return email && password ? email + ":" + password : null;
}

function signature(expiresAt: string, secret: string) {
  return createHmac("sha256", secret).update(expiresAt).digest("hex");
}

export function createAdminSession() {
  const secret = sessionSecret();
  if (!secret) return null;
  const expiresAt = String(Math.floor(Date.now() / 1000) + SESSION_DURATION_SECONDS);
  return expiresAt + "." + signature(expiresAt, secret);
}

export function isAdminSessionValid(value?: string) {
  const secret = sessionSecret();
  if (!secret || !value) return false;
  const [expiresAt, receivedSignature, ...extra] = value.split(".");
  if (extra.length || !/^\d+$/.test(expiresAt) || !/^[a-f0-9]{64}$/.test(receivedSignature)) return false;
  const expiry = Number(expiresAt);
  const now = Math.floor(Date.now() / 1000);
  if (expiry <= now || expiry > now + SESSION_DURATION_SECONDS + 30) return false;
  const expected = Buffer.from(signature(expiresAt, secret), "hex");
  const received = Buffer.from(receivedSignature, "hex");
  return expected.length === received.length && timingSafeEqual(expected, received);
}
