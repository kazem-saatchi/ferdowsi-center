"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCloseElection } from "@/tanstack/mutation/electionMutation";

/** «بستن و شمارش» (ELEC-09): confirm, close, then show the results. */
export default function CloseElectionDialog({
  electionId,
  onClose,
  onClosed,
}: {
  electionId: string;
  onClose: () => void;
  onClosed: () => void;
}) {
  const close = useCloseElection();

  const submit = async () => {
    const response = await close.mutateAsync({ id: electionId });
    if (response.success) onClosed();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader className="text-start">
          <DialogTitle>بستن و شمارش</DialogTitle>
          <DialogDescription>
            پس از بستن هیچ رأی دیگری، نه آنلاین و نه حضوری، پذیرفته نمی‌شود. برگه‌ها به ترتیبی
            تصادفی بازنویسی می‌شوند تا ترتیبشان با زمان رأی‌ها جور نباشد، و نتایج نمایش داده
            می‌شود. برگشت‌پذیر نیست.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" onClick={onClose}>
            بازگشت
          </Button>
          <Button type="button" onClick={submit} disabled={close.isPending}>
            بستن و شمارش
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
