"use client";

import { useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import type { ElectionResults } from "@/server/elections/results";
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
import { usePublishResults } from "@/tanstack/mutation/electionMutation";
import { toPersianDigits } from "@/utils/formatNumber";

/** «انتشار نتایج» (ELEC-10): confirm, with the count's cross-checks in view.
 *  A failed check does not block publishing (the meeting may have resolved
 *  it), but it is shown in red and the admin must tick that they publish
 *  anyway; the log records it too. */
export default function PublishResultsDialog({
  results,
  onClose,
}: {
  results: ElectionResults;
  onClose: () => void;
}) {
  const publish = usePublishResults();
  const failed = results.checks.filter((check) => !check.ok).length;
  const ties = results.races.reduce((n, race) => n + race.ties.length, 0);
  const [anyway, setAnyway] = useState(false);

  const submit = async () => {
    const response = await publish.mutateAsync({ id: results.election.id });
    if (response.success) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="text-start">
          <DialogTitle>انتشار نتایج</DialogTitle>
          <DialogDescription className="leading-7">
            نتایج هر بخش، مشارکت و فهرست شرکت‌کنندگان (بدون انتخاب‌ها و بدون زمان) در پنل مالکان
            نمایش داده می‌شود و خبر آن در بخش اخبار می‌آید. مالکان می‌توانند با کد رهگیری ببینند
            رأیشان شمرده شده است یا نه. پس از انتشار، لغو انتخابات ممکن نیست (ابطال و لغو ابطال رأی
            از بستن انتخابات به بعد ممکن نیست)، و هیئت مدیره (MANAGER) هم صفحات این انتخابات را در
            پنل مدیریت می‌بیند. برگشت‌پذیر نیست.
          </DialogDescription>
        </DialogHeader>

        {failed === 0 ? (
          <p className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" />
            همه‌ی بررسی‌های درستی شمارش برابرند.
          </p>
        ) : (
          <div className="space-y-2 rounded-md border-2 border-red-400 bg-red-50 p-3 text-sm text-red-800">
            <p className="flex items-start gap-2 font-semibold">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              {toPersianDigits(failed)} ناهمخوانی در بررسی درستی شمارش
            </p>
            <p className="leading-6">
              پیش از انتشار، ناهمخوانی‌ها را در زبانه‌ی «نتایج» ببینید. اگر جلسه آن‌ها را بررسی و
              در صورتجلسه ثبت کرده است، می‌توانید منتشر کنید؛ این انتشار با تعداد ناهمخوانی‌ها در
              گزارش رویدادها ثبت می‌شود.
            </p>
            <label className="flex items-center gap-2 font-medium">
              <Checkbox checked={anyway} onCheckedChange={(v) => setAnyway(v === true)} />
              با وجود ناهمخوانی منتشر می‌کنم
            </label>
          </div>
        )}
        {ties > 0 && (
          <p className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            {toPersianDigits(ties)} تساوی در مرز کرسی‌ها یا علی‌البدل‌ها. در پنل مالکان هم با علامت
            «تساوی» نشان داده می‌شود؛ نرم‌افزار آن را حل نمی‌کند.
          </p>
        )}

        <DialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" onClick={onClose}>
            بازگشت
          </Button>
          <Button
            type="button"
            variant={failed ? "destructive" : "default"}
            onClick={submit}
            disabled={publish.isPending || (failed > 0 && !anyway)}
          >
            انتشار نتایج
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
