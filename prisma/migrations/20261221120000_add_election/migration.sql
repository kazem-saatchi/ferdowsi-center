-- Board of Directors election (انتخابات هیئت مدیره): nine new tables and three
-- enums. See docs/election for the design. Nothing existing is changed, so this
-- is safe to apply while the previous app version is running.
--
-- Ballot has no voter id, no timestamp and no weight on purpose (secret
-- ballot); weighted totals live in ElectionTally. ElectionAccessLog has no
-- foreign keys so a log row never blocks, or goes with, the row it describes.
--
-- Every new table gets Row Level Security, as 20260930120000_enable_rls_public_tables
-- requires of any table added to `public`: with RLS off, the anon key could
-- read the voter roll and the ballots through Supabase's Data API. No policies,
-- so anon/authenticated are denied; Prisma connects as the owner and is
-- unaffected.

-- CreateEnum
CREATE TYPE "ElectionStatus" AS ENUM ('DRAFT', 'OPEN', 'CLOSED', 'PUBLISHED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "VoteWeighting" AS ENUM ('PER_UNIT', 'BY_AREA');

-- CreateEnum
CREATE TYPE "VoteChannel" AS ENUM ('ONLINE', 'IN_PERSON', 'PROXY');

-- CreateTable
CREATE TABLE "Election" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "ElectionStatus" NOT NULL DEFAULT 'DRAFT',
    "weighting" "VoteWeighting" NOT NULL DEFAULT 'PER_UNIT',
    "opensAt" TIMESTAMP(3) NOT NULL,
    "closesAt" TIMESTAMP(3) NOT NULL,
    "quorumPercent" INTEGER NOT NULL DEFAULT 50,
    "messageTemplate" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openedAt" TIMESTAMP(3),
    "openedBy" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedBy" TEXT,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "Election_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElectionInspector" (
    "id" TEXT NOT NULL,
    "electionId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "personName" TEXT NOT NULL,
    "publicKey" TEXT,
    "keySetAt" TIMESTAMP(3),
    "addedBy" TEXT NOT NULL,

    CONSTRAINT "ElectionInspector_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElectionRace" (
    "id" TEXT NOT NULL,
    "electionId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "seats" INTEGER NOT NULL,
    "alternates" INTEGER NOT NULL DEFAULT 0,
    "maxChoices" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ElectionRace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElectionCandidate" (
    "id" TEXT NOT NULL,
    "raceId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "ownerName" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "personName" TEXT NOT NULL,
    "isRepresentative" BOOLEAN NOT NULL DEFAULT false,
    "plaques" INTEGER[],
    "mandateInfo" TEXT,
    "mandateKey" TEXT,
    "photoKey" TEXT,
    "bio" TEXT,
    "statement" TEXT,
    "withdrawn" BOOLEAN NOT NULL DEFAULT false,
    "withdrawnAt" TIMESTAMP(3),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ElectionCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElectionVoter" (
    "id" TEXT NOT NULL,
    "electionId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "personName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "plaques" INTEGER[],
    "unitCount" INTEGER NOT NULL,
    "area" DOUBLE PRECISION NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL,
    "evidence" JSONB,
    "evidenceAt" TIMESTAMP(3),
    "referredAt" TIMESTAMP(3),
    "referredBy" TEXT,
    "referNote" TEXT,
    "tokenHash" TEXT NOT NULL,
    "tokenCipher" TEXT NOT NULL,
    "tokenVersion" INTEGER NOT NULL DEFAULT 1,
    "firstSentAt" TIMESTAMP(3),
    "lastSentAt" TIMESTAMP(3),
    "sendCount" INTEGER NOT NULL DEFAULT 0,
    "firstOpenedAt" TIMESTAMP(3),
    "votedAt" TIMESTAMP(3),
    "channel" "VoteChannel",
    "proxyPersonId" TEXT,
    "proxyName" TEXT,
    "proxyDocInfo" TEXT,
    "proxyDocKey" TEXT,
    "castIp" TEXT,
    "castUa" TEXT,
    "castCountry" TEXT,
    "castCity" TEXT,
    "castDevice" TEXT,
    "sealedBallot" JSONB,
    "ballotCheck" TEXT,
    "annulledAt" TIMESTAMP(3),
    "annulledBy" TEXT,
    "annulReason" TEXT,
    "revoteAllowed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ElectionVoter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElectionAccessLog" (
    "id" TEXT NOT NULL,
    "electionId" TEXT NOT NULL,
    "voterId" TEXT,
    "event" TEXT NOT NULL,
    "actorId" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,
    "country" TEXT,
    "city" TEXT,
    "meta" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ElectionAccessLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ballot" (
    "id" TEXT NOT NULL,
    "electionId" TEXT NOT NULL,
    "receiptCode" TEXT NOT NULL,
    "blank" BOOLEAN NOT NULL DEFAULT false,
    "annulled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Ballot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BallotChoice" (
    "ballotId" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,

    CONSTRAINT "BallotChoice_pkey" PRIMARY KEY ("ballotId","candidateId")
);

-- CreateTable
CREATE TABLE "ElectionTally" (
    "raceId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "ballots" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ElectionTally_pkey" PRIMARY KEY ("raceId","key")
);

-- CreateIndex
CREATE INDEX "ElectionInspector_personId_idx" ON "ElectionInspector"("personId");

-- CreateIndex
CREATE UNIQUE INDEX "ElectionInspector_electionId_personId_key" ON "ElectionInspector"("electionId", "personId");

-- CreateIndex
CREATE INDEX "ElectionRace_electionId_idx" ON "ElectionRace"("electionId");

-- CreateIndex
CREATE INDEX "ElectionCandidate_raceId_idx" ON "ElectionCandidate"("raceId");

-- CreateIndex
CREATE UNIQUE INDEX "ElectionCandidate_raceId_ownerId_key" ON "ElectionCandidate"("raceId", "ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "ElectionVoter_tokenHash_key" ON "ElectionVoter"("tokenHash");

-- CreateIndex
CREATE INDEX "ElectionVoter_electionId_idx" ON "ElectionVoter"("electionId");

-- CreateIndex
CREATE UNIQUE INDEX "ElectionVoter_electionId_personId_key" ON "ElectionVoter"("electionId", "personId");

-- CreateIndex
CREATE INDEX "ElectionAccessLog_electionId_at_idx" ON "ElectionAccessLog"("electionId", "at");

-- CreateIndex
CREATE INDEX "ElectionAccessLog_voterId_idx" ON "ElectionAccessLog"("voterId");

-- CreateIndex
CREATE UNIQUE INDEX "Ballot_receiptCode_key" ON "Ballot"("receiptCode");

-- CreateIndex
CREATE INDEX "Ballot_electionId_idx" ON "Ballot"("electionId");

-- CreateIndex
CREATE INDEX "BallotChoice_candidateId_idx" ON "BallotChoice"("candidateId");

-- AddForeignKey
ALTER TABLE "ElectionInspector" ADD CONSTRAINT "ElectionInspector_electionId_fkey" FOREIGN KEY ("electionId") REFERENCES "Election"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElectionRace" ADD CONSTRAINT "ElectionRace_electionId_fkey" FOREIGN KEY ("electionId") REFERENCES "Election"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElectionCandidate" ADD CONSTRAINT "ElectionCandidate_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "ElectionRace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElectionVoter" ADD CONSTRAINT "ElectionVoter_electionId_fkey" FOREIGN KEY ("electionId") REFERENCES "Election"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ballot" ADD CONSTRAINT "Ballot_electionId_fkey" FOREIGN KEY ("electionId") REFERENCES "Election"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BallotChoice" ADD CONSTRAINT "BallotChoice_ballotId_fkey" FOREIGN KEY ("ballotId") REFERENCES "Ballot"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BallotChoice" ADD CONSTRAINT "BallotChoice_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "ElectionCandidate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElectionTally" ADD CONSTRAINT "ElectionTally_raceId_fkey" FOREIGN KEY ("raceId") REFERENCES "ElectionRace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Row Level Security on every new table (see the header).
ALTER TABLE "Election" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ElectionInspector" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ElectionRace" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ElectionCandidate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ElectionVoter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ElectionAccessLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Ballot" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BallotChoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ElectionTally" ENABLE ROW LEVEL SECURITY;
