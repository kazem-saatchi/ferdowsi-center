import { Info } from "lucide-react";

/** ELEC-07 step 8: the voter is told what is recorded about them. */
export function PrivacyNote() {
  return (
    <p className="flex items-start gap-2 rounded-md bg-muted/60 p-2.5 text-[11px] leading-5 text-muted-foreground">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> زمان، دستگاه و نشانی IP شما هنگام ورود و ثبت
      رأی ثبت می‌شود. آنچه انتخاب می‌کنید جدا و بدون نام ذخیره می‌شود و هیچ‌کس، حتی مدیریت، نمی‌تواند
      آن را به شما ربط دهد.
    </p>
  );
}
