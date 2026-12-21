import { db } from "@/lib/db";
import { Operation } from "@prisma/client";

/** An operation with what undoing it would remove. */
export interface OperationSummary extends Operation {
  chargeCount: number;
  chargeTotal: number;
}

export interface AllOperationResponse {
  success: boolean;
  operations: OperationSummary[];
}

/**
 * Every operation (one per charge run, import batch or bounced transfer),
 * newest first, deleted ones included so the page can show them as undone.
 *
 * Each carries its number of charges and their total: many share a title
 * (an import makes one per batch), and undo removes a whole operation for
 * good, so the page shows what each one holds.
 */
export async function listOperations(): Promise<AllOperationResponse> {
  const [operations, totals] = await Promise.all([
    db.operation.findMany({ orderBy: { createdAt: "desc" } }),
    db.charge.groupBy({
      by: ["operationId"],
      _count: { _all: true },
      _sum: { amount: true },
    }),
  ]);

  const byOperation = new Map(totals.map((t) => [t.operationId, t]));

  return {
    success: true,
    operations: operations.map((operation) => {
      const total = byOperation.get(operation.id);
      return {
        ...operation,
        chargeCount: total?._count._all ?? 0,
        chargeTotal: total?._sum.amount ?? 0,
      };
    }),
  };
}
