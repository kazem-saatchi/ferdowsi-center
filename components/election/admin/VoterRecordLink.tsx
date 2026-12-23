"use client";

import Link from "next/link";
import { useCanWrite } from "@/components/auth/WriteAccess";
import { cn } from "@/lib/utils";

export const voterRecordHref = (electionId: string, voterId: string) =>
  `/admin/elections/${electionId}/voters/${voterId}`;

/** A voter's name, linked to their record for an ADMIN. The record is
 *  ADMIN-only (ELEC-14), so a MANAGER reading a published election gets the
 *  name as plain text. */
export default function VoterRecordLink({
  electionId,
  voterId,
  className,
  children,
}: {
  electionId: string;
  voterId: string;
  className?: string;
  children: React.ReactNode;
}) {
  if (!useCanWrite()) return <span>{children}</span>;
  return (
    <Link
      href={voterRecordHref(electionId, voterId)}
      className={cn("hover:text-primary hover:underline", className)}
    >
      {children}
    </Link>
  );
}
