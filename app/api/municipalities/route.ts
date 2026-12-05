import { NextRequest } from "next/server";
import { searchBrazilianMunicipalities } from "@/lib/municipalities";

export function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q") || "";
  const municipalities = searchBrazilianMunicipalities(query);
  return Response.json({ municipalities }, {
    headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" },
  });
}
