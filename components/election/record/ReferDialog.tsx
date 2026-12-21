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
import { VOTER_REFER_NOTE_MAX } from "@/schema/electionSchema";
import { useReferVoter } from "@/tanstack/mutation/electionMutation";

/** "ارجاع به بازرس" (ELEC-14, admin only), with a required note. */
export default function ReferDialog({
  electionId,
  voterId,
  inspectors,
  onClose,
}: {
  electionId: string;
  voterId: string;
  inspectors: string[];
  onClose: () => void;
}) {
  const refer = useReferVoter();
  const [note, setNote] = useState("");
  const ok = note.trim().length >= 3;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    const response = await refer.mutateAsync({ electionId, voterId, note: note.trim() });
    if (response.success) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader className="text-start">
            <DialogTitle>ارجاع به بازرس</DialogTitle>
            <DialogDescription>
              بازرسان{inspectors.length ? ` (${inspectors.join("، ")})` : ""} این رأی‌دهنده را بالای
              فهرست خود می‌بینند. فقط آن‌ها می‌توانند شواهد هویت را باز کنند و در صورت لزوم رأی را
              باطل کنند.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="refer-note">
              یادداشت برای بازرس <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="refer-note"
              rows={4}
              maxLength={VOTER_REFER_NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="چه دیدید و چرا مشکوک است؟"
            />
            <p className="text-xs text-muted-foreground">
              با نام شما در گزارش ثبت می‌شود (VOTER_REFERRED).
            </p>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              انصراف
            </Button>
            <Button type="submit" disabled={!ok || refer.isPending}>
              ارجاع
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
