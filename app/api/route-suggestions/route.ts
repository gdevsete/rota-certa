import { NextRequest } from "next/server";
import { isAdminIpAllowed } from "@/lib/admin-ip";
import { ADMIN_SESSION_COOKIE, isAdminSessionValid } from "@/lib/admin-session";
import { brazilianMunicipalities, findBrazilianMunicipality } from "@/lib/municipalities";

type Coordinate = [number, number];
type RouteCandidate = { name: string; uf: string; coordinates: Coordinate; progress: number; offsetKm: number };

function distanceSquared(point: Coordinate, sample: Coordinate) {
  const latitudeScale = 111.32;
  const longitudeScale = latitudeScale * Math.cos(((point[1] + sample[1]) / 2) * Math.PI / 180);
  const deltaLongitude = (point[0] - sample[0]) * longitudeScale;
  const deltaLatitude = (point[1] - sample[1]) * latitudeScale;
  return deltaLongitude * deltaLongitude + deltaLatitude * deltaLatitude;
}

export async function POST(request: NextRequest) {
  if (!isAdminIpAllowed(request.headers)) {
    return Response.json({ error: "Acesso não permitido." }, { status: 403 });
  }
  if (!isAdminSessionValid(request.cookies.get(ADMIN_SESSION_COOKIE)?.value)) {
    return Response.json({ error: "Entre com seu e-mail e senha para continuar." }, { status: 401 });
  }
  const input = await request.json().catch(() => null);
  const origin = findBrazilianMunicipality(String(input?.origin || ""));
  const destination = findBrazilianMunicipality(String(input?.destination || ""));
  if (!origin || !destination) {
    return Response.json({ error: "Selecione municípios válidos com a sigla do estado." }, { status: 400 });
  }
  if (origin.label === destination.label) {
    return Response.json({ suggestions: [] });
  }

  const coordinates = [origin.coordinates, destination.coordinates].map((point) => point.join(",")).join(";");
  let routeResponse: Response;
  try {
    routeResponse = await fetch(
      "https://router.project-osrm.org/route/v1/driving/" + coordinates + "?overview=full&geometries=geojson&steps=false",
      { cache: "no-store", signal: AbortSignal.timeout(20000) },
    );
  } catch {
    return Response.json({ error: "Não foi possível calcular sugestões de paradas agora. Tente novamente." }, { status: 502 });
  }
  if (!routeResponse.ok) {
    return Response.json({ error: "O serviço de rotas não respondeu ao buscar as paradas sugeridas." }, { status: 502 });
  }
  const routeData = await routeResponse.json();
  const route = routeData.routes?.[0];
  const routeCoordinates = route?.geometry?.coordinates as Coordinate[] | undefined;
  if (!routeCoordinates || routeCoordinates.length < 2) {
    return Response.json({ error: "Não encontramos uma rota rodoviária entre esses municípios." }, { status: 422 });
  }

  const sampleCount = Math.min(180, routeCoordinates.length);
  const samples = Array.from({ length: sampleCount }, (_, index) =>
    routeCoordinates[Math.round(index * (routeCoordinates.length - 1) / Math.max(1, sampleCount - 1))],
  );
  const candidates: RouteCandidate[] = [];
  for (const municipality of brazilianMunicipalities) {
    if (municipality.label === origin.label || municipality.label === destination.label) continue;
    let nearestDistanceSquared = Infinity;
    let nearestProgress = 0;
    for (let index = 0; index < samples.length; index++) {
      const candidateDistanceSquared = distanceSquared(municipality.coordinates, samples[index]);
      if (candidateDistanceSquared < nearestDistanceSquared) {
        nearestDistanceSquared = candidateDistanceSquared;
        nearestProgress = index / Math.max(1, samples.length - 1);
      }
    }
    const offsetKm = Math.sqrt(nearestDistanceSquared);
    if (nearestProgress > 0.08 && nearestProgress < 0.92 && offsetKm <= 45) {
      candidates.push({
        name: municipality.name,
        uf: municipality.uf,
        coordinates: municipality.coordinates,
        progress: nearestProgress,
        offsetKm,
      });
    }
  }

  const selected: RouteCandidate[] = [];
  for (const target of [0.2, 0.4, 0.6, 0.8]) {
    const next = candidates
      .filter((candidate) => !selected.includes(candidate))
      .sort((a, b) => {
        const scoreA = Math.abs(a.progress - target) + a.offsetKm / 1000;
        const scoreB = Math.abs(b.progress - target) + b.offsetKm / 1000;
        return scoreA - scoreB;
      })[0];
    if (next) selected.push(next);
  }

  return Response.json({
    suggestions: selected
      .sort((a, b) => a.progress - b.progress)
      .map(({ name, uf, coordinates: point }) => ({ name, uf, label: name + ", " + uf, coordinates: point })),
  }, { headers: { "Cache-Control": "private, max-age=3600" } });
}
