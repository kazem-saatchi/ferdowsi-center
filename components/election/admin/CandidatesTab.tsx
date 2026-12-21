"use client";

import { useState } from "react";
import {
  ArrowDownAZ,
  ChevronDown,
  ChevronUp,
  FilePenLine,
  Lock,
  Pencil,
  Trash2,
  UserPlus,
} from "lucide-react";
import type { CandidateRow, ElectionDetail } from "@/server/elections/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";
import EmptyState from "@/components/EmptyState";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import { useConfirm } from "@/components/ConfirmDialog";
import CandidateAvatar from "@/components/election/CandidateAvatar";
import { plaqueList } from "@/components/election/CandidateCard";
import { useElectionCandidates } from "@/tanstack/query/electionQuery";
import {
  useDeleteCandidate,
  useReorderCandidates,
  useSortCandidatesAlphabetically,
  useWithdrawCandidate,
} from "@/tanstack/mutation/electionMutation";
import { describeMandate, parseMandate } from "@/lib/election/mandate";
import { toPersianDigits } from "@/utils/formatNumber";
import { formatJalaliDate } from "@/utils/localeDate";
import { cn } from "@/lib/utils";
import CandidateDialog from "./CandidateDialog";
import { moved } from "./RacesTab";

function WithdrawDialog({
  candidate,
  onClose,
}: {
  candidate: CandidateRow;
  onClose: () => void;
}) {
  const withdraw = useWithdrawCandidate();
  const [reason, setReason] = useState("");
  const ok = reason.trim().length >= 3;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    const response = await withdraw.mutateAsync({ id: candidate.id, reason });
    if (response.success) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader className="text-start">
            <DialogTitle>انصراف نامزد</DialogTitle>
            <DialogDescription>
              <b>{candidate.personName}</b> روی برگه‌ی رأی با برچسب «انصراف داده» خاکستری می‌ماند و
              دیگر انتخاب‌شدنی نیست. رأی‌هایی که تا الان به او داده شده در شمارش حساب نمی‌شوند. این
              کار برگشت‌پذیر نیست و ثبت می‌شود.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="withdraw-reason">
              دلیل <span className="text-destructive">*</span>
            </Label>
            <Input
              id="withdraw-reason"
              value={reason}
              maxLength={500}
              placeholder="مثلاً: نامه‌ی کتبی انصراف، ۱۷ دی ۱۴۰۵"
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button type="button" variant="outline" onClick={onClose}>
              بازگشت
            </Button>
            <Button type="submit" variant="destructive" disabled={!ok || withdraw.isPending}>
              ثبت انصراف
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type Editing =
  | { mode: "add"; raceId?: string; key: number }
  | { mode: "edit"; candidate: CandidateRow; key: number };

export default function CandidatesTab({ election }: { election: ElectionDetail }) {
  const draft = election.status === "DRAFT";
  const open = election.status === "OPEN";
  const { data, isLoading, isError, error, refetch } = useElectionCandidates(election.id);
  const remove = useDeleteCandidate();
  const reorder = useReorderCandidates();
  const sortAlpha = useSortCandidatesAlphabetically();
  const { confirm, dialog } = useConfirm();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [withdrawing, setWithdrawing] = useState<CandidateRow | null>(null);

  if (isLoading) return <LoadingComponent inline />;
  if (isError || !data?.success) {
    return (
      <ErrorComponent inline error={(error as Error) ?? null} retry={refetch} message={data?.message} />
    );
  }
  const races = data.data ?? [];

  const askDelete = async (candidate: CandidateRow) => {
    const ok = await confirm({
      title: `حذف نامزد ${candidate.personName}`,
      description: "نامزد از این بخش حذف می‌شود. تا وقتی انتخابات پیش‌نویس است می‌توانید دوباره اضافه‌اش کنید.",
      confirmLabel: "حذف",
      destructive: true,
    });
    if (ok) remove.mutate(candidate.id);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          ترتیب پیش‌فرض الفبایی (نام خانوادگی) است و همین ترتیب به رأی‌دهندگان نشان داده می‌شود؛
          پس باید بی‌طرف بماند.
        </p>
        {draft && races.length > 0 && (
          <Button onClick={() => setEditing({ mode: "add", key: Date.now() })}>
            <UserPlus className="me-1 h-4 w-4" /> افزودن نامزد
          </Button>
        )}
      </div>
      {!draft && (
        <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            نامزدها قفل‌اند. فقط «انصراف» ممکن است: نامزد خاکستری روی برگه می‌ماند، انتخاب‌شدنی نیست
            و از نتایج حذف می‌شود.
          </span>
        </div>
      )}
      {races.length === 0 && <EmptyState message="اول در زبانه‌ی «بخش‌ها» بخشی اضافه کنید." />}

      {races.map((race) => (
        <section key={race.id} className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">
              {race.title}{" "}
              <span className="text-sm font-normal text-muted-foreground">
                {toPersianDigits(race.candidates.length)} نامزد · {toPersianDigits(race.seats)} کرسی
              </span>
            </h3>
            {draft && race.candidates.length > 1 && (
              <Button
                size="sm"
                variant="ghost"
                disabled={sortAlpha.isPending}
                onClick={() => sortAlpha.mutate(race.id)}
              >
                <ArrowDownAZ className="me-1 h-4 w-4" /> ترتیب الفبایی
              </Button>
            )}
          </div>
          {race.candidates.length === 0 ? (
            <div className="flex items-center justify-between rounded-md border border-dashed p-3 text-sm text-muted-foreground">
              هنوز نامزدی ندارد.
              {draft && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setEditing({ mode: "add", raceId: race.id, key: Date.now() })}
                >
                  افزودن نامزد
                </Button>
              )}
            </div>
          ) : (
            <Table className="rounded-md border">
              <TableBody>
                {race.candidates.map((c, index) => {
                  const mandate = parseMandate(c.mandateInfo);
                  return (
                    <TableRow
                      key={c.id}
                      className={cn(c.withdrawn && "bg-muted/40 text-muted-foreground")}
                    >
                      <TableCell className="w-12 text-center">
                        {draft ? (
                          <div className="flex flex-col items-center">
                            <button
                              type="button"
                              aria-label="بالاتر"
                              disabled={index === 0 || reorder.isPending}
                              className="disabled:opacity-30"
                              onClick={() =>
                                reorder.mutate({
                                  parentId: race.id,
                                  ids: moved(race.candidates.map((x) => x.id), index, -1),
                                })
                              }
                            >
                              <ChevronUp className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              aria-label="پایین‌تر"
                              disabled={index === race.candidates.length - 1 || reorder.isPending}
                              className="disabled:opacity-30"
                              onClick={() =>
                                reorder.mutate({
                                  parentId: race.id,
                                  ids: moved(race.candidates.map((x) => x.id), index, 1),
                                })
                              }
                            >
                              <ChevronDown className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          toPersianDigits(index + 1)
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <CandidateAvatar name={c.personName} size={36} />
                          <div>
                            <p className={cn("font-medium", c.withdrawn && "line-through")}>
                              {c.personName}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {c.isRepresentative
                                ? `نماینده‌ی ${c.ownerName}، مالک واحد ${plaqueList(c.plaques)}`
                                : `مالک واحد ${plaqueList(c.plaques)}`}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="hidden text-xs md:table-cell">
                        {mandate && (
                          <span className="inline-flex items-center gap-1">
                            <FilePenLine className="h-3.5 w-3.5" /> {describeMandate(mandate)}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="hidden max-w-xs truncate text-sm lg:table-cell">
                        {c.bio?.split("\n")[0] ?? ""}
                      </TableCell>
                      <TableCell className="text-end">
                        {c.withdrawn ? (
                          <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                            انصراف داده
                            {c.withdrawnAt ? ` · ${formatJalaliDate(c.withdrawnAt)}` : ""}
                          </span>
                        ) : draft ? (
                          <div className="flex justify-end gap-1">
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label="ویرایش"
                              onClick={() =>
                                setEditing({ mode: "edit", candidate: c, key: Date.now() })
                              }
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label="حذف"
                              onClick={() => askDelete(c)}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </div>
                        ) : open ? (
                          <Button size="sm" variant="outline" onClick={() => setWithdrawing(c)}>
                            انصراف
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </section>
      ))}

      {editing && (
        <CandidateDialog
          key={editing.key}
          races={races}
          defaultRaceId={editing.mode === "add" ? editing.raceId : undefined}
          candidate={editing.mode === "edit" ? editing.candidate : undefined}
          onClose={() => setEditing(null)}
        />
      )}
      {withdrawing && (
        <WithdrawDialog candidate={withdrawing} onClose={() => setWithdrawing(null)} />
      )}
      {dialog}
    </div>
  );
}
