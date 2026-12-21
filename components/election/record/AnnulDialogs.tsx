"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { toast } from "sonner";
import type { VoterRecord } from "@/server/elections/voterRecord";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatWeight } from "@/components/election/admin/SettingsTab";
import type { InspectorKeyFile } from "@/lib/election/keyFile";
import {
  BallotRef,
  mentionsEvidence,
  openBallotRef,
  OpenedEvidence,
} from "@/lib/election/inspectorOpen";
import { plaqueList } from "@/lib/election/plaques";
import { ANNUL_REASON_MAX, ANNUL_REASON_MIN } from "@/schema/electionSchema";
import { useAnnulVote, useRestoreVote } from "@/tanstack/mutation/electionMutation";
import { formatTehranDateTime } from "@/utils/localeDate";
import KeyFileLoader from "./KeyFileLoader";

type RefState =
  | { kind: "none" }
  | { kind: "opening" }
  | { kind: "ok"; ref: BallotRef }
  | { kind: "bad"; reason: "CANNOT_OPEN" | "MISMATCH" | "NO_COPY" };

/** Opens the inspector's copy of the voter's sealed ballot link with the key
 *  file, in this browser, and checks it against ballotCheck. Only the ballot
 *  id and nonce come out of the box; the page never sees a choice. */
function useBallotRef(record: VoterRecord, keyFile: InspectorKeyFile | null): RefState {
  const [state, setState] = useState<RefState>({ kind: "none" });
  const sealed = record.inspector?.sealedBallot ?? null;
  const check = record.inspector?.ballotCheck ?? null;
  useEffect(() => {
    if (!keyFile) {
      setState({ kind: "none" });
      return;
    }
    if (!sealed) {
      setState({ kind: "bad", reason: "NO_COPY" });
      return;
    }
    let live = true;
    setState({ kind: "opening" });
    void openBallotRef(keyFile.privateKeyJwk, sealed, record.voterId, check).then((result) => {
      if (!live) return;
      setState(result.ok ? { kind: "ok", ref: result.ref } : { kind: "bad", reason: result.reason });
    });
    return () => {
      live = false;
    };
  }, [keyFile, sealed, check, record.voterId]);
  return state;
}

const REF_PROBLEM: Record<"CANNOT_OPEN" | "MISMATCH" | "NO_COPY", string> = {
  CANNOT_OPEN: "این کلید برگه‌ی این رأی‌دهنده را باز نمی‌کند. فایل کلید خودتان را بارگذاری کنید.",
  MISMATCH: "برگه با اثر ثبت‌شده هنگام رأی جور نیست. ادامه ممکن نیست.",
  NO_COPY: "برای کلید شما نسخه‌ای از پیوند برگه ثبت نشده است.",
};

function KeyStep({
  record,
  keyFile,
  onKey,
  state,
}: {
  record: VoterRecord;
  keyFile: InspectorKeyFile | null;
  onKey: (file: InspectorKeyFile) => void;
  state: RefState;
}) {
  if (!keyFile) {
    return (
      <KeyFileLoader
        electionId={record.election.id}
        inspectorId={record.inspector!.inspectorId}
        onLoaded={onKey}
      />
    );
  }
  if (state.kind === "opening") return <p className="text-sm text-muted-foreground">در حال باز کردن…</p>;
  if (state.kind === "ok") {
    return (
      <p className="flex items-start gap-2 rounded-md bg-emerald-50 p-2 text-sm text-emerald-800">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
        کلید شما ({keyFile.inspectorName}) بارگذاری شد و برگه‌ی این رأی‌دهنده پیدا شد؛ با اثر
        ثبت‌شده هنگام رأی جور است. انتخاب‌های این برگه به شما هم نشان داده نمی‌شود.
      </p>
    );
  }
  if (state.kind === "bad") {
    return (
      <p className="flex items-start gap-2 rounded-md bg-red-50 p-2 text-sm text-red-700">
        <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
        {REF_PROBLEM[state.reason]}
      </p>
    );
  }
  return null;
}

const KNOWN_LIMIT =
  "محدودیت شناخته‌شده: رأیِ باطل‌شده دیگر مخفی نیست. دارنده‌ی کلید، یا هر کس به پایگاه داده دسترسی دارد، می‌تواند این رأی‌دهنده را به برگه‌اش ربط دهد. رأی بقیه مخفی می‌ماند.";

/** ابطال رأی (ELEC-14): reason, revote, key file, then the annul action with
 *  only {voterId, ballotId, nonce, reason, revoteAllowed}. */
export function AnnulDialog({
  record,
  keyFile,
  onKey,
  defaultReason = "",
  opened = [],
  onClose,
}: {
  record: VoterRecord;
  keyFile: InspectorKeyFile | null;
  onKey: (file: InspectorKeyFile) => void;
  defaultReason?: string;
  /** Evidence opened on this page, so the reason can be kept free of it. */
  opened?: readonly OpenedEvidence[];
  onClose: () => void;
}) {
  const annul = useAnnulVote();
  const [reason, setReason] = useState(defaultReason);
  const [revote, setRevote] = useState(false);
  const state = useBallotRef(record, keyFile);
  const trimmed = reason.trim();
  const leaks = mentionsEvidence(trimmed, opened);
  const revotePossible = record.election.acceptsVotes;
  const ready = trimmed.length >= ANNUL_REASON_MIN && !leaks && state.kind === "ok";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || state.kind !== "ok") return;
    const response = await annul.mutateAsync({
      electionId: record.election.id,
      voterId: record.voterId,
      ballotId: state.ref.ballotId,
      nonce: state.ref.nonce,
      reason: trimmed,
      revoteAllowed: revote && revotePossible,
    });
    if (response.success) {
      toast.success(response.data?.message ?? response.message);
      onClose();
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader className="text-start">
            <DialogTitle>ابطال رأی</DialogTitle>
            <DialogDescription>
              {record.owner.personName} · واحد {plaqueList(record.owner.plaques)} · وزن{" "}
              {formatWeight(record.owner.weight, record.election.weighting)}
              {record.vote && ` · رأی ${formatTehranDateTime(record.vote.votedAt)}`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="annul-reason">
              دلیل <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="annul-reason"
              rows={3}
              maxLength={ANNUL_REASON_MAX}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              دست‌کم ۱۰ نویسه. در صورتجلسه و فهرست شرکت‌کنندگان، با نام شما، می‌آید.
            </p>
            {leaks && (
              <p className="text-xs text-destructive">
                کد ملی، تاریخ تولد یا شماره‌ی مدرک را در دلیل ننویسید؛ این مقادیر نباید به گزارش بروند.
              </p>
            )}
          </div>
          <div className="space-y-1 rounded-md border p-3">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="annul-revote">اجازه‌ی رأی مجدد</Label>
              <Switch
                id="annul-revote"
                checked={revote && revotePossible}
                onCheckedChange={setRevote}
                disabled={!revotePossible}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              روشن: کس دیگری با لینک مالک رأی داده است. لینک قبلی باطل می‌شود، لینک تازه ساخته
              می‌شود و مالک خودش رأی می‌دهد. خاموش: خود مالک تقلب کرده است؛ رأی‌اش شمرده نمی‌شود و
              دیگر نمی‌تواند رأی دهد.
            </p>
            {!revotePossible && (
              <p className="text-xs text-amber-700">رأی‌گیری تمام شده؛ رأی مجدد دیگر ممکن نیست.</p>
            )}
          </div>
          <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-900">{KNOWN_LIMIT}</p>
          <KeyStep record={record} keyFile={keyFile} onKey={onKey} state={state} />
          <p className="text-xs text-muted-foreground">
            وزن و یک برگه از شمارش هر نامزدِ این برگه (یا «سفید») کم می‌شود. چیزی پاک نمی‌شود: برگه،
            ردیف رأی‌دهنده و گزارش کامل می‌مانند و با «لغو ابطال» تا بستن انتخابات برمی‌گردد. پس از بستن
            انتخابات نه ابطال ممکن است نه لغو ابطال.
          </p>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              بازگشت
            </Button>
            <Button type="submit" variant="destructive" disabled={!ready || annul.isPending}>
              ابطال رأی
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** لغو ابطال (ELEC-14): the same key check, then the restore action. */
export function RestoreDialog({
  record,
  keyFile,
  onKey,
  onClose,
}: {
  record: VoterRecord;
  keyFile: InspectorKeyFile | null;
  onKey: (file: InspectorKeyFile) => void;
  onClose: () => void;
}) {
  const restore = useRestoreVote();
  const state = useBallotRef(record, keyFile);
  const revote = record.annulment?.revoteAllowed ?? false;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state.kind !== "ok") return;
    const response = await restore.mutateAsync({
      electionId: record.election.id,
      voterId: record.voterId,
      ballotId: state.ref.ballotId,
      nonce: state.ref.nonce,
    });
    if (response.success) {
      toast.success(response.data?.message ?? response.message);
      onClose();
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader className="text-start">
            <DialogTitle>لغو ابطال رأی</DialogTitle>
            <DialogDescription>
              {record.owner.personName} · واحد {plaqueList(record.owner.plaques)}
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-1 text-sm">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> رأی‌دهنده دوباره رأی نداده است
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" /> انتخابات هنوز بسته نشده است
            </li>
            {revote && (
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-amber-600" /> لینک جدید (نسخه‌ی{" "}
                {record.link.tokenVersion.toLocaleString("fa-IR")}) باطل می‌شود
              </li>
            )}
          </ul>
          <KeyStep record={record} keyFile={keyFile} onKey={onKey} state={state} />
          <p className="text-xs text-muted-foreground">
            برگه دوباره شمرده می‌شود و وزن{" "}
            {formatWeight(record.owner.weight, record.election.weighting)} به جدول شمارش برمی‌گردد.
            با نام شما در گزارش ثبت می‌شود (VOTE_RESTORED).
          </p>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              انصراف
            </Button>
            <Button type="submit" disabled={state.kind !== "ok" || restore.isPending}>
              لغو ابطال
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
