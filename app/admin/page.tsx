import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { isAdminIpAllowed } from "@/lib/admin-ip";
import Home from "../page";

export default async function AdminPage() {
  if (!isAdminIpAllowed(await headers())) notFound();
  return <Home adminPage />;
}
