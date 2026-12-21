"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCancelElection } from "@/tanstack/mutation/electionMutation";

export default function CancelElectionDialog({
  electionId,
  onClose,
}: {
  electionId: string;
  onClose: () => void;
}) {
  const cancel = useCancelElection();
  const [reason, setReason] = useState("");
  const ok = reason.trim().length >= 3;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    const response = await cancel.mutateAsync({ id: electionId, reason });
    if (response.success) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader className="text-start">
            <DialogTitle>لغو انتخابات</DialogTitle>
            <DialogDescription>
              همه‌ی لینک‌ها از کار می‌افتند و رأی‌دهندگان پیام «این انتخابات لغو شده است» را
              می‌بینند. رأی‌های ثبت‌شده شمرده نمی‌شوند. برگشت‌پذیر نیست.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="cancel-reason">
              دلیل <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="cancel-reason"
              rows={2}
              maxLength={500}
              value={reason}
              placeholder="مثلاً: تغییر تاریخ مجمع"
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button type="button" variant="outline" onClick={onClose}>
              بازگشت
            </Button>
            <Button type="submit" variant="destructive" disabled={!ok || cancel.isPending}>
              لغو انتخابات
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
