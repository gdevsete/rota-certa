import type { Metadata } from "next";
import "leaflet/dist/leaflet.css";
import "./globals.css";
export const metadata: Metadata = { title: "Rota Certa | Acompanhe sua entrega", description: "Acompanhe sua encomenda pela rota e veja as próximas paradas." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
