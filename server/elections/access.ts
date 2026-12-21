// Who may read the election admin pages (README, "Election admin pages").
//
// ADMIN always. MANAGER is the sitting board, often standing again, so it
// sees nothing of an election until its results are published; after that
// it reads the pages like the rest of the panel. Writes stay ADMIN only
// (adminWriteAction), whatever the status. Everyone else: never.
//
// Used by electionAdminReadAction (utils/handleServerAction.ts) and by the
// layout of the election detail pages, so the page and its data agree.

import type { Role } from "@prisma/client";
import { db } from "@/lib/db";
import { ADMIN_PANEL_ROLES, hasRole, WRITE_ROLES } from "@/utils/permissions";

/** Whether `role` may read the admin pages of the election `electionId`.
 *  Without an election (lists, searches), only ADMIN: a MANAGER list is
 *  filtered to published elections instead (listPublishedOnly). Looks the
 *  election up only for a MANAGER. A published election stays published
 *  (nothing changes it after), so the answer cannot go stale. */
export async function mayReadElectionAdmin(
  role: Role | null | undefined,
  electionId?: unknown
): Promise<boolean> {
  if (hasRole(role, WRITE_ROLES)) return true;
  if (!hasRole(role, ADMIN_PANEL_ROLES)) return false;
  if (typeof electionId !== "string" || !electionId) return false;
  const election = await db.election.findUnique({
    where: { id: electionId },
    select: { status: true },
  });
  return election?.status === "PUBLISHED";
}

/** Whether the election list must hold only published elections for this
 *  role: true for MANAGER. Null for a role that may not list at all. */
export function listPublishedOnly(role: Role | null | undefined): boolean | null {
  if (hasRole(role, WRITE_ROLES)) return false;
  if (hasRole(role, ADMIN_PANEL_ROLES)) return true;
  return null;
}
