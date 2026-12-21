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
    $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation(async (arg: unknown) =>
    typeof arg === "function" ? arg(db) : Promise.all(arg as Promise<unknown>[])
  );
  return db;
}

export type DbMock = ReturnType<typeof makeDbMock>;
