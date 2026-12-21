import fs from "fs";
import path from "path";

// A static check over app/api/actions, so a new action cannot quietly skip the
// role check. Every export of a "use server" file is an endpoint the browser
// can call with any arguments, whether or not our UI ever calls it.

const ACTIONS_DIR = path.join(process.cwd(), "app/api/actions");

function listFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const actionFiles = listFiles(ACTIONS_DIR)
  .map((file) => ({
    rel: path.relative(ACTIONS_DIR, file).split(path.sep).join("/"),
    src: fs.readFileSync(file, "utf8"),
  }))
  .filter(({ src }) => /^\s*(\/\/[^\n]*\n\s*)*["']use server["']/.test(src));

/** Writes that are not admin-panel work: signing in and out, and a user
 *  changing their own password (the action checks it is their own). */
const SELF_SERVICE_WRITES = new Set([
  "auth/loginUser.ts",
  "auth/logoutUser.ts",
  "user/updatePersonPassword.ts",
]);

const DB_WRITE =
  /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/;

/** Imports of the logic modules under server/, whose writes count as the
 *  importing action's: the actions there are thin wrappers. */
const SERVER_IMPORT = /from\s+["']@\/server\/([^"']+)["']/g;
const RELATIVE_IMPORT = /from\s+["'](\.\.?\/[^"']+)["']/g;

function resolveModule(base: string): string | null {
  for (const candidate of [`${base}.ts`, `${base}.tsx`, `${base}/index.ts`]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function importedServerModules(src: string, fromFile?: string): string[] {
  const serverRoot = path.join(process.cwd(), "server");
  const found = Array.from(src.matchAll(SERVER_IMPORT), (m) =>
    resolveModule(path.join(serverRoot, m[1]))
  );
  if (fromFile) {
    found.push(
      ...Array.from(src.matchAll(RELATIVE_IMPORT), (m) =>
        resolveModule(path.join(path.dirname(fromFile), m[1]))
      )
    );
  }
  return found.filter((file): file is string => file !== null);
}

/** Whether a server/ module, or one it imports, writes to the database. */
function serverModuleWrites(file: string, seen = new Set<string>()): boolean {
  if (seen.has(file)) return false;
  seen.add(file);
  const src = fs.readFileSync(file, "utf8");
  return (
    DB_WRITE.test(src) ||
    importedServerModules(src, file).some((dep) => serverModuleWrites(dep, seen))
  );
}

function writes(src: string): boolean {
  return (
    DB_WRITE.test(src) ||
    importedServerModules(src).some((file) => serverModuleWrites(file))
  );
}

interface ActionFile {
  rel: string;
  src: string;
}

/** Wrappers that guard a write: an admin (ADMIN only), an inspector of the
 *  election, or the voter of the signed voting cookie. Each checks who is
 *  calling before running the action. */
const WRITE_GUARD = /\b(adminWriteAction|inspectorAction|voterAction)\s*[<(]/;

/** Calls that establish who is calling. `voterAction` has no login, but its
 *  signed cookie is the voter's session. */
const SESSION_CHECK =
  /\b(adminWriteAction|adminReadAction|electionAdminReadAction|electionListReadAction|handleServerAction|inspectorAction|voterAction|verifyToken)\s*[<(]/;

/** Election actions must say which of the election's callers they serve
 *  (docs/election/tickets.md, "Code layout"), so a bare verifyToken is not
 *  enough there: it would let any signed-in owner through. */
const ELECTION_WRAPPER =
  /\b(adminWriteAction|electionAdminReadAction|electionListReadAction|handleServerAction|inspectorAction|voterAction)\s*[<(]/;

/** adminReadAction lets MANAGER in, and MANAGER is the sitting board: it sees
 *  nothing of an election before the results are published. Election admin
 *  reads use electionAdminReadAction (MANAGER only for a published election)
 *  or, for the list, electionListReadAction (published ones only) instead. */
const MANAGER_READ = /\badminReadAction\s*[<(]/;

/** Types that must come from the session or the voting cookie, never from
 *  the caller. */
const FORGEABLE_PARAM =
  /export\s+(default\s+)?async\s+function\s+\w+\s*\([^)]*:\s*(Person|SafePerson|ElectionInspector|ElectionVoter|CookieVoter)\b/;

function unguardedWrites(files: ActionFile[]): string[] {
  return files
    .filter(({ rel, src }) => writes(src) && !SELF_SERVICE_WRITES.has(rel))
    .filter(({ src }) => !WRITE_GUARD.test(src))
    .map(({ rel }) => rel);
}

function withoutSessionCheck(files: ActionFile[]): string[] {
  return files
    .filter(({ rel }) => !rel.startsWith("auth/"))
    .filter(({ src }) => !SESSION_CHECK.test(src))
    .map(({ rel }) => rel);
}

function electionWithoutWrapper(files: ActionFile[]): string[] {
  return files
    .filter(({ rel }) => rel.startsWith("election/"))
    .filter(({ src }) => !ELECTION_WRAPPER.test(src))
    .map(({ rel }) => rel);
}

function electionReadableByManager(files: ActionFile[]): string[] {
  return files
    .filter(({ rel }) => rel.startsWith("election/"))
    .filter(({ src }) => MANAGER_READ.test(src))
    .map(({ rel }) => rel);
}

function forgeableCaller(files: ActionFile[]): string[] {
  return files.filter(({ src }) => FORGEABLE_PARAM.test(src)).map(({ rel }) => rel);
}

/** Made-up election action files, so the checks are known to catch the
 *  mistakes even before the real election actions exist. */
const fixture = (rel: string, body: string): ActionFile => ({
  rel,
  src: `"use server";\n${body}`,
});

const ELECTION_FIXTURES = {
  bare: fixture(
    "election/castBallot.ts",
    `export async function castBallot(voterId: string) {
       return db.ballot.create({ data: { voterId } });
     }`
  ),
  verifyTokenOnly: fixture(
    "election/openEvidence.ts",
    `export async function openEvidence(id: string) {
       await verifyToken();
       return db.electionAccessLog.create({ data: { id } });
     }`
  ),
  voter: fixture(
    "election/castBallot.ts",
    `export async function castBallot(choices: string[]) {
       return voterAction(async (voter) => db.ballot.create({ data: {} }));
     }`
  ),
  inspector: fixture(
    "election/annulVote.ts",
    `export async function annulVote(electionId: string) {
       return inspectorAction(electionId, async (user, inspector) =>
         db.ballot.update({ where: { id: "b" }, data: { annulled: true } }));
     }`
  ),
  managerRead: fixture(
    "election/getElections.ts",
    `export async function getElections() {
       return adminReadAction(() => db.election.findMany());
     }`
  ),
  adminRead: fixture(
    "election/getElections.ts",
    `export async function getElections() {
       return electionAdminReadAction(() => db.election.findMany());
     }`
  ),
  voterParam: fixture(
    "election/castBallot.ts",
    `export async function castBallot(voter: ElectionVoter) {
       return voterAction(async () => null);
     }`
  ),
};

describe("server action permissions", () => {
  it("finds the action files", () => {
    expect(actionFiles.length).toBeGreaterThan(50);
  });

  it("sees writes made through server/ modules", () => {
    const src = (rel: string) =>
      actionFiles.find((file) => file.rel === rel)?.src ?? "";
    expect(writes(src("charge/addChargeByShop.ts"))).toBe(true);
    expect(writes(src("charge/updateChargeUser.ts"))).toBe(true);
    expect(writes(src("charge/getChargesPage.ts"))).toBe(false);
  });

  it("every action that changes data is ADMIN only, or an inspector's or voter's", () => {
    expect(unguardedWrites(actionFiles)).toEqual([]);
  });

  it("every action checks the session", () => {
    expect(withoutSessionCheck(actionFiles)).toEqual([]);
  });

  it("every election action names its caller with an election wrapper", () => {
    expect(electionWithoutWrapper(actionFiles)).toEqual([]);
  });

  it("no election action lets MANAGER read before publishing", () => {
    expect(electionReadableByManager(actionFiles)).toEqual([]);
  });

  it("no action takes the user as an argument", () => {
    // The user must come from the session cookie, and a voter from the voting
    // cookie. An exported function with a Person, inspector or voter
    // parameter lets the caller hand in any id and role.
    expect(forgeableCaller(actionFiles)).toEqual([]);
  });
});

describe("election action permissions (fixtures)", () => {
  const { bare, verifyTokenOnly, voter, inspector, voterParam, managerRead, adminRead } =
    ELECTION_FIXTURES;

  it("fails an election action that uses none of the wrappers", () => {
    expect(unguardedWrites([bare])).toEqual(["election/castBallot.ts"]);
    expect(withoutSessionCheck([bare])).toEqual(["election/castBallot.ts"]);
    expect(electionWithoutWrapper([bare])).toEqual(["election/castBallot.ts"]);
  });

  it("fails an election action that checks only verifyToken", () => {
    expect(electionWithoutWrapper([verifyTokenOnly])).toEqual([
      "election/openEvidence.ts",
    ]);
    expect(unguardedWrites([verifyTokenOnly])).toEqual([
      "election/openEvidence.ts",
    ]);
  });

  it("accepts writes guarded by voterAction and inspectorAction", () => {
    expect(unguardedWrites([voter, inspector])).toEqual([]);
    expect(withoutSessionCheck([voter, inspector])).toEqual([]);
    expect(electionWithoutWrapper([voter, inspector])).toEqual([]);
  });

  it("fails an election read open to MANAGER, and accepts the ADMIN-only one", () => {
    expect(electionReadableByManager([managerRead])).toEqual(["election/getElections.ts"]);
    expect(electionWithoutWrapper([managerRead])).toEqual(["election/getElections.ts"]);
    expect(electionReadableByManager([adminRead])).toEqual([]);
    expect(electionWithoutWrapper([adminRead])).toEqual([]);
    expect(withoutSessionCheck([adminRead])).toEqual([]);
  });

  it("fails an action that takes the voter as an argument", () => {
    expect(forgeableCaller([voterParam])).toEqual(["election/castBallot.ts"]);
  });
});
