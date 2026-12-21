import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { ActionResponse } from "@/utils/handleServerAction";
import { electionKeys } from "@/tanstack/query/electionQuery";
import createElection from "@/app/api/actions/election/createElection";
import updateElectionSettings from "@/app/api/actions/election/updateElectionSettings";
import cancelElection from "@/app/api/actions/election/cancelElection";
import addRace from "@/app/api/actions/election/addRace";
import updateRace from "@/app/api/actions/election/updateRace";
import deleteRace from "@/app/api/actions/election/deleteRace";
import reorderRaces from "@/app/api/actions/election/reorderRaces";
import addInspector from "@/app/api/actions/election/addInspector";
import removeInspector from "@/app/api/actions/election/removeInspector";
import addCandidate from "@/app/api/actions/election/addCandidate";
import updateCandidate from "@/app/api/actions/election/updateCandidate";
import deleteCandidate from "@/app/api/actions/election/deleteCandidate";
import reorderCandidates from "@/app/api/actions/election/reorderCandidates";
import sortCandidatesAlphabetically from "@/app/api/actions/election/sortCandidatesAlphabetically";
import withdrawCandidate from "@/app/api/actions/election/withdrawCandidate";
import openElection from "@/app/api/actions/election/openElection";
import copyLink from "@/app/api/actions/election/copyLink";
import whatsappLink from "@/app/api/actions/election/whatsappLink";
import reissueLink from "@/app/api/actions/election/reissueLink";
import exportSmsLinks from "@/app/api/actions/election/exportSmsLinks";
import setInspectorKey from "@/app/api/actions/election/setInspectorKey";
import castOfficeVote from "@/app/api/actions/election/castOfficeVote";
import closeElection from "@/app/api/actions/election/closeElection";
import publishResults from "@/app/api/actions/election/publishResults";
import viewSuspiciousReport from "@/app/api/actions/election/viewSuspiciousReport";
import viewInspectorReport from "@/app/api/actions/election/viewInspectorReport";
import referVoter from "@/app/api/actions/election/referVoter";
import openEvidence from "@/app/api/actions/election/openEvidence";
import reviewEvidence from "@/app/api/actions/election/reviewEvidence";
import annulVote from "@/app/api/actions/election/annulVote";
import restoreVote from "@/app/api/actions/election/restoreVote";

//------------------ELECTION--------------------

/** An election write: toast the outcome and refresh every election query.
 *  `mutateAsync` resolves with the action's response, so a dialog can stay
 *  open (and keep what was typed) when the server says no. */
function useElectionWrite<TInput, TData extends { message?: string }>(
  action: (input: TInput) => Promise<ActionResponse<TData>>,
  { quiet = false }: { quiet?: boolean } = {}
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: TInput) => await action(input),
    onSuccess: (response) => {
      if (response.success) {
        queryClient.invalidateQueries({ queryKey: electionKeys.all });
        if (!quiet) toast.success(response.data?.message ?? response.message);
      } else {
        toast.error(response.message);
      }
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });
}

export const useCreateElection = () => useElectionWrite(createElection);
export const useUpdateElectionSettings = () => useElectionWrite(updateElectionSettings);
export const useCancelElection = () => useElectionWrite(cancelElection);

export const useAddRace = () => useElectionWrite(addRace);
export const useUpdateRace = () => useElectionWrite(updateRace);
export const useDeleteRace = () => useElectionWrite(deleteRace);
export const useReorderRaces = () => useElectionWrite(reorderRaces, { quiet: true });

export const useAddInspector = () => useElectionWrite(addInspector);
export const useRemoveInspector = () => useElectionWrite(removeInspector);

export const useAddCandidate = () => useElectionWrite(addCandidate);
export const useUpdateCandidate = () => useElectionWrite(updateCandidate);
export const useDeleteCandidate = () => useElectionWrite(deleteCandidate);
export const useReorderCandidates = () => useElectionWrite(reorderCandidates, { quiet: true });
export const useSortCandidatesAlphabetically = () =>
  useElectionWrite(sortCandidatesAlphabetically);
export const useWithdrawCandidate = () => useElectionWrite(withdrawCandidate);

export const useOpenElection = () => useElectionWrite(openElection);
export const useCloseElection = () => useElectionWrite(closeElection);
export const usePublishResults = () => useElectionWrite(publishResults);
export const useReissueLink = () => useElectionWrite(reissueLink);
export const useSetInspectorKey = () => useElectionWrite(setInspectorKey);

// The caller handles the outcome: the clipboard, the WhatsApp tab or the file
// come first, then its own toast.
export const useCopyLink = () => useElectionWrite(copyLink, { quiet: true });
export const useWhatsappLink = () => useElectionWrite(whatsappLink, { quiet: true });
export const useExportSmsLinks = () => useElectionWrite(exportSmsLinks, { quiet: true });

/** ELEC-08: an in-person or proxy vote on the office device. Quiet: the
 *  dialog shows the outcome itself (the receipt code, or the refusal). */
export const useCastOfficeVote = () => useElectionWrite(castOfficeVote, { quiet: true });

/** Shows the suspicious-activity report. Each view is logged, so it runs only
 *  on a click (a mutation, not a query that refetches on its own), and then
 *  refreshes the log, where the view now shows. The inspector's page uses
 *  the inspector's action. */
export function useViewSuspiciousReport(side: "admin" | "inspector" = "admin") {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (electionId: string) =>
      side === "inspector"
        ? await viewInspectorReport(electionId)
        : await viewSuspiciousReport(electionId),
    onSuccess: (response, electionId) => {
      if (response.success) {
        queryClient.invalidateQueries({ queryKey: electionKeys.log(electionId) });
      } else {
        toast.error(response.message);
      }
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });
}

//------------------------------------------------------------------------------
// The voter record (ELEC-14)

export const useReferVoter = () => useElectionWrite(referVoter);
/** Refreshes the log only: reloading the record would log another view. */
export function useReviewEvidence() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: Parameters<typeof reviewEvidence>[0]) => await reviewEvidence(input),
    onSuccess: (response, input) => {
      if (response.success) {
        queryClient.invalidateQueries({ queryKey: electionKeys.log(input.electionId) });
        toast.success(response.data?.message ?? response.message);
      } else {
        toast.error(response.message);
      }
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });
}
/** Quiet: the dialogs say what happened, and the record reloads. */
export const useAnnulVote = () => useElectionWrite(annulVote, { quiet: true });
export const useRestoreVote = () => useElectionWrite(restoreVote, { quiet: true });

/** The inspector's own sealed copies of a voter's evidence. Logged on the
 *  server (EVIDENCE_OPENED); nothing else needs refreshing, and reloading the
 *  record here would log another view. */
export function useOpenEvidence() {
  return useMutation({
    mutationFn: async (input: Parameters<typeof openEvidence>[0]) => await openEvidence(input),
    onSuccess: (response) => {
      if (!response.success) toast.error(response.message);
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });
}
