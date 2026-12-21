"use client";

import { FormEvent, useMemo, useState } from "react";
import { Ban, CircleCheck, ReceiptText, Search, SearchX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import LoadingComponent from "@/components/LoadingComponent";
import lookupReceipt from "@/app/api/actions/election/lookupReceipt";
import { useReceiptList } from "@/tanstack/query/electionQuery";
import {
  normalizeReceiptCode,
  RECEIPT_STATUS_LABEL,
  ReceiptStatus,
} from "@/lib/election/receipt";
import { toPersianDigits } from "@/utils/formatNumber";
import { cn } from "@/lib/utils";

const STATUS_TEXT: Record<ReceiptStatus, string> = {
  COUNTED: "این رأی در نتایج شمرده شده است.",
  ANNULLED: "بازرس این رأی را باطل کرده و در نتایج شمرده نشده است. دلیل در صورتجلسه آمده است.",
  NOT_FOUND: "کد را با رسید خود مقایسه کنید. اگر درست وارد کرده‌اید، با دفتر مجتمع یا بازرس تماس بگیرید.",
};

const STATUS_CLASS: Record<ReceiptStatus, string> = {
  COUNTED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  ANNULLED: "border-red-200 bg-red-50 text-red-800",
  NOT_FOUND: "border-amber-300 bg-amber-50 text-amber-900",
};

const STATUS_ICON: Record<ReceiptStatus, typeof CircleCheck> = {
  COUNTED: CircleCheck,
  ANNULLED: Ban,
  NOT_FOUND: SearchX,
};

/** The receipt check (ELEC-10). It answers only «شمارش شد», «باطل شده» or
 *  «این کد یافت نشد», never the choices: a code that showed them would let a
 *  voter prove their vote to whoever bought or pressured it (README,
 *  "Receipt codes"). The full list holds codes and statuses only. */
export default function ReceiptCheck({ electionId }: { electionId: string }) {
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [answer, setAnswer] = useState<{ code: string; status: ReceiptStatus } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [filter, setFilter] = useState("");
  const list = useReceiptList(electionId, showAll);

  const check = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setChecking(true);
    setError(null);
    try {
      const response = await lookupReceipt({ electionId, code });
      if (response.success && response.data) setAnswer(response.data);
      else {
        setAnswer(null);
        setError(response.message);
      }
    } finally {
      setChecking(false);
    }
  };

  const rows = useMemo(() => {
    const all = list.data?.success ? list.data.data ?? [] : [];
    const q = normalizeReceiptCode(filter);
    return q ? all.filter((row) => row.code.replace("-", "").includes(q)) : all;
  }, [list.data, filter]);
  const total = list.data?.success ? list.data.data?.length ?? 0 : 0;
  const annulled = list.data?.success
    ? (list.data.data ?? []).filter((row) => row.status === "ANNULLED").length
    : 0;

  const Icon = answer ? STATUS_ICON[answer.status] : null;

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <ReceiptText className="h-5 w-5 text-primary" /> بررسی رأی با کد رهگیری
      </h2>
      <p className="text-sm leading-7 text-muted-foreground">
        کدی را که پس از ثبت رأی دیدید وارد کنید تا ببینید رأی شما شمرده شده است. پاسخ فقط «شمارش
        شد»، «باطل شده» یا «این کد یافت نشد» است و انتخاب‌های شما را نشان نمی‌دهد؛ هیچ‌کس، حتی با
        کد شما، نمی‌تواند ببیند به چه کسی رأی داده‌اید.
      </p>
      <form onSubmit={check} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setAnswer(null);
              setError(null);
            }}
            placeholder="کد رهگیری خود را وارد کنید"
            dir="ltr"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={64}
            className="ps-9 font-mono tracking-widest placeholder:font-sans placeholder:tracking-normal"
          />
        </div>
        <Button type="submit" disabled={checking || !code.trim()}>
          بررسی
        </Button>
      </form>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {answer && Icon && (
        <div className={cn("space-y-1 rounded-md border p-3 text-sm", STATUS_CLASS[answer.status])}>
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            <Icon className="h-4 w-4" /> {RECEIPT_STATUS_LABEL[answer.status]}
            {answer.status !== "NOT_FOUND" && (
              <span className="font-mono tracking-widest" dir="ltr">
                {answer.code}
              </span>
            )}
          </p>
          <p className="leading-6">{STATUS_TEXT[answer.status]}</p>
        </div>
      )}

      <details
        className="rounded-md border"
        onToggle={(e) => setShowAll((e.target as HTMLDetailsElement).open)}
      >
        <summary className="cursor-pointer p-3 text-sm font-medium">
          همه‌ی کدها، به ترتیب کد (بدون انتخاب‌ها، بدون وزن و بدون زمان)
          {list.data?.success &&
            ` · ${toPersianDigits(total)} برگه، ${toPersianDigits(annulled)} باطل‌شده`}
        </summary>
        <div className="space-y-2 border-t p-3">
          {list.isLoading ? (
            <LoadingComponent inline />
          ) : !list.data?.success ? (
            <p className="text-sm text-destructive">{list.data?.message}</p>
          ) : (
            <>
              <Input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="جست‌وجو در کدها"
                dir="ltr"
                className="max-w-xs font-mono"
              />
              <ul className="grid max-h-80 grid-cols-2 gap-1 overflow-y-auto text-sm sm:grid-cols-3 lg:grid-cols-4">
                {rows.map((row) => (
                  <li
                    key={row.code}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded px-2 py-1",
                      row.status === "ANNULLED" ? "bg-red-50 text-red-800" : "bg-muted/50"
                    )}
                  >
                    <span className="font-mono" dir="ltr">
                      {row.code}
                    </span>
                    <span className="text-xs">{RECEIPT_STATUS_LABEL[row.status]}</span>
                  </li>
                ))}
              </ul>
              {rows.length === 0 && <p className="text-sm text-muted-foreground">کدی پیدا نشد.</p>}
            </>
          )}
        </div>
      </details>
    </section>
  );
}
