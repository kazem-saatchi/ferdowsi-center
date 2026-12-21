import { verifyToken } from "@/utils/auth";
import { ADMIN_PANEL_ROLES, hasRole } from "@/utils/permissions";
import EmptyState from "@/components/EmptyState";
import ErrorComponentSimple from "@/components/ErrorComponentSimple";

/** The election admin pages: ADMIN, and MANAGER for published elections only
 *  (docs/election/README.md, "Election admin pages"). MANAGER is the sitting
 *  board, often standing again. This layout lets the panel's roles through
 *  to the list, which the server filters to published elections for MANAGER
 *  (electionListReadAction); each election's own layout (elections/[id])
 *  checks that election. The actions check the same rule
 *  (electionAdminReadAction), so this is the page-level half of it. */
export default async function ElectionAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { success, person, unavailable, message } = await verifyToken();
  if (unavailable) return <ErrorComponentSimple message={message} />;
  if (!success || !hasRole(person?.role, ADMIN_PANEL_ROLES)) {
    return <EmptyState message="بخش انتخابات فقط برای مدیر سامانه در دسترس است." />;
  }
  return <>{children}</>;
}
