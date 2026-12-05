"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type * as Lf from "leaflet";
import { useParams } from "next/navigation";
import { ArrowRight, CalendarDays, Check, Gauge, MapPin, Package, Plus, Search, ShieldCheck, Truck, UserRound, X } from "lucide-react";
import type { Shipment, Stop } from "@/lib/domain";

type City = { name: string; coordinates: [number, number] };
type MunicipalityOption = { name: string; uf: string; label: string; coordinates: [number, number] };
type AdminTracking = Pick<Shipment, "tracking_code" | "customer_name" | "origin_name" | "destination_name" | "created_at"> & { tracking_active: boolean };
const CITIES: City[] = [
  { name: "Sapiranga, RS", coordinates: [-50.995, -29.638] },
  { name: "Curitiba, PR", coordinates: [-49.271, -25.429] },
  { name: "Cascavel, PR", coordinates: [-53.455, -24.957] },
  { name: "Campo Grande, MS", coordinates: [-54.620, -20.469] },
  { name: "Cuiabá, MT", coordinates: [-56.097, -15.601] },
  { name: "Porto Velho, RO", coordinates: [-63.900, -8.760] },
  { name: "Rio Branco, AC", coordinates: [-67.824, -9.975] },
  { name: "São Paulo, SP", coordinates: [-46.6333, -23.5505] }
];
const STOP_NAMES = ["Curitiba, PR", "Cascavel, PR", "Campo Grande, MS", "Porto Velho, RO"];
const city = (name: string) => CITIES.find((c) => c.name === name) || CITIES[0];
function normalizedCityName(name: string) {
  return name.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
const sampleStops: Stop[] = STOP_NAMES.map((name, i) => ({ ...city(name), dwell_minutes: [120, 180, 60, 240][i] }));
const sample: Shipment = {
  tracking_code: "RC-2849-BR", customer_name: "Ana Souza", origin_name: "Sapiranga, RS", destination_name: "Rio Branco, AC",
  driver_name: "Marcos Oliveira", vehicle_label: "Scania R 450 • Rota 04",
  route_geojson: { type: "LineString", coordinates: [] }, stops: sampleStops, distance_km: 4100,
  duration_hours: 72, started_at: new Date(Date.now() - 24 * 3600000).toISOString(), status: "in_transit"
};
function km(a: [number, number], b: [number, number]) {
  const rad = (n: number) => n * Math.PI / 180;
  const x = Math.sin(rad(b[1] - a[1]) / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(rad(b[0] - a[0]) / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}
function metrics(coords: [number, number][]) {
  const sums = [0];
  for (let i = 1; i < coords.length; i++) sums.push(sums[i - 1] + km(coords[i - 1], coords[i]));
  return sums;
}
const AVERAGE_SPEED = 62;
const SPEED_VARIATION = 8;
const SPEED_CYCLE_HOURS = 0.75;
const SPEED_ANGULAR_FREQUENCY = 2 * Math.PI / SPEED_CYCLE_HOURS;
function speedAt(drivingHours: number) {
  return AVERAGE_SPEED + SPEED_VARIATION * Math.sin(drivingHours * SPEED_ANGULAR_FREQUENCY);
}
function drivingDistanceAt(drivingHours: number) {
  return AVERAGE_SPEED * drivingHours + SPEED_VARIATION / SPEED_ANGULAR_FREQUENCY * (1 - Math.cos(drivingHours * SPEED_ANGULAR_FREQUENCY));
}
function drivingHoursForDistance(startHours: number, distance: number) {
  if (distance <= 0) return startHours;
  const target = drivingDistanceAt(startHours) + distance;
  let low = startHours;
  let high = startHours + distance / (AVERAGE_SPEED - SPEED_VARIATION);
  for (let i = 0; i < 32; i++) {
    const middle = (low + high) / 2;
    if (drivingDistanceAt(middle) < target) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}
function atDistance(coords: [number, number][], distance: number, routeDistance: number): [number, number] {
  if (!coords.length) return [-50.995, -29.638];
  const sums = metrics(coords); let i = 1;
  const geometryDistance = routeDistance > 0 ? distance * sums[sums.length - 1] / routeDistance : distance;
  if (geometryDistance <= 0) return coords[0];
  while (i < sums.length && sums[i] < geometryDistance) i++;
  if (i >= sums.length) return coords[coords.length - 1];
  const t = (geometryDistance - sums[i - 1]) / Math.max(.001, sums[i] - sums[i - 1]);
  return [coords[i - 1][0] + t * (coords[i][0] - coords[i - 1][0]), coords[i - 1][1] + t * (coords[i][1] - coords[i - 1][1])];
}
function progressFor(s: Shipment, coords: [number, number][], now: number, routeDistance: number | null) {
  const sums = metrics(coords);
  const geometryTotal = sums[sums.length - 1] || 0;
  const total = routeDistance && routeDistance > 0 ? routeDistance : geometryTotal || s.distance_km;
  let elapsed = Math.max(0, (now - new Date(s.started_at).getTime()) / 3600000);
  let last = 0; let drivingHours = 0; let completed = 0; let next = s.stops[0]?.name || s.destination_name;
  const checkpoints = s.stops.map((stop) => {
    let nearest = 0; let min = Infinity;
    coords.forEach((p, i) => { const d = km(p, stop.coordinates); if (d < min) { min = d; nearest = sums[i] || 0; } });
    return { ...stop, km: geometryTotal > 0 ? nearest * total / geometryTotal : 0 };
  }).filter((stop) => stop.km > 1 && stop.km < total - 1).sort((a, b) => a.km - b.km);
  for (let i = 0; i <= checkpoints.length; i++) {
    const end = checkpoints[i]?.km ?? total;
    const legEndHours = drivingHoursForDistance(drivingHours, end - last);
    const legHours = legEndHours - drivingHours;
    if (elapsed < legHours) {
      const currentDrivingHours = drivingHours + elapsed;
      const travelled = last + drivingDistanceAt(currentDrivingHours) - drivingDistanceAt(drivingHours);
      const remainingHours = drivingHoursForDistance(currentDrivingHours, total - travelled) - currentDrivingHours;
      return { travelled, total, progress: travelled / total, speed: Math.round(speedAt(currentDrivingHours)), completed, next: checkpoints[i]?.name || s.destination_name, nextStopDwellMinutes: checkpoints[i]?.dwell_minutes ?? 0, stopRemainingMinutes: 0, eta: Math.max(0, remainingHours + checkpoints.slice(i).reduce((n, x) => n + x.dwell_minutes / 60, 0)) };
    }
    elapsed -= legHours; drivingHours = legEndHours;
    if (checkpoints[i]) {
      const stop = checkpoints[i]; const dwell = stop.dwell_minutes / 60;
      if (elapsed < dwell) {
        const remainingHours = drivingHoursForDistance(drivingHours, total - end) - drivingHours;
        return { travelled: end, total, progress: end / total, speed: 0, completed, next: stop.name, nextStopDwellMinutes: stop.dwell_minutes, stopRemainingMinutes: Math.ceil((dwell - elapsed) * 60), eta: dwell - elapsed + remainingHours + checkpoints.slice(i + 1).reduce((n, x) => n + x.dwell_minutes / 60, 0) };
      }
      elapsed -= dwell; completed++; last = end;
    }
  }
  return { travelled: total, total, progress: 1, speed: 0, completed, next: s.destination_name, nextStopDwellMinutes: 0, stopRemainingMinutes: 0, eta: 0 };
}
function etaLabel(hours: number) {
  const n = Math.ceil(hours); if (n >= 24) return Math.floor(n / 24) + " dia" + (n >= 48 ? "s" : "") + (n % 24 ? " e " + n % 24 + " horas" : "");
  return n + " hora" + (n === 1 ? "" : "s");
}
function durationLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (!remainingMinutes) return hours + " h";
  return hours ? hours + " h " + remainingMinutes + " min" : remainingMinutes + " min";
}
function clock(d: Date) { return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(d); }

export default function Home({ adminPage = false }: { adminPage?: boolean } = {}) {
  const params = useParams<{ code?: string }>();
  const adminRoute = adminPage;
  const privateCode = params.code?.trim().toUpperCase() || "";
  const isPrivateTracking = Boolean(privateCode);
  const [adminAuthStatus, setAdminAuthStatus] = useState<"checking" | "unauthenticated" | "authenticated">("checking");
  const admin = adminRoute && adminAuthStatus === "authenticated";
  const [query, setQuery] = useState(isPrivateTracking ? "" : sample.tracking_code);
  const [shipment, setShipment] = useState<Shipment>(sample);
  const [authorized, setAuthorized] = useState(false);
  const canViewTracking = !adminRoute && (!isPrivateTracking || authorized);
  const [coords, setCoords] = useState<[number, number][]>([]);
  const [routeDistance, setRouteDistance] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(0);
  const [driverPhoto, setDriverPhoto] = useState<File | null>(null);
  const [driverPhotoPreview, setDriverPhotoPreview] = useState("");
  const [form, setForm] = useState({ customerName: "", cpf: "", driverName: "Marcos Oliveira", origin: "Sapiranga, RS", destination: "Rio Branco, AC", stops: [...STOP_NAMES] }); const [stopDraft, setStopDraft] = useState("");
  const [originOptions, setOriginOptions] = useState<MunicipalityOption[]>([]);
  const [destinationOptions, setDestinationOptions] = useState<MunicipalityOption[]>([]);
  const [stopOptions, setStopOptions] = useState<MunicipalityOption[]>([]);
  const [routeSuggestions, setRouteSuggestions] = useState<MunicipalityOption[]>([]);
  const [suggestionsBusy, setSuggestionsBusy] = useState(false);
  const [adminShipments, setAdminShipments] = useState<AdminTracking[]>([]);
  const [adminListBusy, setAdminListBusy] = useState(false);
  const [adminListHasMore, setAdminListHasMore] = useState(false);
  const [adminListError, setAdminListError] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [created, setCreated] = useState("");
  const [linkCopied, setLinkCopied] = useState(false);
  const mapRef = useRef<HTMLDivElement>(null);
  const map = useRef<Lf.Map | null>(null);
  const truck = useRef<Lf.Marker | null>(null);
  const line = useRef<Lf.Polyline | null>(null);
  const dots = useRef<Lf.LayerGroup | null>(null);
  const progress = progressFor(shipment, coords, now, routeDistance);
  const atStop = progress.speed === 0 && progress.progress < 1;
  const travelledKm = Math.round(progress.travelled * 10) / 10;
  const remainingKm = Math.max(0, Math.round(progress.total * 10) / 10 - travelledKm);

  const loadAdminShipments = useCallback(async (offset: number, replace: boolean) => {
    setAdminListBusy(true);
    setAdminListError("");
    try {
      const response = await fetch("/api/shipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "admin-list", offset }),
      });
      const body: { shipments: AdminTracking[]; hasMore: boolean; error?: string } = await response.json();
      if (!response.ok) throw new Error(body.error || "Não foi possível carregar os rastreamentos.");
      setAdminShipments((current) => replace ? body.shipments : [...current, ...body.shipments]);
      setAdminListHasMore(body.hasMore);
    } catch (error) {
      setAdminListError(error instanceof Error ? error.message : "Não foi possível carregar os rastreamentos.");
    } finally {
      setAdminListBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!driverPhoto) { setDriverPhotoPreview(""); return; }
    const preview = URL.createObjectURL(driverPhoto);
    setDriverPhotoPreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [driverPhoto]);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1300);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!adminRoute) return;
    let active = true;
    fetch("/api/shipments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "admin-session" }),
    }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Não foi possível verificar a sessão.");
      if (active) setAdminAuthStatus(body.authenticated ? "authenticated" : "unauthenticated");
    }).catch((error) => {
      if (active) {
        setAdminAuthStatus("unauthenticated");
        setMessage(error instanceof Error ? error.message : "Não foi possível verificar a sessão.");
      }
    });
    return () => { active = false; };
  }, [adminRoute]);

  useEffect(() => {
    if (!admin) {
      setAdminShipments([]);
      setAdminListHasMore(false);
      setAdminListError("");
      return;
    }
    void loadAdminShipments(0, true);
  }, [admin, loadAdminShipments]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const search = async (query: string) => {
          if (query.trim().length < 2) return [];
          const response = await fetch("/api/municipalities?q=" + encodeURIComponent(query));
          const body: { municipalities: MunicipalityOption[]; error?: string } = await response.json();
          if (!response.ok) throw new Error(body.error || "Não foi possível buscar municípios.");
          return body.municipalities;
        };
        const [origins, destinations, stops] = await Promise.all([
          search(form.origin),
          search(form.destination),
          search(stopDraft),
        ]);
        if (active) {
          setOriginOptions(origins);
          setDestinationOptions(destinations);
          setStopOptions(stops);
        }
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : "Não foi possível buscar municípios.");
      }
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [form.origin, form.destination, stopDraft]);

  useEffect(() => {
    const origin = originOptions.find((option) => normalizedCityName(option.label) === normalizedCityName(form.origin));
    const destination = destinationOptions.find((option) => normalizedCityName(option.label) === normalizedCityName(form.destination));
    if (!origin || !destination) {
      setRouteSuggestions([]);
      setSuggestionsBusy(false);
      return;
    }

    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSuggestionsBusy(true);
      setMessage("");
      try {
        const response = await fetch("/api/route-suggestions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ origin: origin.label, destination: destination.label }),
          signal: controller.signal,
        });
        const body: { suggestions: MunicipalityOption[]; error?: string } = await response.json();
        if (!response.ok) throw new Error(body.error || "Não foi possível sugerir paradas para esta rota.");
        if (active) {
          setRouteSuggestions(body.suggestions);
          setForm((old) => ({
            ...old,
            stops: body.suggestions.map((suggestion) => suggestion.label),
          }));
        }
      } catch (error) {
        if (active && !controller.signal.aborted) {
          setRouteSuggestions([]);
          setForm((old) => ({ ...old, stops: [] }));
          setMessage(error instanceof Error ? error.message : "Não foi possível sugerir paradas para esta rota.");
        }
      } finally {
        if (active) setSuggestionsBusy(false);
      }
    }, 500);
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [form.origin, form.destination, originOptions, destinationOptions]);

  useEffect(() => {
    let done = false;
    async function load() {
      if (adminRoute || (isPrivateTracking && !authorized)) return;
      setCoords([]);
      setRouteDistance(null);
      if (shipment.route_geojson.coordinates.length > 1) {
        setCoords(shipment.route_geojson.coordinates);
        setRouteDistance(shipment.distance_km);
        return;
      }
      const points = [city(shipment.origin_name), ...shipment.stops, city(shipment.destination_name)];
      const query = points.map((p) => p.coordinates.join(",")).join(";");
      try {
        const r = await fetch("https://router.project-osrm.org/route/v1/driving/" + query + "?overview=full&geometries=geojson&continue_straight=true");
        const data = await r.json();
        const route = data.routes?.[0];
        if (!done && route?.geometry?.coordinates?.length) {
          const routeCoords = route.geometry.coordinates as [number, number][];
          const geometrySums = metrics(routeCoords);
          const distanceKm = Number(route.distance) / 1000;
          setCoords(routeCoords);
          setRouteDistance(Number.isFinite(distanceKm) && distanceKm > 0 ? distanceKm : geometrySums[geometrySums.length - 1]);
        }
      } catch { if (!done) setMessage("Não foi possível carregar o mapa. Confira a conexão e tente novamente."); }
    }
    load();
    return () => { done = true; };
  }, [shipment, isPrivateTracking, authorized, adminRoute]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (adminRoute || !mapRef.current || map.current) return;
      const L = await import("leaflet");
      if (cancelled || !mapRef.current) return;
      const m = L.map(mapRef.current, { zoomControl: false }).setView([-17.2, -54.2], 4);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
      L.control.zoom({ position: "topleft" }).addTo(m);
      map.current = m; dots.current = L.layerGroup().addTo(m);
      truck.current = L.marker([-29.638, -50.995], { zIndexOffset: 1000, icon: L.divIcon({ className: "truck-div-icon", html: '<div class="truck-pin"><span class="truck-pulse"></span><span class="truck-emoji">🚚</span></div>', iconSize: [48, 48], iconAnchor: [24, 24] }) }).addTo(m);
    }
    init();
    return () => { cancelled = true; };
  }, [isPrivateTracking, authorized, adminRoute]);

  useEffect(() => {
    async function draw() {
      if (!map.current || coords.length < 2) return;
      const L = await import("leaflet"); if (!map.current) return;
      line.current?.remove(); dots.current?.clearLayers();
      const points = coords.map((p) => [p[1], p[0]] as [number, number]);
      L.polyline(points, { color: "#fff", weight: 10, opacity: .9 }).addTo(map.current);
      line.current = L.polyline(points, { color: "#246bfe", weight: 5, opacity: .97 }).addTo(map.current);
      map.current.fitBounds(points, { padding: [55, 55], maxZoom: 6 });
      const pin = (label: string, type: string) => L.divIcon({ className: "map-label-icon", html: '<span class="map-stop ' + type + '">' + label + '</span>', iconSize: [28, 28], iconAnchor: [14, 14] });
      const origin = { name: shipment.origin_name, coordinates: shipment.origin_coordinates || city(shipment.origin_name).coordinates }; const dest = { name: shipment.destination_name, coordinates: shipment.destination_coordinates || city(shipment.destination_name).coordinates };
      L.marker([origin.coordinates[1], origin.coordinates[0]], { icon: pin("A", "origin-stop") }).bindTooltip("Saída · " + origin.name).addTo(dots.current!);
      shipment.stops.forEach((s, i) => L.marker([s.coordinates[1], s.coordinates[0]], { icon: pin(String(i + 1), "route-stop") }).bindTooltip("Parada · " + s.name).addTo(dots.current!));
      L.marker([dest.coordinates[1], dest.coordinates[0]], { icon: pin("⌖", "destination-stop") }).bindTooltip("Destino · " + dest.name).addTo(dots.current!);
    }
    draw();
  }, [coords, shipment]);

  useEffect(() => {
    if (!truck.current || !coords.length) return;
    const p = atDistance(coords, progress.travelled, progress.total);
    truck.current.setLatLng([p[1], p[0]]);
  }, [progress.travelled, coords]);

  async function track(event?: FormEvent) {
    event?.preventDefault();
    setMessage("");
    if (!isPrivateTracking) {
      const code = query.trim().toUpperCase();
      if (code) window.location.assign("/rastreio/" + encodeURIComponent(code));
      return;
    }
    setBusy(true);
    if (privateCode === sample.tracking_code && query.replace(/\D/g, "") === "52998224725") {
      setShipment({ ...sample, started_at: new Date(Date.now() - 24 * 3600000).toISOString() });
      setAuthorized(true);
      setBusy(false);
      return;
    }
    try {
      const r = await fetch("/api/shipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "lookup", code: privateCode, cpf: query }),
      });
      const body = await r.json();
      if (!r.ok) throw new Error(body.error || "Não foi possível localizar a entrega.");
      setShipment(body.shipments[0]);
      setAuthorized(true);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Erro ao consultar."); }
    finally { setBusy(false); }
  }

  async function loginAdmin(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/shipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "admin-login", email: adminEmail, password: adminPassword }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Não foi possível entrar.");
      setAdminAuthStatus("authenticated");
      setAdminPassword("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível entrar.");
    } finally {
      setBusy(false);
    }
  }

  async function logoutAdmin() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/shipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "admin-logout" }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Não foi possível encerrar a sessão.");
      setAdminAuthStatus("unauthenticated");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível encerrar a sessão.");
    } finally {
      setBusy(false);
    }
  }

  async function writeTrackingLink(trackingCode: string) {
    const link = window.location.origin + "/rastreio/" + encodeURIComponent(trackingCode);
    try {
      await navigator.clipboard.writeText(link);
      return true;
    } catch {
      return false;
    }
  }

  async function copyShipmentLink() {
    const copied = await writeTrackingLink(created);
    setLinkCopied(copied);
    if (!copied) setMessage("Não foi possível copiar o link. Abra-o e copie o endereço do navegador.");
  }

  async function copyAdminTrackingLink(trackingCode: string) {
    const copied = await writeTrackingLink(trackingCode);
    setMessage(copied ? "Link copiado para a área de transferência." : "Não foi possível copiar o link.");
  }

  async function updateTrackingAccess(shipment: AdminTracking) {
    const trackingActive = !shipment.tracking_active;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/shipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "admin-set-tracking-active",
          trackingCode: shipment.tracking_code,
          trackingActive,
        }),
      });
      const body: { shipment?: { tracking_active: boolean }; error?: string } = await response.json();
      if (!response.ok || !body.shipment) throw new Error(body.error || "Não foi possível atualizar o link.");
      const updatedTrackingActive = body.shipment.tracking_active;
      setAdminShipments((current) => current.map((item) =>
        item.tracking_code === shipment.tracking_code
          ? { ...item, tracking_active: updatedTrackingActive }
          : item,
      ));
      setMessage(trackingActive ? "Link reativado." : "Link desativado; o cliente não pode mais consultá-lo.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível atualizar o link.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteAdminTracking(shipment: AdminTracking) {
    const confirmed = window.confirm(
      "Excluir permanentemente o rastreamento de " + shipment.customer_name +
      "? O cliente não poderá mais consultar este link.",
    );
    if (!confirmed) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/shipments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "admin-delete", trackingCode: shipment.tracking_code }),
      });
      const body: { deleted?: boolean; warning?: string | null; error?: string } = await response.json();
      if (!response.ok || !body.deleted) throw new Error(body.error || "Não foi possível excluir o rastreamento.");
      setAdminShipments((current) => current.filter((item) => item.tracking_code !== shipment.tracking_code));
      setMessage(body.warning || "Rastreamento excluído; o link não pode mais ser consultado.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível excluir o rastreamento.");
    } finally {
      setBusy(false);
    }
  }

  async function create(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage(""); setCreated(""); setLinkCopied(false);
    const point = (name: string) => { const known = CITIES.find((c) => c.name.toLowerCase() === name.trim().toLowerCase()); return known ? known : { name: name.trim(), coordinates: null }; }; const stops = form.stops.map((name) => point(name));
    try {
      const payload = new FormData();
      payload.set("payload", JSON.stringify({ ...form, origin: point(form.origin), destination: point(form.destination), stops }));
      if (driverPhoto) payload.set("driverPhoto", driverPhoto);
      const r = await fetch("/api/shipments", { method: "POST", body: payload });
      const body = await r.json(); if (!r.ok) throw new Error(body.error || "Não foi possível criar.");
      setCreated(body.shipment.tracking_code);
      await loadAdminShipments(0, true);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Erro ao criar entrega."); }
    finally { setBusy(false); }
  }
  function toggleStop(name: string) { setForm((old) => ({ ...old, stops: old.stops.includes(name) ? old.stops.filter((x) => x !== name) : [...old.stops, name] })); }
  function updateEndpoint(field: "origin" | "destination", value: string) {
    setForm((old) => {
      return { ...old, [field]: value, stops: [] };
    });
    setRouteSuggestions([]);
    setStopDraft("");
  }

  return <main>
    <header className="topbar">
      <a className="brand" href="/"><span className="brand-mark"><i/><i/><i/></span><span>ROTA <b>CERTA</b></span></a>
      <nav>{adminRoute ? <a href="/"><MapPin size={16}/>Página pública</a> : <><a href="#"><MapPin size={16}/>Rastrear</a><a href="#how"><Package size={16}/>Como funciona</a><a href="#help">Ajuda</a></>}</nav>
      {admin && <button className="admin-open" disabled={busy} onClick={logoutAdmin}>Sair do painel</button>}
    </header>
    <section className="intro">
      <div><span className="eyebrow"><i/>{adminRoute ? "ÁREA RESTRITA" : "RASTREAMENTO DE PONTA A PONTA"}</span><h1>{adminRoute ? admin ? "Painel de entregas" : adminAuthStatus === "checking" ? "Verificando acesso" : "Acesso administrativo" : isPrivateTracking && !authorized ? "Rastreio protegido" : "Acompanhe sua entrega"}</h1><p>{adminRoute ? admin ? "Configure as entregas e compartilhe cada link privado com seu cliente." : adminAuthStatus === "checking" ? "Verificando sua sessão segura." : "Entre com seu e-mail e senha para continuar." : isPrivateTracking && !authorized ? "Informe o CPF do destinatário para acessar esta entrega." : "Veja o trajeto, as paradas e a previsão de chegada da sua encomenda."}</p></div>
      {adminRoute ? admin ? <div className="admin-intro"><ShieldCheck size={17}/>Sessão protegida</div> : null : !isPrivateTracking || !authorized ? <form className="lookup" onSubmit={track}>
        <div className="tabs"><span className="selected">{isPrivateTracking ? "Entrega · " + privateCode : "Código de rastreio"}</span></div>
        <div className="lookup-row"><label><Search size={18}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={isPrivateTracking ? "CPF do destinatário" : "Ex.: RC-2849-BR"} inputMode={isPrivateTracking ? "numeric" : "text"} autoComplete={isPrivateTracking ? "off" : "on"}/></label><button className="primary" disabled={busy || !query.trim()}>{busy ? "Verificando…" : isPrivateTracking ? "Acessar entrega" : "Continuar"}<ArrowRight size={17}/></button></div>
      </form> : <div className="admin-intro"><ShieldCheck size={17}/>Acesso confirmado · #{privateCode}</div>}
    </section>
    {message && <div className="message">{message}</div>}
    {adminRoute ? admin ? <section className="admin-layout">
      <form className="admin-form" onSubmit={create}><div className="panel-title"><div><span className="eyebrow">NOVA VIAGEM</span><h2>Criar rastreamento</h2></div><span className="secure">● Seguro</span></div>
        <div className="form-grid"><label>Nome do cliente<input required value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} placeholder="Ex.: Ana Souza"/></label><label>CPF do destinatário<input required value={form.cpf} onChange={(e) => setForm({ ...form, cpf: e.target.value })} placeholder="000.000.000-00" inputMode="numeric"/></label></div>
        <div className="form-grid"><label>Ponto de saída<input list="origin-city-list" required value={form.origin} onChange={(e) => updateEndpoint("origin", e.target.value)} placeholder="Pesquise município e UF"/><datalist id="origin-city-list">{originOptions.map((option) => <option key={option.label} value={option.label}/>)}</datalist></label><label>Destino final<input list="destination-city-list" required value={form.destination} onChange={(e) => updateEndpoint("destination", e.target.value)} placeholder="Pesquise município e UF"/><datalist id="destination-city-list">{destinationOptions.map((option) => <option key={option.label} value={option.label}/>)}</datalist></label></div>
        <label>Nome do motorista<input required value={form.driverName} onChange={(e) => setForm({ ...form, driverName: e.target.value })} placeholder="Nome do motorista"/></label>
        <div className="photo-field"><label>Foto do motorista<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setDriverPhoto(e.target.files?.[0] || null)}/></label>{driverPhotoPreview && <img className="photo-preview" src={driverPhotoPreview} alt="Prévia da foto do motorista"/>}</div><small className="form-hint">JPEG, PNG ou WebP · máximo 4 MB</small>
        <div className="stops"><div className="stop-title">Cidades intermediárias da rota <span>{suggestionsBusy ? "CALCULANDO" : "SUGESTÃO DE ROTA"}</span></div><div className="stop-grid">{suggestionsBusy ? <small>Buscando municípios ao longo das estradas…</small> : routeSuggestions.length ? routeSuggestions.map((option) => <button type="button" key={option.label} className={form.stops.includes(option.label) ? "chosen" : ""} onClick={() => toggleStop(option.label)}><span>{form.stops.includes(option.label) ? <Check size={12}/> : ""}</span>{option.label}</button>) : <small>Selecione origem e destino na lista de municípios para ver as sugestões.</small>}</div><div className="custom-stop"><input list="stop-city-list" value={stopDraft} onChange={(e) => setStopDraft(e.target.value)} placeholder="Pesquisar qualquer município para adicionar"/><datalist id="stop-city-list">{stopOptions.map((option) => <option key={option.label} value={option.label}/>)}</datalist><button type="button" disabled={!stopDraft.trim() || form.stops.includes(stopDraft.trim())} onClick={() => { setForm({ ...form, stops: [...form.stops, stopDraft.trim()] }); setStopDraft(""); }}><Plus size={14}/>Adicionar</button></div><div className="selected-stops">{form.stops.map((name) => <button type="button" key={name} onClick={() => toggleStop(name)}>{name}<X size={12}/></button>)}</div><small>Pesquise qualquer município brasileiro como parada; as sugestões são calculadas pela rota rodoviária.</small></div>
        {created && <div className="created"><Check size={16}/>Rastreamento criado: <b>{created}</b><small>Envie o link exclusivo ao cliente e peça a confirmação do CPF.</small><a className="shipment-link" href={"/rastreio/" + encodeURIComponent(created)} target="_blank" rel="noreferrer">Abrir página do cliente</a><button type="button" className="copy-link" onClick={copyShipmentLink}>{linkCopied ? "Link copiado" : "Copiar link exclusivo"}</button></div>}
        <button className="primary full" disabled={busy}>{busy ? "Calculando e salvando…" : "Criar entrega e gerar código"}<ArrowRight size={17}/></button>
        <p className="fineprint">A viagem fica salva no Supabase. Ao consultar depois, o rastreamento retoma o ponto correspondente à data de início.</p>
      </form>
      <aside className="admin-aside"><div className="aside-icon"><Truck size={26}/></div><h3>Da origem ao destino, com cada parada no caminho.</h3><p>A rota é calculada pelas estradas do mapa. O andamento usa o horário inicial da viagem, então continua avançando com o site fechado.</p>{["Defina origem, destino, motorista e paradas.", "Compartilhe o link exclusivo com o cliente.", "O cliente confirma o CPF para acessar a entrega."].map((x, i) => <div className="aside-step" key={x}><span>{i + 1}</span>{x}</div>)}<div className="storage">🔒 Dados persistidos no Supabase. O CPF é armazenado como hash.</div></aside>
      <section className="admin-records">
        <div className="admin-records-header">
          <div><span className="eyebrow">RASTREAMENTOS</span><h2>Links gerados</h2><p>Links ativos permitem consulta; links inativos ficam bloqueados para o cliente.</p></div>
          <span>{adminShipments.length} carregados</span>
        </div>
        {adminListError ? <p className="admin-records-error" role="alert">{adminListError}</p> : adminShipments.length ? <div className="admin-tracking-list">
          {adminShipments.map((shipment) => <article className="admin-tracking-card" key={shipment.tracking_code}>
            <div className="admin-tracking-main">
              <div><b>{shipment.customer_name}</b><small>{shipment.origin_name} → {shipment.destination_name}</small></div>
              <span className={"tracking-badge " + (shipment.tracking_active ? "active" : "inactive")}>{shipment.tracking_active ? "ATIVO" : "INATIVO"}</span>
            </div>
            <div className="admin-tracking-meta"><span>#{shipment.tracking_code}</span><span>{shipment.created_at ? new Date(shipment.created_at).toLocaleString("pt-BR") : "Data indisponível"}</span></div>
            <div className="admin-tracking-actions">
              <a href={"/rastreio/" + encodeURIComponent(shipment.tracking_code)} target="_blank" rel="noreferrer">Abrir link</a>
              <button type="button" disabled={busy} onClick={() => copyAdminTrackingLink(shipment.tracking_code)}>Copiar link</button>
              <button type="button" disabled={busy} onClick={() => updateTrackingAccess(shipment)}>{shipment.tracking_active ? "Desativar" : "Reativar"}</button>
              <button type="button" className="delete" disabled={busy} onClick={() => deleteAdminTracking(shipment)}>Excluir</button>
            </div>
          </article>)}
        </div> : <p className="admin-records-empty">{adminListBusy ? "Carregando links…" : "Nenhum rastreamento foi gerado ainda."}</p>}
        {adminListHasMore && <button className="load-more-links" type="button" disabled={adminListBusy} onClick={() => loadAdminShipments(adminShipments.length, false)}>{adminListBusy ? "Carregando…" : "Carregar mais links"}</button>}
      </section>
    </section> : adminAuthStatus === "checking" ? <div className="admin-checking">Verificando sessão administrativa…</div> : <section className="admin-login"><form className="admin-form" onSubmit={loginAdmin}>
      <div className="panel-title"><div><span className="eyebrow">ACESSO RESTRITO</span><h2>Entrar no painel</h2></div><ShieldCheck size={22}/></div>
      <label>E-mail<input type="email" required autoComplete="username" value={adminEmail} onChange={(event) => setAdminEmail(event.target.value)} placeholder="seu@email.com"/></label>
      <label>Senha<input type="password" required autoComplete="current-password" value={adminPassword} onChange={(event) => setAdminPassword(event.target.value)} placeholder="Sua senha de administrador"/></label>
      <button className="primary full" disabled={busy}>{busy ? "Verificando…" : "Entrar"}<ArrowRight size={17}/></button>
    </form></section> : canViewTracking ? <>
      <section className="tracking">
        <div className="map-card"><div className="map" ref={mapRef}/><div className="map-live"><i/> AO VIVO <span>•</span> Atualizado agora</div><div className="legend"><span><i className="origin">A</i>Saída</span><span><i className="dest">⌖</i>Destino</span><span><i>1</i>Parada</span></div><button className="locate" aria-label="Centralizar no caminhão" onClick={() => { const p = atDistance(coords, progress.travelled, progress.total); map.current?.panTo([p[1], p[0]], { animate: true }); }}>◎</button><div className="route-title"><Truck size={17}/><span><b>{shipment.origin_name}</b><small>até {shipment.destination_name}</small></span></div></div>
        <aside className="details">
          <div className="status"><span><Truck size={27}/></span><div><b>{progress.progress >= 1 ? "ENTREGA CONCLUÍDA" : atStop ? "DESCARREGANDO" : "EM TRÂNSITO"}</b><small>{atStop ? "Descarga em andamento · restam " + durationLabel(progress.stopRemainingMinutes) : "Seu pedido está a caminho do destino."}</small></div></div>
          <div className="driver-speed"><div>{shipment.driver_photo_url ? <img className="avatar-photo" src={shipment.driver_photo_url} alt={"Foto de " + shipment.driver_name}/> : <i className="avatar"><UserRound size={21}/></i>}<span><small>Motorista</small><b>{shipment.driver_name}</b><small>{shipment.vehicle_label}</small></span></div><div className="speed"><Gauge size={27}/><span><small>Velocidade</small><b>{progress.speed} km/h</b><small>{atStop ? "Parado para descarga" : "na estrada"}</small></span></div></div>
          <div className="eta-stops"><div><CalendarDays size={20}/><span><small>Previsão de chegada</small><b>{etaLabel(progress.eta)}</b><small>{new Date(now + progress.eta * 3600000).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" })} · aprox. {clock(new Date(now + progress.eta * 3600000))}</small></span></div><div><MapPin size={20}/><span><small>Próxima parada</small><b>{progress.next}</b><small>{progress.nextStopDwellMinutes ? "Descarga prevista: " + durationLabel(progress.nextStopDwellMinutes) : "Destino final"}</small></span></div></div>
          <div className="progress"><div><b>Progresso da rota</b><span>{progress.completed} de {shipment.stops.length} paradas concluídas</span></div><i><span style={{ width: Math.max(0, Math.min(100, progress.progress * 100)) + "%" }}/></i><small><span>{travelledKm.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km percorridos</span><span>{remainingKm.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km restantes</span></small></div>
          <div className="events"><div className="events-title"><h2>Etapas da entrega</h2><span>#{shipment.tracking_code}</span></div><div className="event"><i className="done"><Check size={11}/></i><span><b>{atStop ? "Descarga em andamento" : "Pedido em trânsito"}</b><small>{atStop ? progress.next + " · restam " + durationLabel(progress.stopRemainingMinutes) : "Seguindo pela rota até " + progress.next + "."}</small></span><time>Agora</time></div>{shipment.stops.map((stop, index) => { const isComplete = index < progress.completed; const isCurrent = index === progress.completed; return <div className="event" key={stop.name}><i className={isComplete ? "done" : ""}>{isComplete ? <Check size={11}/> : index + 1}</i><span><b>{stop.name}</b><small>{isComplete ? "Parada concluída" : isCurrent && atStop ? "Descarregando agora" : isCurrent ? "Próxima parada" : "Parada programada"} · descarga: {durationLabel(stop.dwell_minutes)}</small></span><time>{isComplete ? "Concluída" : isCurrent && atStop ? durationLabel(progress.stopRemainingMinutes) + " rest." : "Prevista"}</time></div>; })}<div className="event"><i className={progress.progress >= 1 ? "done" : "pending"}>{progress.progress >= 1 ? <Check size={11}/> : shipment.stops.length + 1}</i><span><b>Entrega ao destinatário</b><small>{shipment.destination_name}</small></span><time>{progress.progress >= 1 ? "Concluída" : etaLabel(progress.eta)}</time></div></div>
          <div className="sample-control"><span><i/>AO VIVO</span><span>#{shipment.tracking_code}</span></div>
        </aside>
      </section>
      <section className="below" id="how"><span><i className="eyebrow">CLAREZA EM CADA ETAPA</i><h2>Sua encomenda, com caminho e previsão.</h2></span><p>A rota segue estradas reais no mapa. A posição avança continuamente conforme o horário de início da viagem e as paradas programadas.</p>      </section>
    </> : <section className="tracking-gate"><ShieldCheck size={30}/><h2>Esta entrega é exclusiva</h2><p>Use o link recebido e confirme o CPF cadastrado pelo remetente para acompanhar a encomenda.</p></section>}
    <footer id="help"><a className="brand" href="#"><span className="brand-mark"><i/><i/><i/></span><span>ROTA <b>CERTA</b></span></a><span>© 2026 Rota Certa · Rastreamento de encomendas</span><a href="#help">Central de ajuda</a></footer>
  </main>;
}




