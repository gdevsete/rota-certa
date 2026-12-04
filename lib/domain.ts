import { createHmac, timingSafeEqual } from "node:crypto";
export type Stop = { name: string; coordinates: [number, number]; dwell_minutes: number };
export type Shipment = {
  id?: string; tracking_code: string; customer_name: string; origin_name: string; destination_name: string;
  origin_coordinates?: [number, number]; destination_coordinates?: [number, number];
  driver_name: string; driver_photo_url?: string | null; vehicle_label?: string; route_geojson: { type: "LineString"; coordinates: [number, number][] };
  stops: Stop[]; distance_km: number; duration_hours: number; started_at: string; status: string; created_at?: string;
};
export function cleanCpf(value: string) { return value.replace(/\D/g, ""); }
export function cpfHash(value: string) {
  const secret = process.env.CPF_HASH_SECRET;
  if (!secret) throw new Error("CPF_HASH_SECRET não configurado.");
  return createHmac("sha256", secret).update(cleanCpf(value)).digest("hex");
}
export function isAdminPasswordValid(value: string) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || !value) return false;
  const a = Buffer.from(value); const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function isAdminEmailValid(value: string) {
  const expected = process.env.ADMIN_EMAIL;
  return Boolean(expected && value.trim().toLowerCase() === expected.trim().toLowerCase());
}
export function isAdminCredentialsValid(email: string, password: string) {
  return isAdminEmailValid(email) && isAdminPasswordValid(password);
}
export function validCpfShape(value: string) {
  const digits = cleanCpf(value);
  if (digits.length !== 11 || /(.)\1{10}/.test(digits)) return false;
  const digit = (base: string, factor: number) => {
    const sum = base.split("").reduce((total, n, i) => total + Number(n) * (factor - i), 0);
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  return digit(digits.slice(0, 9), 10) === Number(digits[9]) && digit(digits.slice(0, 10), 11) === Number(digits[10]);
}


