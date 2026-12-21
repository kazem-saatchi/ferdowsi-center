"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet, MessageSquare, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import type { ElectionDetail, LinkRow } from "@/server/elections/queries";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useExportSmsLinks } from "@/tanstack/mutation/electionMutation";
import {
  SMS_EXPORT_FILTER_LABEL,
  SMS_EXPORT_FILTERS,
  SmsExportFilter,
} from "@/lib/election/linkStatus";
import {
  DEFAULT_MESSAGE_TEMPLATE,
  DEFAULT_REMINDER_TEMPLATE,
  linkMessage,
  MESSAGE_TEMPLATE_MAX,
  SAMPLE_TOKEN,
  smsParts,
  votingLink,
} from "@/lib/election/template";
import { toPersianDigits } from "@/utils/formatNumber";
import { downloadSmsLinksExcel, smsLinksFileName } from "@/utils/smsLinksExcel";

/** The rows `filter` would put in the file. Mirrors inSmsExport on the
 *  server, from what the Send links tab already has. */
function picked(rows: LinkRow[], filter: SmsExportFilter): LinkRow[] {
  return rows.filter(
    (row) =>
      row.mobile &&
      (filter === "ALL" ||
        (filter === "NOT_SENT" ? row.status === "NOT_SENT" : row.canSend))
  );
}

/** ELEC-06: the sms.ir per-recipient file. Uses the current links; nothing
 *  is rotated. The export is logged with the filter and the count. */
export default function SmsExportDialog({
  election,
  rows,
  onClose,
}: {
  election: ElectionDetail;
  rows: LinkRow[];
  onClose: () => void;
}) {
  const exportLinks = useExportSmsLinks();
  const [filter, setFilter] = useState<SmsExportFilter>("ALL");
  const [kind, setKind] = useState<"FIRST" | "REMINDER">("FIRST");
  const [reminder, setReminder] = useState(DEFAULT_REMINDER_TEMPLATE);
  const [base, setBase] = useState(process.env.NEXT_PUBLIC_SITE_URL ?? "");

  useEffect(() => {
    if (!base) setBase(window.location.origin);
  }, [base]);

  const recipients = useMemo(() => picked(rows, filter), [rows, filter]);
  const template =
    kind === "REMINDER" ? reminder : election.messageTemplate || DEFAULT_MESSAGE_TEMPLATE;

  // Every token has the same length, so the sample link makes each message
  // exactly as long as the real one.
  const longest = useMemo(() => {
    let best: { name: string; text: string; chars: number; parts: number } | null = null;
    for (const row of recipients) {
      const text = linkMessage(template, row, votingLink(base, SAMPLE_TOKEN), election.closesAt);
      const size = smsParts(text);
      if (!best || size.chars > best.chars) best = { name: row.personName, text, ...size };
    }
    return best;
  }, [recipients, template, base, election.closesAt]);

  const reminderOk = kind === "FIRST" || reminder.trim().length > 0;

  const download = async () => {
    try {
      const response = await exportLinks.mutateAsync({
        electionId: election.id,
        filter,
        reminderTemplate: kind === "REMINDER" ? reminder : null,
      });
      if (!response.success || !response.data) return; // the hook showed why
      await downloadSmsLinksExcel(response.data.rows);
      toast.success(
        `${response.data.message} (${toPersianDigits(response.data.rows.length)} ردیف${
          response.data.skipped
            ? `، ${toPersianDigits(response.data.skipped)} نفر بدون موبایل معتبر کنار گذاشته شدند`
            : ""
        })`
      );
      onClose();
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader className="text-start">
          <DialogTitle>خروجی اکسل برای sms.ir</DialogTitle>
          <DialogDescription>
            برای ارسال «نظیر به نظیر» در پنل sms.ir. لینک‌ها عوض نمی‌شوند.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <fieldset className="space-y-2">
            <legend className="mb-1.5 font-medium">چه کسانی؟</legend>
            <RadioGroup value={filter} onValueChange={(v) => setFilter(v as SmsExportFilter)}>
              {SMS_EXPORT_FILTERS.map((key) => (
                <div key={key} className="flex items-center gap-2">
                  <RadioGroupItem id={`sms-${key}`} value={key} />
                  <Label htmlFor={`sms-${key}`} className="font-normal">
                    {SMS_EXPORT_FILTER_LABEL[key]} ({toPersianDigits(picked(rows, key).length)} نفر
                    با موبایل معتبر)
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-1.5 font-medium">متن</legend>
            <RadioGroup value={kind} onValueChange={(v) => setKind(v as "FIRST" | "REMINDER")}>
              <div className="flex items-center gap-2">
                <RadioGroupItem id="sms-first" value="FIRST" />
                <Label htmlFor="sms-first" className="font-normal">
                  پیام اول (متن تنظیمات انتخابات)
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem id="sms-reminder" value="REMINDER" />
                <Label htmlFor="sms-reminder" className="font-normal">
                  یادآوری
                </Label>
              </div>
            </RadioGroup>
            {kind === "REMINDER" && (
              <>
                <Textarea
                  rows={4}
                  value={reminder}
                  maxLength={MESSAGE_TEMPLATE_MAX}
                  onChange={(e) => setReminder(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  {"{name}"}، {"{plaques}"}، {"{link}"} و {"{closesAt}"} با اطلاعات هر نفر پر
                  می‌شوند. متن یادآوری ذخیره نمی‌شود.
                </p>
              </>
            )}
          </fieldset>
          {longest && (
            <div className="rounded-md border bg-card p-3">
              <p className="mb-1 text-xs font-semibold text-muted-foreground">
                طولانی‌ترین پیام ({longest.name})
              </p>
              <p className="whitespace-pre-line break-words leading-7">{longest.text}</p>
              <p className="mt-2 flex items-center gap-1 rounded bg-amber-100 px-2 py-1 text-xs text-amber-900">
                <MessageSquare className="h-3.5 w-3.5" /> {toPersianDigits(longest.chars)} نویسه ·{" "}
                {toPersianDigits(longest.parts)} پیامک برای هر نفر (فارسی: ۷۰ نویسه در پیامک تک، ۶۷
                در هر بخش)
              </p>
            </div>
          )}
          <div className="space-y-1 text-xs text-muted-foreground">
            <p>
              ستون‌ها: <span dir="ltr">mobile</span>، <span dir="ltr">message</span>، نام، پلاک‌ها.
              پیش از ارسال انبوه، ستون‌ها را با فایل نمونه‌ی پنل مقایسه و با دو شماره آزمایش کنید.
            </p>
            <p className="flex items-center gap-1">
              <FileSpreadsheet className="h-3.5 w-3.5" /> <span>{smsLinksFileName()}.xlsx</span>
            </p>
          </div>
          <p className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            این فایل لینک شخصی {toPersianDigits(recipients.length)} نفر را دارد: هر کس آن را داشته
            باشد می‌تواند به جای آن‌ها رأی دهد. خروجی با نام شما، فیلتر و تعداد ثبت می‌شود. پس از
            بارگذاری در پنل، فایل را پاک کنید.
          </p>
        </div>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" onClick={onClose}>
            انصراف
          </Button>
          <Button
            onClick={download}
            disabled={recipients.length === 0 || !reminderOk || exportLinks.isPending}
          >
            <Download className="me-1 h-4 w-4" /> دانلود اکسل
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
