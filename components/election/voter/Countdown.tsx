"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toPersianDigits } from "@/utils/formatNumber";

function parts(ms: number) {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  return {
    days: Math.floor(minutes / (24 * 60)),
    hours: Math.floor(minutes / 60) % 24,
    minutes: minutes % 60,
  };
}

function Box({ value, label }: { value: number; label: string }) {
  return (
    <span className="w-16 rounded-md bg-background p-2">
      <b className="block text-2xl">{toPersianDigits(String(value).padStart(2, "0"))}</b>
      <span className="text-[11px] text-muted-foreground">{label}</span>
    </span>
  );
}

/** Days, hours and minutes until `until`; at zero the page is read again
 *  from the server, which then shows the identity step. */
export default function Countdown({ until }: { until: string }) {
  const router = useRouter();
  const target = new Date(until).getTime();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (now < target) {
      const wait = Math.min(target - now + 500, 2_147_000_000);
      const timer = setTimeout(() => router.refresh(), wait);
      return () => clearTimeout(timer);
    }
  }, [now, target, router]);

  const left = parts(target - now);
  return (
    <div className="mt-2 flex justify-center gap-2" aria-live="polite">
      <Box value={left.days} label="روز" />
      <Box value={left.hours} label="ساعت" />
      <Box value={left.minutes} label="دقیقه" />
    </div>
  );
}
