"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useReissueLink } from "@/tanstack/mutation/electionMutation";

const REASONS = [
  "شماره‌ی موبایل عوض شده",
  "مالک می‌گوید پیام را نگرفته",
  "احتمال افشای لینک",
] as const;
const OTHER = "OTHER";

/** ELEC-05: a new link for one voter. The old one stops working at once. */
export default function ReissueLinkDialog({
  voter,
  onClose,
}: {
  voter: { id: string; personName: string };
  onClose: () => void;
}) {
  const reissue = useReissueLink();
  const [choice, setChoice] = useState<string>(REASONS[0]);
  const [other, setOther] = useState("");
  const [phone, setPhone] = useState("");
  const reason = choice === OTHER ? other.trim() : choice;
  const ok = reason.length >= 3;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    const response = await reissue.mutateAsync({
      voterId: voter.id,
      reason,
      newPhone: phone.trim() || undefined,
    });
    if (response.success) onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader className="text-start">
            <DialogTitle>لینک جدید برای {voter.personName}</DialogTitle>
            <DialogDescription>
              لینک قبلی فوراً باطل می‌شود و با باز کردنش پیام «این لینک معتبر نیست» دیده می‌شود. لینک
              جدید تا وقتی نفرستید «ارسال نشده» می‌ماند.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="reissue-reason">
              دلیل <span className="text-destructive">*</span>
            </Label>
            <Select value={choice} onValueChange={setChoice}>
              <SelectTrigger id="reissue-reason">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REASONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
                <SelectItem value={OTHER}>دیگر…</SelectItem>
              </SelectContent>
            </Select>
            {choice === OTHER && (
              <Input
                value={other}
                maxLength={300}
                placeholder="دلیل را بنویسید"
                onChange={(e) => setOther(e.target.value)}
              />
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="reissue-phone">
              شماره‌ی جدید <span className="font-normal text-muted-foreground">(اختیاری)</span>
            </Label>
            <Input
              id="reissue-phone"
              dir="ltr"
              inputMode="tel"
              className="text-left"
              placeholder="09…"
              value={phone}
              maxLength={30}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button type="button" variant="outline" onClick={onClose}>
              انصراف
            </Button>
            <Button type="submit" disabled={!ok || reissue.isPending}>
              ساخت لینک جدید
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
