import { isIP } from "node:net";

type HeaderReader = Pick<Headers, "get">;

function normalizeIp(value: string) {
  const ip = value.trim().toLowerCase();
  const normalized = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  return isIP(normalized) ? normalized : null;
}

function isLocalHost(value: string | null) {
  return value === "localhost" || value?.startsWith("localhost:") ||
    value === "127.0.0.1" || value?.startsWith("127.0.0.1:") ||
    value === "[::1]" || value?.startsWith("[::1]:");
}

export function isAdminIpAllowed(headers: HeaderReader) {
  if (process.env.NODE_ENV !== "production" && isLocalHost(headers.get("host"))) return true;

  const forwardedIp = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const clientIp = forwardedIp ? normalizeIp(forwardedIp) : null;
  const configured = process.env.ADMIN_ALLOWED_IPS?.split(",").map(normalizeIp);

  if (!configured?.length || configured.some((ip) => ip === null)) return false;
  return clientIp !== null && configured.includes(clientIp);
}
