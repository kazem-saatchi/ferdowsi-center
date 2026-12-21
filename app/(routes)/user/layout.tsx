import { verifyToken } from "@/utils/auth";
import { redirect } from "next/navigation";
import ErrorComponentSimple from "@/components/ErrorComponentSimple";

export default async function UserServerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { success, unavailable, message } = await verifyToken();
  // The check failed rather than said no: not a reason to sign them out.
  if (unavailable) {
    return <ErrorComponentSimple message={message} />;
  }
  if (!success) {
    redirect("/");
  }

  return <>{children}</>;
}
