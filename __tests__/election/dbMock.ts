// A stand-in for @/lib/db for the election tests: every model method is a
// jest.fn, and $transaction runs an array of calls or a callback against the
// same mock, like Prisma does against the real client.

const methods = [
  "findUnique",
  "findFirst",
  "findMany",
  "create",
  "createMany",
  "update",
  "upsert",
  "updateMany",
  "delete",
  "deleteMany",
  "count",
  "aggregate",
  "groupBy",
] as const;

export type ModelMock = Record<(typeof methods)[number], jest.Mock>;

function model(): ModelMock {
  return Object.fromEntries(methods.map((m) => [m, jest.fn()])) as ModelMock;
}

export function makeDbMock() {
  const db = {
    election: model(),
    electionRace: model(),
    electionCandidate: model(),
    electionInspector: model(),
    electionVoter: model(),
    electionAccessLog: model(),
    person: model(),
    shop: model(),
    ballot: model(),
    ballotChoice: model(),
    electionTally: model(),
    $transaction: jest.fn(),
    // The election row lock (server/elections/locks.ts). By default the
    // election is a draft; a test that needs another status says so.
    $queryRaw: jest.fn(),
  };
  db.$transaction.mockImplementation(async (arg: unknown) =>
    typeof arg === "function" ? arg(db) : Promise.all(arg as Promise<unknown>[])
  );
  db.$queryRaw.mockImplementation(async () => [{ id: "e1", status: "DRAFT" }]);
  return db;
}

export type DbMock = ReturnType<typeof makeDbMock>;
