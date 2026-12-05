import municipalityRows from "./data/brazilian-municipalities.json";

type MunicipalityRow = [name: string, uf: string, latitude: number, longitude: number];

export type Municipality = {
  name: string;
  uf: string;
  label: string;
  coordinates: [longitude: number, latitude: number];
};

const rows: MunicipalityRow[] = municipalityRows.map((row) => {
  const [name, uf, latitude, longitude] = row;
  if (typeof name !== "string" || typeof uf !== "string" ||
    typeof latitude !== "number" || typeof longitude !== "number") {
    throw new Error("Dados de município inválidos.");
  }
  return [name, uf, latitude, longitude];
});

export const brazilianMunicipalities: Municipality[] = rows.map(([name, uf, latitude, longitude]) => ({
  name,
  uf,
  label: name + ", " + uf,
  coordinates: [longitude, latitude],
}));

function normalize(value: string) {
  return value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function findBrazilianMunicipality(value: string) {
  const [name, uf = ""] = value.split(",").map((part) => normalize(part));
  if (!name) return null;
  const matches = brazilianMunicipalities.filter((municipality) =>
    normalize(municipality.name) === name && (!uf || normalize(municipality.uf) === uf),
  );
  return matches.length === 1 ? matches[0] : null;
}

export function searchBrazilianMunicipalities(query: string, limit = 12) {
  const normalizedQuery = normalize(query);
  if (normalizedQuery.length < 2) return [];
  return brazilianMunicipalities
    .filter((municipality) => normalize(municipality.label).includes(normalizedQuery))
    .sort((a, b) => {
      const aStartsWithQuery = normalize(a.label).startsWith(normalizedQuery);
      const bStartsWithQuery = normalize(b.label).startsWith(normalizedQuery);
      return Number(bStartsWithQuery) - Number(aStartsWithQuery) || a.label.localeCompare(b.label, "pt-BR");
    })
    .slice(0, limit);
}
