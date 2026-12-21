import { db } from "@/lib/db";
import { Operation } from "@prisma/client";

export interface AllOperationResponse {
  success: boolean;
  operations: Operation[];
}

/** Every operation (one per charge run, import or bounced transfer), newest
 *  first, deleted ones included so the page can show them as undone. */
export async function listOperations(): Promise<AllOperationResponse> {
  const operations = await db.operation.findMany({
    orderBy: { createdAt: "desc" },
  });

  return { success: true, operations };
}
