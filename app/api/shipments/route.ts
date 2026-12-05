import { randomBytes, randomInt } from "node:crypto";
import { NextRequest } from "next/server";
import { cpfHash, isAdminCredentialsValid, validCpfShape, type Stop } from "@/lib/domain";
import { isAdminIpAllowed } from "@/lib/admin-ip";
import { ADMIN_SESSION_COOKIE, createAdminSession, isAdminSessionValid } from "@/lib/admin-session";
import { findBrazilianMunicipality } from "@/lib/municipalities";
import { getSupabase } from "@/lib/supabase";
export const dynamic = "force-dynamic";
export const maxDuration = 240;
type GeoInput = { name: string; coordinates?: [number, number] | null };
const PHOTO_BUCKET = "driver-photos";
const ADMIN_LIST_PAGE_SIZE = 100;
const PHOTO_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}
const DATABASE_CONFIGURATION_ERROR =
  "Banco não configurado: confira NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY nas variáveis da Vercel e faça um novo deploy.";
async function resolvePoint(point: GeoInput): Promise<GeoInput & { coordinates: [number, number] }> {
  if (point.coordinates && point.coordinates.length === 2 && point.coordinates.every(Number.isFinite)) return { name: point.name.trim(), coordinates: point.coordinates };
  const municipality = findBrazilianMunicipality(point.name);
  if (municipality) return { name: municipality.label, coordinates: municipality.coordinates };
  const email = process.env.NOMINATIM_EMAIL;
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "jsonv2"); url.searchParams.set("limit", "1"); url.searchParams.set("country", "Brazil"); url.searchParams.set("q", point.name.trim());
  if (email) url.searchParams.set("email", email);
  const response = await fetch(url, { cache: "no-store", headers: { "User-Agent": "RotaCerta/1.0 (+https://vercel.com)" }, signal: AbortSignal.timeout(15000) });
  const result = await response.json();
  if (!response.ok || !result?.[0]) throw new Error("Não encontramos a cidade “" + point.name + "”. Informe cidade e estado.");
  return { name: point.name.trim(), coordinates: [Number(result[0].lon), Number(result[0].lat)] };
}
export async function POST(request: NextRequest) {
  let input: any = null;
  let driverPhoto: File | null = null;
  if (request.headers.get("content-type")?.includes("multipart/form-data")) {
    let formData: FormData;
    try { formData = await request.formData(); } catch { return json({ error: "Não foi possível ler o formulário de entrega." }, 400); }
    const payload = formData.get("payload");
    if (typeof payload !== "string") return json({ error: "Dados do rastreamento ausentes." }, 400);
    try { input = JSON.parse(payload); } catch { return json({ error: "Dados do rastreamento inválidos." }, 400); }
    const photo = formData.get("driverPhoto");
    if (photo !== null && !(photo instanceof File)) return json({ error: "Arquivo de foto inválido." }, 400);
    if (photo instanceof File) driverPhoto = photo;
  } else input = await request.json().catch(() => null);
  if (input?.action === "admin-login") {
    if (!isAdminIpAllowed(request.headers)) return json({ error: "Acesso não permitido." }, 403);
    if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
      return json({ error: "Configure ADMIN_EMAIL e ADMIN_PASSWORD para habilitar o acesso administrativo." }, 503);
    }
    if (!isAdminCredentialsValid(String(input.email || ""), String(input.password || ""))) {
      return json({ error: "E-mail ou senha inválidos." }, 401);
    }
    const session = createAdminSession();
    if (!session) return json({ error: "Não foi possível iniciar a sessão administrativa." }, 500);
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    return json({ authenticated: true }, 200, {
      "Set-Cookie": `${ADMIN_SESSION_COOKIE}=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${secure}`,
    });
  }
  if (input?.action === "admin-session") {
    return json({
      authenticated: isAdminIpAllowed(request.headers) && isAdminSessionValid(request.cookies.get(ADMIN_SESSION_COOKIE)?.value),
    });
  }
  if (input?.action === "admin-logout") {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    return json({ authenticated: false }, 200, {
      "Set-Cookie": `${ADMIN_SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`,
    });
  }
  if (input?.action === "lookup") {
    const db = getSupabase();
    if (!db) return json({ error: DATABASE_CONFIGURATION_ERROR }, 503);
    const code = String(input.code || "").trim().toUpperCase();
    const cpf = String(input.cpf || "");
    if (!code || !validCpfShape(cpf)) return json({ error: "Informe o código do link e um CPF válido." }, 400);
    const { data, error } = await db.from("shipments").select("id,tracking_code,customer_name,origin_name,destination_name,origin_coordinates,destination_coordinates,driver_name,driver_photo_url,vehicle_label,route_geojson,stops,distance_km,duration_hours,started_at,status,created_at").eq("tracking_code", code).eq("tracking_active", true).eq("cpf_hash", cpfHash(cpf)).limit(1);
    if (error) return json({ error: "Não foi possível consultar agora." }, 500);
    if (!data?.length) return json({ error: "Não foi possível confirmar o acesso a esta entrega." }, 404);
    return json({ shipments: data });
  }
  if (!isAdminIpAllowed(request.headers)) return json({ error: "Acesso não permitido." }, 403);
  if (!input || !isAdminSessionValid(request.cookies.get(ADMIN_SESSION_COOKIE)?.value)) {
    return json({ error: "Entre com seu e-mail e senha para continuar." }, 401);
  }
  const db = getSupabase();
  if (!db) return json({ error: DATABASE_CONFIGURATION_ERROR }, 503);
  if (input.action === "admin-list") {
    const offset = Number(input.offset ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) return json({ error: "Página inválida." }, 400);
    const { data, error } = await db.from("shipments")
      .select("tracking_code,customer_name,origin_name,destination_name,tracking_active,created_at")
      .order("created_at", { ascending: false })
      .range(offset, offset + ADMIN_LIST_PAGE_SIZE);
    if (error) {
      if (error.code === "42703") return json({ error: "A estrutura do banco está desatualizada. Execute a migration 003_shipment_tracking_activation.sql no Supabase." }, 500);
      return json({ error: "Não foi possível carregar os rastreamentos." }, 500);
    }
    const rows = data || [];
    return json({
      shipments: rows.slice(0, ADMIN_LIST_PAGE_SIZE),
      hasMore: rows.length > ADMIN_LIST_PAGE_SIZE,
    });
  }
  if (input.action === "admin-set-tracking-active") {
    const trackingCode = String(input.trackingCode || "").trim().toUpperCase();
    if (!trackingCode || typeof input.trackingActive !== "boolean") {
      return json({ error: "Informe o código e o novo estado do link." }, 400);
    }
    const { data, error } = await db.from("shipments")
      .update({ tracking_active: input.trackingActive })
      .eq("tracking_code", trackingCode)
      .select("tracking_code,tracking_active")
      .maybeSingle();
    if (error) {
      if (error.code === "42703") return json({ error: "A estrutura do banco está desatualizada. Execute a migration 003_shipment_tracking_activation.sql no Supabase." }, 500);
      return json({ error: "Não foi possível atualizar o estado do link." }, 500);
    }
    if (!data) return json({ error: "Entrega não encontrada." }, 404);
    return json({ shipment: data });
  }
  if (input.action === "admin-delete") {
    const trackingCode = String(input.trackingCode || "").trim().toUpperCase();
    if (!trackingCode) return json({ error: "Informe o código do rastreamento." }, 400);
    const { data: existing, error: lookupError } = await db.from("shipments")
      .select("tracking_code,driver_photo_url")
      .eq("tracking_code", trackingCode)
      .maybeSingle();
    if (lookupError) return json({ error: "Não foi possível localizar a entrega para exclusão." }, 500);
    if (!existing) return json({ error: "Entrega não encontrada." }, 404);
    const { data: deleted, error: deleteError } = await db.from("shipments")
      .delete()
      .eq("tracking_code", trackingCode)
      .select("tracking_code")
      .maybeSingle();
    if (deleteError) return json({ error: "Não foi possível excluir a entrega." }, 500);
    if (!deleted) return json({ error: "Entrega não encontrada." }, 404);

    let warning: string | null = null;
    if (existing.driver_photo_url) {
      try {
        const projectOrigin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").origin;
        const photoUrl = new URL(existing.driver_photo_url);
        const marker = "/storage/v1/object/public/" + PHOTO_BUCKET + "/";
        const markerIndex = photoUrl.pathname.indexOf(marker);
        if (photoUrl.origin !== projectOrigin || markerIndex < 0) {
          warning = "Entrega excluída, mas não foi possível identificar a foto para removê-la.";
        } else {
          const photoPath = decodeURIComponent(photoUrl.pathname.slice(markerIndex + marker.length));
          const { error: photoError } = await db.storage.from(PHOTO_BUCKET).remove([photoPath]);
          if (photoError) warning = "Entrega excluída, mas não foi possível remover a foto do motorista.";
        }
      } catch {
        warning = "Entrega excluída, mas não foi possível remover a foto do motorista.";
      }
    }
    return json({ deleted: true, warning });
  }
  const { customerName, cpf, origin, destination, driverName, stops = [] } = input as {
    customerName: string; cpf: string; origin: GeoInput; destination: GeoInput; driverName: string; stops: (GeoInput & { dwell_minutes?: number })[];
  };
  if (!customerName?.trim() || !driverName?.trim() || !origin?.name?.trim() || !destination?.name?.trim() || !validCpfShape(cpf)) return json({ error: "Preencha nome, CPF válido, motorista, origem e destino." }, 400);
  if (!Array.isArray(stops) || stops.length > 8 || stops.some((stop) => !stop?.name?.trim())) return json({ error: "Informe no máximo oito paradas válidas." }, 400);
  let photoUpload: { bytes: Uint8Array; contentType: keyof typeof PHOTO_TYPES; extension: string } | null = null;
  if (driverPhoto) {
    if (driverPhoto.size === 0 || driverPhoto.size > 4 * 1024 * 1024) return json({ error: "A foto deve ter até 4 MB." }, 400);
    const extension = PHOTO_TYPES[driverPhoto.type as keyof typeof PHOTO_TYPES];
    if (!extension) return json({ error: "Use uma foto JPEG, PNG ou WebP." }, 415);
    let bytes: Uint8Array;
    try { bytes = new Uint8Array(await driverPhoto.arrayBuffer()); } catch { return json({ error: "Não foi possível ler a foto enviada." }, 400); }
    const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
    const isWebp = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    if (!isJpeg && !isPng && !isWebp) return json({ error: "O arquivo não parece ser uma imagem JPEG, PNG ou WebP válida." }, 415);
    photoUpload = { bytes, contentType: driverPhoto.type as keyof typeof PHOTO_TYPES, extension };
  }
  try {
    const points: (GeoInput & { coordinates: [number, number] })[] = [];
    for (const point of [origin, ...stops, destination]) {
      if (points.length && (!point.coordinates || !point.coordinates.length)) await new Promise((resolve) => setTimeout(resolve, 1100));
      points.push(await resolvePoint(point));
    }
    const coordinateString = points.map((point) => point.coordinates.join(",")).join(";");
    const routeUrl = "https://router.project-osrm.org/route/v1/driving/" + coordinateString + "?overview=full&geometries=geojson&steps=false&continue_straight=true";
    const routeResponse = await fetch(routeUrl, { cache: "no-store", signal: AbortSignal.timeout(20000) });
    if (!routeResponse.ok) return json({ error: "O serviço de rotas não respondeu. Tente novamente." }, 502);
    const routeData = await routeResponse.json(); const route = routeData.routes?.[0];
    if (!route?.geometry?.coordinates?.length) return json({ error: "Não foi possível montar uma rota para esses pontos." }, 422);
    const normalizedStops: Stop[] = points.slice(1, -1).map((point) => ({ name: point.name, coordinates: point.coordinates, dwell_minutes: randomInt(1, 5) * 60 }));
    const distanceKm = Number((route.distance / 1000).toFixed(1));
    const durationHours = Number((distanceKm / 62 + normalizedStops.reduce((sum, stop) => sum + stop.dwell_minutes / 60, 0) + 1.5).toFixed(2));
    const trackingCode = "RC-" + randomBytes(4).toString("hex").toUpperCase();
    let driverPhotoUrl: string | null = null;
    let photoPath: string | null = null;
    if (photoUpload) {
      photoPath = trackingCode + "/" + randomBytes(8).toString("hex") + "." + photoUpload.extension;
      const { error: uploadError } = await db.storage.from(PHOTO_BUCKET).upload(photoPath, photoUpload.bytes, {
        contentType: photoUpload.contentType, cacheControl: "31536000", upsert: false,
      });
      if (uploadError) return json({ error: "Não foi possível enviar a foto. Confira se a migration 002 foi aplicada." }, 500);
      driverPhotoUrl = db.storage.from(PHOTO_BUCKET).getPublicUrl(photoPath).data.publicUrl;
    }
    const { data, error } = await db.from("shipments").insert({
      tracking_code: trackingCode, cpf_hash: cpfHash(cpf), customer_name: customerName.trim(),
      origin_name: points[0].name, origin_coordinates: points[0].coordinates,
      destination_name: points[points.length - 1].name, destination_coordinates: points[points.length - 1].coordinates,
      driver_name: driverName.trim(), driver_photo_url: driverPhotoUrl, route_geojson: route.geometry, stops: normalizedStops,
      distance_km: distanceKm, duration_hours: durationHours, started_at: new Date().toISOString(), status: "in_transit",
    }).select("tracking_code,destination_name,duration_hours,started_at,stops,driver_photo_url").single();
    if (error) {
      if (photoPath) {
        const { error: cleanupError } = await db.storage.from(PHOTO_BUCKET).remove([photoPath]);
        if (cleanupError) return json({ error: "Não foi possível salvar a entrega nem remover a foto enviada." }, 500);
      }
      if (error.code === "42P01" || error.code === "42703") {
        return json({ error: "A estrutura do banco está incompleta. Execute as migrations 001 e 002 do projeto no SQL Editor do Supabase." }, 500);
      }
      return json({ error: "Não foi possível salvar a entrega no Supabase. Confira a chave secreta SUPABASE_SERVICE_ROLE_KEY e se as migrations 001 e 002 foram executadas." }, 500);
    }
    return json({ shipment: data }, 201);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Falha ao calcular a rota." }, 422);
  }
}



