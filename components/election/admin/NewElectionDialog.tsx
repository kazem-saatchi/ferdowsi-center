"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCreateElection } from "@/tanstack/mutation/electionMutation";
import DateTimeField from "./DateTimeField";

/** The minimum to create a draft; everything else is on the detail page. */
export default function NewElectionDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const create = useCreateElection();
  const [title, setTitle] = useState("");
  const [opensAt, setOpensAt] = useState<Date | null>(null);
  const [closesAt, setClosesAt] = useState<Date | null>(null);
  const [defaultRaces, setDefaultRaces] = useState(true);

  const missing = !title.trim() || !opensAt || !closesAt;
  const badOrder = !!opensAt && !!closesAt && closesAt <= opensAt;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (missing || badOrder) return;
    const response = await create.mutateAsync({
      title,
      opensAt: opensAt!,
      closesAt: closesAt!,
      defaultRaces,
    });
    if (response.success && response.data) {
      onOpenChange(false);
      router.push(`/admin/elections/${response.data.id}`);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader className="text-start">
            <DialogTitle>انتخابات جدید</DialogTitle>
            <DialogDescription>
              به‌صورت پیش‌نویس ساخته می‌شود. بخش‌ها و نامزدها را در صفحه‌ی بعد اضافه کنید.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="new-election-title">عنوان</Label>
            <Input
              id="new-election-title"
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="انتخابات هیئت مدیره و بازرس ـ دوره‌ی …"
              required
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <DateTimeField
              id="new-election-opens"
              label="شروع رأی‌گیری"
              value={opensAt}
              onChange={setOpensAt}
            />
            <DateTimeField
              id="new-election-closes"
              label="پایان رأی‌گیری"
              value={closesAt}
              onChange={setClosesAt}
            />
          </div>
          {badOrder && (
            <p className="text-sm text-destructive">پایان رأی‌گیری باید بعد از شروع آن باشد.</p>
          )}
          <label className="flex items-start gap-2 text-sm">
            <Checkbox
              checked={defaultRaces}
              onCheckedChange={(v) => setDefaultRaces(v === true)}
              className="mt-0.5"
            />
            <span>
              دو بخش پیش‌فرض بساز: هیئت مدیره (۵ + ۲ علی‌البدل) و بازرس (۱ + ۱ علی‌البدل)
            </span>
          </label>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              انصراف
            </Button>
            <Button type="submit" disabled={missing || badOrder || create.isPending}>
              {create.isPending ? "در حال ساخت…" : "ساخت پیش‌نویس"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
