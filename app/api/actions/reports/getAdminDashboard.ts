"use server";

import {
  AdminDashboardData,
  buildAdminDashboard,
} from "@/server/reports/dashboard";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findAdminDashboard() {
  return adminReadAction<AdminDashboardData>(() => buildAdminDashboard());
}
