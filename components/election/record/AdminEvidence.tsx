"use client";

import { Lock } from "lucide-react";
import type { VoterRecord } from "@/server/elections/voterRecord";
import { toPersianDigits } from "@/utils/formatNumber";
import { formatTehranDateTime } from "@/utils/localeDate";
import { Section } from "./VoterRecordView";

/** The evidence section on the admin page: only that it exists, when, and
 *  how many times it was entered. The values are sealed to the inspectors;
 *  no admin action returns them. */
export default function AdminEvidence({ record }: { record: VoterRecord }) {
  const { evidence } = record;
  return (
    <Section
      icon={Lock}
      title="شواهد هویت"
      sub="فقط بازرسان · هر باز کردن در گزارش ثبت می‌شود · مقادیر هرگز به سرور برنمی‌گردند"
    >
      <dl className="space-y-1.5">
        <div className="flex gap-3">
          <dt className="w-40 text-muted-foreground">ثبت شده در تاریخ</dt>
          <dd>{evidence.at ? formatTehranDateTime(evidence.at) : "ثبت نشده"}</dd>
        </div>
        <div className="flex gap-3">
          <dt className="w-40 text-muted-foreground">دفعات ثبت</dt>
          <dd>{toPersianDigits(evidence.submissions)}</dd>
        </div>
      </dl>
      <p className="mt-2 text-xs text-muted-foreground">
        محتوا برای هر بازرس جدا مهر و موم شده؛ مدیران نمی‌توانند آن را بخوانند. برای بررسی این رأی،
        «ارجاع به بازرس» را بزنید.
      </p>
    </Section>
  );
}
