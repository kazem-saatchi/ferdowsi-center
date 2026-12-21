import type { ElectionStatus } from "@prisma/client";
import { cn } from "@/lib/utils";
import { ELECTION_STATUS_CLASS, ELECTION_STATUS_LABEL } from "@/lib/election/labels";

export default function ElectionStatusBadge({
  status,
  className,
}: {
  status: ElectionStatus;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
        ELECTION_STATUS_CLASS[status],
        className
      )}
    >
      {ELECTION_STATUS_LABEL[status]}
    </span>
  );
}
