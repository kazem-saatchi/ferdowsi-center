"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import type { ElectionDetail } from "@/server/elections/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import NumericInput from "@/components/NumericInput";
import EmptyState from "@/components/EmptyState";
import { useConfirm } from "@/components/ConfirmDialog";
import {
  useAddRace,
  useDeleteRace,
  useReorderRaces,
  useUpdateRace,
} from "@/tanstack/mutation/electionMutation";
import { toPersianDigits } from "@/utils/formatNumber";

type Race = ElectionDetail["races"][number];

/** Moves the item at `index` one step and returns the new id order. */
export function moved(ids: string[], index: number, step: -1 | 1): string[] {
  const next = [...ids];
  const target = index + step;
  if (target < 0 || target >= next.length) return next;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function RaceDialog({
  electionId,
  race,
  open,
  onOpenChange,
}: {
  electionId: string;
  race: Race | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const add = useAddRace();
  const update = useUpdateRace();
  const [title, setTitle] = useState(race?.title ?? "");
  const [seats, setSeats] = useState(String(race?.seats ?? 1));
  const [alternates, setAlternates] = useState(String(race?.alternates ?? 0));
  const [maxChoices, setMaxChoices] = useState(String(race?.maxChoices ?? 1));
  const pending = add.isPending || update.isPending;

  const values = {
    title,
    seats: Number(seats),
    alternates: Number(alternates || 0),
    maxChoices: Number(maxChoices),
  };
  const error = !title.trim()
    ? "عنوان بخش را بنویسید."
    : !(values.seats >= 1)
      ? "تعداد کرسی باید دست‌کم ۱ باشد."
      : !(values.maxChoices >= 1)
        ? "حداکثر انتخاب باید دست‌کم ۱ باشد."
        : "";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (error) return;
    const response = race
      ? await update.mutateAsync({ id: race.id, ...values })
      : await add.mutateAsync({ electionId, ...values });
    if (response.success) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader className="text-start">
            <DialogTitle>{race ? "ویرایش بخش" : "افزودن بخش"}</DialogTitle>
            <DialogDescription>
              کرسی و حداکثر انتخاب دست‌کم ۱. حداکثر انتخاب معمولاً برابر تعداد کرسی است.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="race-title">عنوان</Label>
            <Input
              id="race-title"
              value={title}
              maxLength={100}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="هیئت مدیره"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <NumericInput label="کرسی" value={seats} onChange={setSeats} grouping={false} />
            <NumericInput
              label="علی‌البدل"
              value={alternates}
              onChange={setAlternates}
              grouping={false}
            />
            <NumericInput
              label="حداکثر انتخاب"
              value={maxChoices}
              onChange={setMaxChoices}
              grouping={false}
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="gap-2 sm:space-x-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              انصراف
            </Button>
            <Button type="submit" disabled={!!error || pending}>
              {pending ? "در حال ذخیره…" : "ذخیره"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function RacesTab({ election }: { election: ElectionDetail }) {
  const draft = election.status === "DRAFT";
  const races = election.races;
  const remove = useDeleteRace();
  const reorder = useReorderRaces();
  const { confirm, dialog } = useConfirm();
  // A fresh key per opening, so the dialog's fields start from the race.
  const [editing, setEditing] = useState<{ race: Race | null; key: number } | null>(null);

  const move = (index: number, step: -1 | 1) =>
    reorder.mutate({
      parentId: election.id,
      ids: moved(
        races.map((r) => r.id),
        index,
        step
      ),
    });

  const askDelete = async (race: Race) => {
    const ok = await confirm({
      title: `حذف بخش «${race.title}»`,
      description:
        race.candidateCount > 0
          ? `${toPersianDigits(race.candidateCount)} نامزد این بخش هم حذف می‌شوند.`
          : "این بخش از برگه‌ی رأی حذف می‌شود.",
      confirmLabel: "حذف",
      destructive: true,
    });
    if (ok) remove.mutate(race.id);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          پست‌هایی که این انتخابات پر می‌کند. ترتیب بخش‌ها همان ترتیب برگه‌ی رأی است.
        </p>
        {draft && (
          <Button onClick={() => setEditing({ race: null, key: Date.now() })}>
            <Plus className="me-1 h-4 w-4" /> افزودن بخش
          </Button>
        )}
      </div>
      {!draft && (
        <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <Lock className="h-4 w-4 shrink-0" />
          پس از شروع، بخش‌ها قفل‌اند (روی سرور هم بررسی می‌شود).
        </div>
      )}
      {races.length === 0 ? (
        <EmptyState message="هنوز بخشی اضافه نشده است." />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              {draft && <TableHead className="w-16" />}
              <TableHead>عنوان</TableHead>
              <TableHead className="text-center">کرسی</TableHead>
              <TableHead className="text-center">علی‌البدل</TableHead>
              <TableHead className="text-center">حداکثر انتخاب</TableHead>
              <TableHead className="text-center">نامزدها</TableHead>
              {draft && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {races.map((race, index) => (
              <TableRow key={race.id}>
                {draft && (
                  <TableCell>
                    <div className="flex flex-col items-center">
                      <button
                        type="button"
                        aria-label="بالاتر"
                        disabled={index === 0 || reorder.isPending}
                        onClick={() => move(index, -1)}
                        className="disabled:opacity-30"
                      >
                        <ChevronUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="پایین‌تر"
                        disabled={index === races.length - 1 || reorder.isPending}
                        onClick={() => move(index, 1)}
                        className="disabled:opacity-30"
                      >
                        <ChevronDown className="h-4 w-4" />
                      </button>
                    </div>
                  </TableCell>
                )}
                <TableCell className="font-medium">{race.title}</TableCell>
                <TableCell className="text-center">{toPersianDigits(race.seats)}</TableCell>
                <TableCell className="text-center">{toPersianDigits(race.alternates)}</TableCell>
                <TableCell className="text-center">{toPersianDigits(race.maxChoices)}</TableCell>
                <TableCell className="text-center">
                  {toPersianDigits(race.candidateCount)}
                  {race.withdrawnCount > 0 && (
                    <span className="text-xs text-muted-foreground">
                      {" "}
                      ({toPersianDigits(race.withdrawnCount)} انصراف)
                    </span>
                  )}
                </TableCell>
                {draft && (
                  <TableCell className="text-center">
                    <div className="flex justify-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="ویرایش"
                        onClick={() => setEditing({ race, key: Date.now() })}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="حذف"
                        onClick={() => askDelete(race)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {editing && (
        <RaceDialog
          key={editing.key}
          electionId={election.id}
          race={editing.race}
          open
          onOpenChange={(open) => !open && setEditing(null)}
        />
      )}
      {dialog}
    </div>
  );
}
