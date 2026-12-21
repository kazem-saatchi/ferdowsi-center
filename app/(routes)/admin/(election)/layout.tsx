import { verifyToken } from "@/utils/auth";
import { hasRole, WRITE_ROLES } from "@/utils/permissions";
import EmptyState from "@/components/EmptyState";
import ErrorComponentSimple from "@/components/ErrorComponentSimple";

/** Election admin pages are ADMIN only until results are published: MANAGER
 *  is the sitting board, often standing again (docs/election/README.md). The
 *  admin layout above has already sent anyone outside the panel away; this
 *  stops MANAGER, who may open the panel. The actions refuse MANAGER too
 *  (electionAdminReadAction), so this is the page-level half of the rule. */
export default async function ElectionAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { success, person, unavailable, message } = await verifyToken();
  if (unavailable) return <ErrorComponentSimple message={message} />;
  if (!success || !hasRole(person?.role, WRITE_ROLES)) {
    return <EmptyState message="بخش انتخابات فقط برای مدیر سامانه در دسترس است." />;
  }
  return <>{children}</>;
}
