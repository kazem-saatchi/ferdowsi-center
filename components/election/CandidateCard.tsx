"use client";

import { useId, useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { toPersianDigits } from "@/utils/formatNumber";
import CandidateAvatar from "./CandidateAvatar";

/** What a card needs, whoever draws it: the admin preview (ELEC-03), the
 *  ballot (ELEC-07) and the owner portal (ELEC-10). */
export interface CandidateCardData {
  id: string;
  personName: string;
  ownerName: string;
  isRepresentative: boolean;
  plaques: number[];
  bio: string | null;
  statement: string | null;
  withdrawn: boolean;
}

/** "۲۱۲"، "۲۱۲ و ۲۱۴"، "۲۱۲، ۲۱۳ و ۲۱۴" */
export function plaqueList(plaques: number[]): string {
  const fa = plaques.map((p) => toPersianDigits(p));
  if (fa.length <= 1) return fa.join("");
  return `${fa.slice(0, -1).join("، ")} و ${fa[fa.length - 1]}`;
}

/** One candidate as voters see them. In "ballot" mode the card is a checkbox;
 *  a withdrawn candidate stays on it, greyed out, and cannot be chosen. */
export default function CandidateCard({
  candidate: c,
  mode = "view",
  checked = false,
  onCheckedChange,
}: {
  candidate: CandidateCardData;
  mode?: "view" | "ballot";
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const moreId = useId();
  const selectable = mode === "ballot" && !c.withdrawn;
  const toggle = () => selectable && onCheckedChange?.(!checked);

  return (
    <div
      className={cn(
        "rounded-lg border bg-background p-3 transition",
        c.withdrawn && "opacity-60",
        selectable && "cursor-pointer",
        checked && "border-primary bg-accent ring-1 ring-primary"
      )}
      role={mode === "ballot" ? "checkbox" : undefined}
      aria-checked={mode === "ballot" ? checked : undefined}
      aria-disabled={mode === "ballot" && c.withdrawn ? true : undefined}
      tabIndex={selectable ? 0 : undefined}
      onClick={toggle}
      onKeyDown={(e) => {
        if (selectable && (e.key === " " || e.key === "Enter")) {
          e.preventDefault();
          toggle();
        }
      }}
    >
      <div className="flex items-center gap-3">
        {mode === "ballot" && (
          <span
            className={cn(
              "flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2",
              checked
                ? "border-primary bg-primary text-primary-foreground"
                : "border-muted-foreground/40 bg-background text-transparent"
            )}
          >
            <Check className="h-4 w-4" />
          </span>
        )}
        <CandidateAvatar name={c.personName} />
        <div className="min-w-0 flex-1">
          <p className={cn("font-semibold", c.withdrawn && "line-through")}>
            {c.personName}
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-1">
            {c.isRepresentative ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                نماینده‌ی مالک واحد {plaqueList(c.plaques)}
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">
                واحد {plaqueList(c.plaques)}
              </span>
            )}
            {c.withdrawn && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                انصراف داده
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-accent"
          aria-expanded={open}
          aria-controls={moreId}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((v) => !v);
          }}
        >
          {open ? "بستن" : "بیشتر"}
        </button>
      </div>
      {open && (
        <div
          id={moreId}
          className="mt-3 space-y-2 border-t pt-3 text-sm leading-7"
          onClick={(e) => e.stopPropagation()}
        >
          {c.isRepresentative && (
            <p className="text-xs text-muted-foreground">
              مالک: {c.ownerName}، واحد {plaqueList(c.plaques)} · نامه‌ی نمایندگی ثبت شده
            </p>
          )}
          <div>
            <p className="text-xs font-semibold text-muted-foreground">سوابق</p>
            <p className="whitespace-pre-line">{c.bio || "—"}</p>
          </div>
          <div>
            <p className="text-xs font-semibold text-muted-foreground">برنامه‌ها</p>
            <p className="whitespace-pre-line">{c.statement || "—"}</p>
          </div>
        </div>
      )}
    </div>
  );
}
