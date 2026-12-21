"use client";

import { useState } from "react";
import { CircleCheck, Info, TriangleAlert } from "lucide-react";
import type { ElectionDetail, VoterRoll } from "@/server/elections/queries";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useOpenElection } from "@/tanstack/mutation/electionMutation";
import { WEIGHTING_LABEL } from "@/lib/election/labels";
import { formatNumber, toPersianDigits } from "@/utils/formatNumber";
import { formatTehranDateTime } from "@/utils/localeDate";
import { formatWeight } from "./SettingsTab";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold">{value}</p>
    </div>
  );
}

function Line({ tone, children }: { tone: "ok" | "warn" | "info"; children: React.ReactNode }) {
  const Icon = tone === "ok" ? CircleCheck : tone === "warn" ? TriangleAlert : Info;
  const color =
    tone === "ok" ? "text-emerald-600" : tone === "warn" ? "text-amber-600" : "text-primary";
  return (
    <li className="flex items-start gap-2">
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} />
      <span>{children}</span>
    </li>
  );
}

/** The last look before opening: totals, inspectors, weighting, races and
 *  the close time, and an explicit tick that this cannot be undone. The
 *  server checks everything again inside the opening transaction. */
export default function OpenElectionDialog({
  election,
  roll,
  inspectors,
  onClose,
}: {
  election: ElectionDetail;
  roll: VoterRoll;
  inspectors: string[];
  onClose: () => void;
}) {
  const open = useOpenElection();
  const [understood, setUnderstood] = useState(false);
  const { totals, weighting } = roll;
  const warnings = roll.checks?.warnings ?? [];
  const startsLater = election.opensAt.getTime() > Date.now();

  const submit = async () => {
    const response = await open.mutateAsync({ id: election.id });
    if (response.success) onClose();
  };

  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader className="text-start">
          <DialogTitle>شروع انتخابات</DialogTitle>
          <DialogDescription>
            فهرست رأی‌دهندگان ثابت می‌شود و برای هر مالک یک لینک شخصی ساخته می‌شود.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <Stat label="رأی‌دهندگان" value={formatNumber(totals.voters)} />
          <Stat label="واحدها" value={formatNumber(totals.units)} />
          <Stat label="مجموع وزن" value={formatWeight(totals.totalWeight, weighting)} />
          <Stat label="لازم برای حد نصاب" value={formatWeight(totals.quorumWeight, weighting)} />
        </div>
        <ul className="space-y-2 text-sm leading-6">
          <Line tone="ok">
            {toPersianDigits(inspectors.length)} بازرس، همه با کلید: {inspectors.join("، ")} (پس
            از شروع قفل می‌شود)
          </Line>
          <Line tone="ok">وزن‌دهی: {WEIGHTING_LABEL[weighting]} (پس از شروع قفل می‌شود)</Line>
          <Line tone="ok">
            {toPersianDigits(election.races.length)} بخش:{" "}
            {election.races
              .map(
                (race) =>
                  `${race.title} (${toPersianDigits(race.candidateCount - race.withdrawnCount)} نامزد برای ${toPersianDigits(race.seats)} کرسی)`
              )
              .join("، ")}
          </Line>
          <Line tone="ok">
            پایان رأی‌گیری در آینده است: {formatTehranDateTime(election.closesAt)}
          </Line>
          {warnings.map((warning) => (
            <Line key={warning} tone="warn">
              {warning}
            </Line>
          ))}
          {totals.badPhones > 0 && (
            <Line tone="warn">{toPersianDigits(totals.badPhones)} مالک بدون موبایل معتبر</Line>
          )}
          {startsLater && (
            <Line tone="info">
              رأی‌گیری از {formatTehranDateTime(election.opensAt)} پذیرفته می‌شود؛ لینک‌ها همین حالا
              ساخته می‌شوند.
            </Line>
          )}
        </ul>
        <label className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <Checkbox
            className="mt-1"
            checked={understood}
            onCheckedChange={(value) => setUnderstood(value === true)}
          />
          <span>
            می‌دانم که پس از شروع، فهرست رأی‌دهندگان، بخش‌ها و نامزدها قفل می‌شوند و این کار
            برگشت‌پذیر نیست (فقط لغو انتخابات ممکن است).
          </span>
        </label>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" onClick={onClose}>
            انصراف
          </Button>
          <Button onClick={submit} disabled={!understood || open.isPending}>
            {open.isPending
              ? "در حال ساخت لینک‌ها…"
              : `شروع و ساخت ${toPersianDigits(totals.voters)} لینک`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
