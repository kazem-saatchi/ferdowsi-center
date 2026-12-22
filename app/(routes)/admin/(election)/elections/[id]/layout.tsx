import { verifyToken } from "@/utils/auth";
import { mayReadElectionAdmin } from "@/server/elections/access";
import EmptyState from "@/components/EmptyState";
import ErrorComponentSimple from "@/components/ErrorComponentSimple";

/** One election's admin pages (detail and voter record): ADMIN always,
 *  MANAGER only once this election's results are published. Before that
 *  MANAGER sees a notice, not the page; the actions refuse it too. */
export default async function ElectionLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const { success, person, unavailable, message } = await verifyToken();
  if (unavailable) return <ErrorComponentSimple message={message} />;
  if (!success || !(await mayReadElectionAdmin(person?.role, (await params).id))) {
    return (
      <EmptyState message="این انتخابات فقط برای مدیر سامانه در دسترس است؛ پس از انتشار نتایج، برای هیئت مدیره هم." />
    );
  }
  return <>{children}</>;
}
