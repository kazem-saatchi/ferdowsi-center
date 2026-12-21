"use client";

import { useState } from "react";
import { Info, Lock, Search, UserMinus, UserPlus } from "lucide-react";
import type { ElectionDetail } from "@/server/elections/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import EmptyState from "@/components/EmptyState";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import { useConfirm } from "@/components/ConfirmDialog";
import CandidateAvatar from "@/components/election/CandidateAvatar";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useElectionInspectors, useSearchPersons } from "@/tanstack/query/electionQuery";
import { useAddInspector, useRemoveInspector } from "@/tanstack/mutation/electionMutation";
import { toPersianDigits } from "@/utils/formatNumber";
import { formatTehranDate, formatTehranDateTime } from "@/utils/localeDate";
import { cn } from "@/lib/utils";

export function KeyStatus({ keySetAt }: { keySetAt: Date | null }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium",
        keySetAt ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
      )}
    >
      {keySetAt ? `کلید ساخته شده در ${formatTehranDateTime(keySetAt)}` : "هنوز کلید نساخته"}
    </span>
  );
}

function AddInspector({ electionId, taken }: { electionId: string; taken: Set<string> }) {
  const [query, setQuery] = useState("");
  const debounced = useDebouncedValue(query);
  const search = useSearchPersons(debounced);
  const add = useAddInspector();
  const [refusal, setRefusal] = useState("");
  const people = search.data?.success ? search.data.data ?? [] : [];

  const addPerson = async (personId: string) => {
    setRefusal("");
    const response = await add.mutateAsync({ electionId, personId });
    if (response.success) setQuery("");
    else setRefusal(response.message);
  };

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <p className="font-medium">افزودن بازرس</p>
      <div className="relative sm:w-96">
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setRefusal("");
          }}
          placeholder="نام، کد ملی یا موبایل"
          className="ps-9"
        />
      </div>
      {refusal ? (
        <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{refusal}</p>
      ) : (
        <p className="text-sm text-muted-foreground">
          هر شخصی با حساب کاربری، حتی مالکی که مدیر نیست. بازرس در «حساب شخصی ← بازرسی» وارد
          می‌شود و کلیدش را خودش در مرورگر خودش می‌سازد.
        </p>
      )}
      {debounced.trim().length >= 2 && (
        <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
          {search.isFetching && people.length === 0 ? (
            <li className="p-3 text-sm text-muted-foreground">در حال جست‌وجو…</li>
          ) : people.length === 0 ? (
            <li className="p-3 text-sm text-muted-foreground">
              {search.data && !search.data.success ? search.data.message : "کسی پیدا نشد."}
            </li>
          ) : (
            people.map((person) => {
              const name = `${person.firstName} ${person.lastName}`;
              return (
                <li key={person.id} className="flex items-center gap-3 p-2">
                  <CandidateAvatar name={name} size={28} />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-medium">{name}</p>
                    <p className="text-xs text-muted-foreground" dir="ltr">
                      {toPersianDigits(person.phoneOne)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={taken.has(person.id) || add.isPending}
                    onClick={() => addPerson(person.id)}
                  >
                    <UserPlus className="me-1 h-4 w-4" />
                    {taken.has(person.id) ? "بازرس است" : "افزودن"}
                  </Button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}

export default function InspectorsTab({ election }: { election: ElectionDetail }) {
  const draft = election.status === "DRAFT";
  const { data, isLoading, isError, error, refetch } = useElectionInspectors(election.id);
  const remove = useRemoveInspector();
  const { confirm, dialog } = useConfirm();

  if (isLoading) return <LoadingComponent inline />;
  if (isError || !data?.success) {
    return (
      <ErrorComponent
        inline
        error={(error as Error) ?? null}
        retry={refetch}
        message={data?.message}
      />
    );
  }
  const inspectors = data.data ?? [];

  const askRemove = async (id: string, name: string) => {
    const ok = await confirm({
      title: `حذف ${name} از بازرسان`,
      description: "تا وقتی انتخابات پیش‌نویس است می‌توانید دوباره اضافه‌اش کنید.",
      confirmLabel: "حذف",
      destructive: true,
    });
    if (ok) remove.mutate({ inspectorId: id });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-md border bg-sky-50 p-3 text-sm text-sky-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <span>
          فقط بازرس می‌تواند شواهد هویت را باز کند، رأی را باطل کند یا ابطال را لغو کند؛ هر کدام با
          حساب و فایل کلید خودش، و نامش در گزارش می‌آید. ابطال و لغو ابطال فقط تا بستن انتخابات
          ممکن است. مدیر فقط می‌تواند رأی‌دهنده را «ارجاع به بازرس» کند، آن هم تا بستن انتخابات.
          بازرس نمی‌تواند نامزد همین انتخابات باشد.
        </span>
      </div>
      {!draft && (
        <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            فهرست بازرسان
            {election.openedAt ? ` در ${formatTehranDate(election.openedAt)}` : ""} ثابت شد. هر
            رأی و شواهد هویتش جداگانه برای همین {toPersianDigits(inspectors.length)} بازرس مهر و
            موم شده است.
          </span>
        </div>
      )}
      {draft && (
        <AddInspector
          electionId={election.id}
          taken={new Set(inspectors.map((i) => i.personId))}
        />
      )}
      {inspectors.length === 0 ? (
        <EmptyState message="هنوز بازرسی اضافه نشده است." />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>بازرس</TableHead>
              <TableHead className="text-center">موبایل</TableHead>
              <TableHead className="text-center">کلید</TableHead>
              <TableHead className="hidden text-center md:table-cell">افزوده شد</TableHead>
              {draft && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {inspectors.map((inspector) => (
              <TableRow key={inspector.id}>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <CandidateAvatar name={inspector.personName} size={28} />
                    <span className="font-medium">{inspector.personName}</span>
                  </div>
                </TableCell>
                <TableCell className="text-center" dir="ltr">
                  {inspector.phone ? toPersianDigits(inspector.phone) : "—"}
                </TableCell>
                <TableCell className="text-center">
                  <KeyStatus keySetAt={inspector.keySetAt} />
                </TableCell>
                <TableCell className="hidden text-center md:table-cell">
                  {inspector.addedAt ? formatTehranDate(inspector.addedAt) : "—"}
                </TableCell>
                {draft && (
                  <TableCell className="text-center">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={remove.isPending}
                      onClick={() => askRemove(inspector.id, inspector.personName)}
                    >
                      <UserMinus className="me-1 h-4 w-4" /> حذف
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {draft && (
        <p className="text-xs text-muted-foreground">
          کلید را فقط خود بازرس می‌سازد، نه مدیر. تا وقتی همه‌ی بازرسان کلید نساخته‌اند، «شروع
          انتخابات» غیرفعال است؛ برای ادامه بدون یکی، او را حذف کنید.
        </p>
      )}
      {dialog}
    </div>
  );
}
