"use client";

import { useState } from "react";
import { Info, Lock } from "lucide-react";
import type { PublicVoter } from "@/server/elections/voterPage";
import { Button } from "@/components/ui/button";
import { latinDigits } from "@/schema/electionSchema";
import { JALALI_MONTHS, jalaliMonthDays } from "@/lib/election/evidence";
import { plaqueList } from "@/lib/election/plaques";
import { currentJalaliYear } from "@/utils/localeDate";
import { toPersianDigits } from "@/utils/formatNumber";
import submitIdentity from "@/app/api/actions/election/submitIdentity";
import { browserInfo } from "./browserInfo";

const selectClass =
  "h-11 w-full rounded-md border border-input bg-background px-2 text-sm focus:border-primary focus:outline-none";

/** The national ID as it will be sent: Latin digits, without spaces or
 *  dashes. */
export function normalizeNationalId(value: string): string {
  return latinDigits(value).replace(/[\s\-_.‐-―]/g, "");
}

/** ELEC-07 step 3. Nothing typed here is checked against anything, and
 *  nothing is kept in the browser after sending: the server seals it to the
 *  inspectors at once. */
export default function IdentityStep({
  voter,
  onDone,
  onSessionLost,
}: {
  voter: PublicVoter;
  onDone: () => void;
  onSessionLost: (message: string) => void;
}) {
  const [nationalId, setNationalId] = useState("");
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
  const [year, setYear] = useState("");
  const [declared, setDeclared] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const normalized = normalizeNationalId(nationalId);
  const odd = normalized.length > 0 && !/^\d{10}$/.test(normalized);
  const lastYear = currentJalaliYear().toNumber - 15;
  const years = Array.from({ length: lastYear - 1300 + 1 }, (_, i) => lastYear - i);
  const days = month ? jalaliMonthDays(Number(month)) : 31;

  const missing = [
    !normalized && "کد ملی",
    (!day || !month || !year) && "تاریخ تولد",
    !declared && "تیک اعلام",
  ].filter(Boolean) as string[];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (missing.length || sending) return;
    setSending(true);
    setError(null);
    try {
      const response = await submitIdentity({
        nationalId,
        birthDate: { year: Number(year), month: Number(month), day: Number(day) },
        declared: true,
        browser: browserInfo(),
      });
      if (response.success) {
        // Nothing of it stays on the page.
        setNationalId("");
        onDone();
      } else {
        setError(response.message);
        onSessionLost(response.message);
      }
    } catch {
      setError("ارتباط با سرور برقرار نشد. دوباره امتحان کنید.");
    } finally {
      setSending(false);
    }
  };

  const plaques = plaqueList(voter.plaques);
  return (
    <div className="space-y-5 p-5">
      <div>
        <p className="text-sm text-muted-foreground">سلام،</p>
        <h1 className="text-xl font-semibold">{voter.personName}</h1>
        <p className="text-sm text-muted-foreground">
          مالک {voter.plaques.length > 1 ? "واحدهای" : "واحد"} {plaques}
        </p>
      </div>
      <form onSubmit={submit} className="space-y-4 rounded-lg border p-4" autoComplete="off">
        <p className="text-sm leading-6">پیش از برگه‌ی رأی، این فرم را پر کنید.</p>
        <label className="block space-y-1.5">
          <span className="text-sm font-medium">
            کد ملی <span className="text-destructive">*</span>
          </span>
          <input
            className="h-11 w-full rounded-md border-2 border-input bg-background px-3 text-left text-lg tracking-widest focus:border-primary focus:outline-none"
            inputMode="numeric"
            dir="ltr"
            autoComplete="off"
            maxLength={30}
            value={nationalId}
            onChange={(e) => setNationalId(e.target.value)}
            placeholder={`مثلاً ${toPersianDigits("0012345678")}`}
          />
          {odd && (
            <span className="flex items-center gap-1 text-xs text-amber-700">
              <Info className="h-3.5 w-3.5" /> کد ملی معمولاً ۱۰ رقم است
            </span>
          )}
        </label>
        <fieldset className="space-y-1.5">
          <legend className="mb-1.5 text-sm font-medium">
            تاریخ تولد <span className="text-destructive">*</span>
          </legend>
          <div className="grid grid-cols-3 gap-2">
            <select className={selectClass} aria-label="روز" value={day} onChange={(e) => setDay(e.target.value)}>
              <option value="">روز</option>
              {Array.from({ length: days }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {toPersianDigits(d)}
                </option>
              ))}
            </select>
            <select
              className={selectClass}
              aria-label="ماه"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                if (Number(day) > jalaliMonthDays(Number(e.target.value))) setDay("");
              }}
            >
              <option value="">ماه</option>
              {JALALI_MONTHS.map((name, i) => (
                <option key={name} value={i + 1}>
                  {name}
                </option>
              ))}
            </select>
            <select className={selectClass} aria-label="سال" value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="">سال</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {toPersianDigits(y)}
                </option>
              ))}
            </select>
          </div>
        </fieldset>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Lock className="h-3.5 w-3.5" /> کد ملی و تاریخ تولد فقط برای بازرس قابل مشاهده است.
        </p>
        <label className="flex items-start gap-2.5 rounded-md border bg-muted/40 p-3 text-sm leading-6">
          <input
            type="checkbox"
            className="mt-1 h-4 w-4 shrink-0 accent-sky-500"
            checked={declared}
            onChange={(e) => setDeclared(e.target.checked)}
          />
          <span>
            اینجانب مالک واحد(های) {plaques} هستم و شخصاً رأی می‌دهم. می‌دانم اطلاعات واردشده ممکن است
            توسط بازرس با کارت ملی بررسی شود. <span className="text-destructive">*</span>
          </span>
        </label>
        <Button type="submit" className="h-11 w-full" disabled={missing.length > 0 || sending}>
          {sending ? "در حال ثبت…" : "ادامه"}
        </Button>
        {missing.length > 0 && (
          <p className="text-center text-xs text-amber-700">برای ادامه: {missing.join("، ")}</p>
        )}
        {error && <p className="text-center text-sm text-destructive">{error}</p>}
      </form>
    </div>
  );
}
