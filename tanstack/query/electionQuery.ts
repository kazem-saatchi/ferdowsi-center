import { keepPreviousData, useQuery } from "@tanstack/react-query";
import getElections from "@/app/api/actions/election/getElections";
import getElection from "@/app/api/actions/election/getElection";
import getRollWeights from "@/app/api/actions/election/getRollWeights";
import getInspectors from "@/app/api/actions/election/getInspectors";
import getCandidates from "@/app/api/actions/election/getCandidates";
import searchPersons from "@/app/api/actions/election/searchPersons";
import searchOwners from "@/app/api/actions/election/searchOwners";
import getVoterRoll from "@/app/api/actions/election/getVoterRoll";
import getLinkVoters from "@/app/api/actions/election/getLinkVoters";
import getMyInspections from "@/app/api/actions/election/getMyInspections";
import getInspectorElection from "@/app/api/actions/election/getInspectorElection";
import getElectionResults from "@/app/api/actions/election/getElectionResults";
import getElectionLog from "@/app/api/actions/election/getElectionLog";
import getVoterRecord from "@/app/api/actions/election/getVoterRecord";
import getInspectorVoterRecord from "@/app/api/actions/election/getInspectorVoterRecord";
import getInspectorVoters from "@/app/api/actions/election/getInspectorVoters";
import getOwnerElections from "@/app/api/actions/election/getOwnerElections";
import getOwnerElection from "@/app/api/actions/election/getOwnerElection";
import getReceiptList from "@/app/api/actions/election/getReceiptList";
import getElectionNews from "@/app/api/actions/election/getElectionNews";
import type { ElectionLogData } from "@/schema/electionSchema";

//------------------ELECTION--------------------
// Every key starts with "election", so one invalidation after a write
// refreshes whatever election screen is open.

export const electionKeys = {
  all: ["election"] as const,
  list: ["election", "list"] as const,
  detail: (id: string) => ["election", "detail", id] as const,
  weights: (id: string) => ["election", "weights", id] as const,
  inspectors: (id: string) => ["election", "inspectors", id] as const,
  candidates: (id: string) => ["election", "candidates", id] as const,
  roll: (id: string) => ["election", "roll", id] as const,
  links: (id: string) => ["election", "links", id] as const,
  results: (id: string) => ["election", "results", id] as const,
  log: (id: string) => ["election", "log", id] as const,
  myInspections: ["election", "my-inspections"] as const,
  inspectorElection: (id: string) => ["election", "inspector", id] as const,
  inspectorVoters: (id: string) => ["election", "inspector-voters", id] as const,
  voterRecord: (electionId: string, voterId: string, side: "admin" | "inspector") =>
    ["election", "voter-record", side, electionId, voterId] as const,
  ownerList: ["election", "owner", "list"] as const,
  owner: (id: string) => ["election", "owner", id] as const,
  receipts: (id: string) => ["election", "owner-receipts", id] as const,
  news: ["election", "news"] as const,
};

export function useElections() {
  return useQuery({
    queryKey: electionKeys.list,
    queryFn: async () => await getElections(),
  });
}

export function useElection(id: string) {
  return useQuery({
    queryKey: electionKeys.detail(id),
    queryFn: async () => await getElection(id),
  });
}

export function useRollWeights(id: string, enabled: boolean) {
  return useQuery({
    queryKey: electionKeys.weights(id),
    queryFn: async () => await getRollWeights(id),
    enabled,
  });
}

export function useElectionInspectors(id: string) {
  return useQuery({
    queryKey: electionKeys.inspectors(id),
    queryFn: async () => await getInspectors(id),
  });
}

export function useElectionCandidates(id: string) {
  return useQuery({
    queryKey: electionKeys.candidates(id),
    queryFn: async () => await getCandidates(id),
  });
}

export function useVoterRoll(id: string) {
  return useQuery({
    queryKey: electionKeys.roll(id),
    queryFn: async () => await getVoterRoll(id),
  });
}

export function useLinkVoters(id: string, enabled: boolean) {
  return useQuery({
    queryKey: electionKeys.links(id),
    queryFn: async () => await getLinkVoters(id),
    enabled,
  });
}

/** The elections the signed-in person inspects (owner portal). */
export function useMyInspections() {
  return useQuery({
    queryKey: electionKeys.myInspections,
    queryFn: async () => await getMyInspections(),
  });
}

export function useInspectorElection(id: string) {
  return useQuery({
    queryKey: electionKeys.inspectorElection(id),
    queryFn: async () => await getInspectorElection(id),
  });
}

/** Searches start at two characters; the caller debounces `query`. */
export function useSearchPersons(query: string) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: ["election-person-search", trimmed],
    queryFn: async () => await searchPersons({ query: trimmed }),
    enabled: trimmed.length >= 2,
    placeholderData: keepPreviousData,
  });
}

export function useSearchOwners(query: string) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: ["election-owner-search", trimmed],
    queryFn: async () => await searchOwners({ query: trimmed }),
    enabled: trimmed.length >= 2,
    placeholderData: keepPreviousData,
  });
}

/** Only once the election is closed: the server refuses before. */
export function useElectionResults(id: string, enabled: boolean) {
  return useQuery({
    queryKey: electionKeys.results(id),
    queryFn: async () => await getElectionResults(id),
    enabled,
  });
}

/** One page of the Log tab; the previous page stays on screen while the next
 *  loads. */
export function useElectionLog(filters: ElectionLogData) {
  return useQuery({
    queryKey: [...electionKeys.log(filters.electionId), filters] as const,
    queryFn: async () => await getElectionLog(filters),
    placeholderData: keepPreviousData,
  });
}

/** The voter record (ELEC-14). Every load is logged as VOTER_VIEWED, so it
 *  loads when the page opens and after a change on it, never on its own
 *  (no refetch on focus or reconnect, never stale). */
const RECORD_QUERY = {
  staleTime: Infinity,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  retry: false,
} as const;

export function useVoterRecord(electionId: string, voterId: string) {
  return useQuery({
    queryKey: electionKeys.voterRecord(electionId, voterId, "admin"),
    queryFn: async () => await getVoterRecord({ electionId, voterId }),
    ...RECORD_QUERY,
  });
}

export function useInspectorVoterRecord(electionId: string, voterId: string) {
  return useQuery({
    queryKey: electionKeys.voterRecord(electionId, voterId, "inspector"),
    queryFn: async () => await getInspectorVoterRecord({ electionId, voterId }),
    ...RECORD_QUERY,
  });
}

/** The inspector's voter list, once the election has opened. */
export function useInspectorVoters(id: string, enabled: boolean) {
  return useQuery({
    queryKey: electionKeys.inspectorVoters(id),
    queryFn: async () => await getInspectorVoters(id),
    enabled,
  });
}

//------------------ OWNER PORTAL (ELEC-10) --------------------

/** The elections an owner may see (never a draft). */
export function useOwnerElections() {
  return useQuery({
    queryKey: electionKeys.ownerList,
    queryFn: async () => await getOwnerElections(),
  });
}

/** One election in the owner portal: candidates, or results once published. */
export function useOwnerElection(id: string) {
  return useQuery({
    queryKey: electionKeys.owner(id),
    queryFn: async () => await getOwnerElection(id),
  });
}

/** Every receipt code with its status, only when the owner opens the list. */
export function useReceiptList(id: string, enabled: boolean) {
  return useQuery({
    queryKey: electionKeys.receipts(id),
    queryFn: async () => await getReceiptList(id),
    enabled,
    staleTime: Infinity,
  });
}

/** The owner portal's news: published elections. */
export function useElectionNews() {
  return useQuery({
    queryKey: electionKeys.news,
    queryFn: async () => await getElectionNews(),
  });
}
