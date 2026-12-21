"use client";

import { useState } from "react";
import { CheckCircle2, Circle, Search, User, UserCog } from "lucide-react";
import type { CandidateRow, OwnerOption } from "@/server/elections/queries";
import type { SafePerson } from "@/schema/personSchema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import CandidateCard, { plaqueList } from "@/components/election/CandidateCard";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useSearchOwners, useSearchPersons } from "@/tanstack/query/electionQuery";
import { useAddCandidate, useUpdateCandidate } from "@/tanstack/mutation/electionMutation";
import { CANDIDATE_BIO_MAX, CANDIDATE_STATEMENT_MAX } from "@/lib/election/labels";
import { parseMandate } from "@/lib/election/mandate";
import { formatNumber, toPersianDigits } from "@/utils/formatNumber";
import { cn } from "@/lib/utils";

export interface RaceOption {
  id: string;
  title: string;
  candidates: Pick<CandidateRow, "ownerId" | "personId">[];
}

const UNIT_TYPE: Record<string, string> = { STORE: "تجاری", OFFICE: "اداری" };

function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: React.ReactNode }[];
}) {
  return (
    <div className="inline-flex rounded-md border p-0.5" role="radiogroup">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            "inline-flex items-center gap-1 rounded px-3 py-1 text-sm",
            value === option.value ? "bg-primary text-primary-foreground" : "hover:bg-accent"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="ps-9"
      />
    </div>
  );
}

/** Adds a candidate, or edits one (`candidate` given): then only the texts
 *  and the mandate letter can change; who stands is a delete and a new add. */
export default function CandidateDialog({
  races,
  defaultRaceId,
  candidate,
  onClose,
}: {
  races: RaceOption[];
  defaultRaceId?: string;
  candidate?: CandidateRow;
  onClose: () => void;
}) {
  const editing = !!candidate;
  const add = useAddCandidate();
  const update = useUpdateCandidate();
  const pending = add.isPending || update.isPending;

  const [raceId, setRaceId] = useState(candidate?.raceId ?? defaultRaceId ?? races[0]?.id ?? "");
  const race = races.find((r) => r.id === raceId);

  // 1. owner
  const [ownerQuery, setOwnerQuery] = useState("");
  const owners = useSearchOwners(useDebouncedValue(ownerQuery));
  const [owner, setOwner] = useState<OwnerOption | null>(null);

  // 2. who stands
  const [kind, setKind] = useState<"OWNER" | "REPRESENTATIVE">(
    candidate?.isRepresentative ? "REPRESENTATIVE" : "OWNER"
  );
  const [repSource, setRepSource] = useState<"existing" | "new">("existing");
  const [repQuery, setRepQuery] = useState("");
  const persons = useSearchPersons(useDebouncedValue(repQuery));
  const [rep, setRep] = useState<SafePerson | null>(null);
  const [newRep, setNewRep] = useState({ firstName: "", lastName: "", IdNumber: "", phoneOne: "" });

  const saved = parseMandate(candidate?.mandateInfo);
  const [mandate, setMandate] = useState({
    date: saved?.date ?? "",
    signer: saved?.signer ?? "",
    number: saved?.number ?? "",
    archived: !!saved,
  });

  // 3-4. texts
  const [bio, setBio] = useState(candidate?.bio ?? "");
  const [statement, setStatement] = useState(candidate?.statement ?? "");

  const isRep = kind === "REPRESENTATIVE";
  const ownerTaken = (id: string) => !!race?.candidates.some((c) => c.ownerId === id);

  const repName = editing
    ? candidate.personName
    : repSource === "existing"
      ? rep
        ? `${rep.firstName} ${rep.lastName}`
        : ""
      : `${newRep.firstName} ${newRep.lastName}`.trim();

  const error = (() => {
    if (!editing) {
      if (!race) return "یک بخش انتخاب کنید.";
      if (!owner) return "مالک را انتخاب کنید.";
      if (ownerTaken(owner.ownerId)) return "این مالک در این بخش نامزد دارد.";
      if (isRep) {
        if (repSource === "existing" && !rep) return "نماینده را انتخاب کنید.";
        if (repSource === "existing" && rep?.id === owner.ownerId)
          return "نماینده نمی‌تواند خود مالک باشد؛ «خود مالک» را انتخاب کنید.";
        if (
          repSource === "new" &&
          (!newRep.firstName.trim() ||
            !newRep.lastName.trim() ||
            !newRep.IdNumber.trim() ||
            !newRep.phoneOne.trim())
        )
          return "نام، نام خانوادگی، کد ملی و موبایل نماینده را وارد کنید.";
      }
    }
    if (isRep) {
      if (!mandate.date.trim() || !mandate.signer.trim())
        return "تاریخ و امضاکننده‌ی نامه‌ی نمایندگی را وارد کنید.";
      if (!mandate.archived) return "اصل نامه را بایگانی کنید و تیک بزنید.";
    }
    if (Array.from(bio).length > CANDIDATE_BIO_MAX) return "سوابق بیش از حد بلند است.";
    if (Array.from(statement).length > CANDIDATE_STATEMENT_MAX) return "برنامه‌ها بیش از حد بلند است.";
    return "";
  })();

  const preview = {
    id: "preview",
    personName: editing
      ? candidate.personName
      : isRep
        ? repName || "نام نماینده"
        : owner?.ownerName ?? "نام نامزد",
    ownerName: editing ? candidate.ownerName : owner?.ownerName ?? "",
    isRepresentative: editing ? candidate.isRepresentative : isRep,
    plaques: editing ? candidate.plaques : owner?.units.map((u) => u.plaque) ?? [],
    bio,
    statement,
    withdrawn: false,
  };

  const mandateInput = {
    date: mandate.date,
    signer: mandate.signer,
    number: mandate.number || undefined,
    archived: mandate.archived,
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (error) return;
    const response = editing
      ? await update.mutateAsync({
          id: candidate.id,
          bio,
          statement,
          mandate: candidate.isRepresentative ? mandateInput : undefined,
        })
      : await add.mutateAsync({
          raceId,
          ownerId: owner!.ownerId,
          kind,
          representativeId: isRep && repSource === "existing" ? rep!.id : undefined,
          newRepresentative: isRep && repSource === "new" ? newRep : undefined,
          mandate: isRep ? mandateInput : undefined,
          bio,
          statement,
        });
    if (response.success) onClose();
  };

  const ownerList = owners.data?.success ? owners.data.data ?? [] : [];
  const personList = persons.data?.success ? persons.data.data ?? [] : [];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader className="text-start">
            <DialogTitle>{editing ? `ویرایش ${candidate.personName}` : "افزودن نامزد"}</DialogTitle>
            <DialogDescription>
              {editing
                ? "سوابق، برنامه‌ها و مشخصات نامه‌ی نمایندگی. برای تغییر نامزد، او را حذف و دوباره اضافه کنید."
                : "هر مالک در هر بخش فقط یک نامزد: خودش یا نماینده‌اش."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
            <div className="space-y-5">
              {!editing && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="candidate-race">بخش</Label>
                    <select
                      id="candidate-race"
                      value={raceId}
                      onChange={(e) => setRaceId(e.target.value)}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      {races.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2">
                    <span className="text-sm font-medium">۱. مالک</span>
                    {owner ? (
                      <div className="flex items-center justify-between gap-2 rounded-md border bg-accent/40 p-2 text-sm">
                        <span className="flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 text-primary" />
                          <b>{owner.ownerName}</b> · واحد {plaqueList(owner.units.map((u) => u.plaque))}
                        </span>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setOwner(null)}>
                          تغییر
                        </Button>
                      </div>
                    ) : (
                      <>
                        <SearchBox
                          value={ownerQuery}
                          onChange={setOwnerQuery}
                          placeholder="نام، پلاک یا کد ملی"
                        />
                        {ownerQuery.trim().length >= 2 && (
                          <ul className="max-h-56 divide-y overflow-y-auto rounded-md border text-sm">
                            {ownerList.length === 0 ? (
                              <li className="p-2 text-muted-foreground">
                                {owners.isFetching ? "در حال جست‌وجو…" : "مالکی پیدا نشد."}
                              </li>
                            ) : (
                              ownerList.map((o) => {
                                const taken = ownerTaken(o.ownerId);
                                return (
                                  <li key={o.ownerId}>
                                    <button
                                      type="button"
                                      disabled={taken}
                                      onClick={() => setOwner(o)}
                                      className="flex w-full items-center gap-2 p-2 text-start hover:bg-accent disabled:cursor-not-allowed disabled:opacity-60"
                                    >
                                      <Circle className="h-4 w-4 shrink-0 text-muted-foreground" />
                                      <span className="flex-1">
                                        <b>{o.ownerName}</b> ·{" "}
                                        {o.units
                                          .map(
                                            (u) =>
                                              `واحد ${toPersianDigits(u.plaque)} (${UNIT_TYPE[u.type] ?? u.type}، ${formatNumber(u.area)} متر)`
                                          )
                                          .join("، ")}
                                      </span>
                                      <span className="shrink-0 text-xs text-muted-foreground">
                                        {taken
                                          ? "در این بخش نامزد دارد"
                                          : `کد ملی ••••${toPersianDigits(o.idTail)}`}
                                      </span>
                                    </button>
                                  </li>
                                );
                              })
                            )}
                          </ul>
                        )}
                        <p className="text-xs text-muted-foreground">
                          جست‌وجو با نام، پلاک یا کد ملی، فقط میان مالکان واحدهای فعال تجاری و
                          اداری.
                        </p>
                      </>
                    )}
                  </div>

                  <div className="space-y-3">
                    <span className="block text-sm font-medium">۲. چه کسی نامزد است؟</span>
                    <Segmented
                      value={kind}
                      onChange={setKind}
                      options={[
                        {
                          value: "OWNER",
                          label: (
                            <>
                              <User className="h-4 w-4" /> خود مالک
                            </>
                          ),
                        },
                        {
                          value: "REPRESENTATIVE",
                          label: (
                            <>
                              <UserCog className="h-4 w-4" /> نماینده‌ی مالک
                            </>
                          ),
                        },
                      ]}
                    />
                    {isRep && (
                      <div className="space-y-3 rounded-md border p-3">
                        <Segmented
                          value={repSource}
                          onChange={setRepSource}
                          options={[
                            { value: "existing", label: "شخص موجود" },
                            { value: "new", label: "شخص جدید" },
                          ]}
                        />
                        {repSource === "existing" ? (
                          rep ? (
                            <div className="flex items-center justify-between gap-2 rounded-md border bg-accent/40 p-2 text-sm">
                              <span className="flex items-center gap-2">
                                <CheckCircle2 className="h-4 w-4 text-primary" />
                                {rep.firstName} {rep.lastName} ·{" "}
                                <span dir="ltr">{toPersianDigits(rep.phoneOne)}</span>
                              </span>
                              <Button type="button" size="sm" variant="ghost" onClick={() => setRep(null)}>
                                تغییر
                              </Button>
                            </div>
                          ) : (
                            <>
                              <SearchBox
                                value={repQuery}
                                onChange={setRepQuery}
                                placeholder="نام، کد ملی یا موبایل"
                              />
                              {repQuery.trim().length >= 2 && (
                                <ul className="max-h-48 divide-y overflow-y-auto rounded-md border text-sm">
                                  {personList.length === 0 ? (
                                    <li className="p-2 text-muted-foreground">
                                      {persons.isFetching ? "در حال جست‌وجو…" : "کسی پیدا نشد."}
                                    </li>
                                  ) : (
                                    personList.map((p) => (
                                      <li key={p.id}>
                                        <button
                                          type="button"
                                          onClick={() => setRep(p)}
                                          className="flex w-full items-center justify-between gap-2 p-2 text-start hover:bg-accent"
                                        >
                                          <span>
                                            {p.firstName} {p.lastName}
                                          </span>
                                          <span className="text-xs text-muted-foreground" dir="ltr">
                                            {toPersianDigits(p.phoneOne)}
                                          </span>
                                        </button>
                                      </li>
                                    ))
                                  )}
                                </ul>
                              )}
                            </>
                          )
                        ) : (
                          <div className="space-y-2">
                            <div className="grid gap-2 sm:grid-cols-2">
                              <Input
                                placeholder="نام"
                                value={newRep.firstName}
                                maxLength={60}
                                onChange={(e) => setNewRep({ ...newRep, firstName: e.target.value })}
                              />
                              <Input
                                placeholder="نام خانوادگی"
                                value={newRep.lastName}
                                maxLength={60}
                                onChange={(e) => setNewRep({ ...newRep, lastName: e.target.value })}
                              />
                              <Input
                                placeholder="کد ملی"
                                inputMode="numeric"
                                value={newRep.IdNumber}
                                maxLength={20}
                                onChange={(e) => setNewRep({ ...newRep, IdNumber: e.target.value })}
                              />
                              <Input
                                placeholder="موبایل"
                                inputMode="tel"
                                dir="ltr"
                                value={newRep.phoneOne}
                                maxLength={14}
                                onChange={(e) => setNewRep({ ...newRep, phoneOne: e.target.value })}
                              />
                            </div>
                            <p className="text-xs text-muted-foreground">
                              با نقش «کاربر» و بدون واحد ساخته می‌شود؛ رمز اولش شماره‌ی موبایلش است.
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}

              {isRep && (
                <div className="space-y-2 rounded-md border p-3">
                  <span className="text-sm font-medium">نامه‌ی نمایندگی</span>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label htmlFor="mandate-date">
                        تاریخ <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="mandate-date"
                        value={mandate.date}
                        maxLength={40}
                        placeholder="۱۰ دی ۱۴۰۵"
                        onChange={(e) => setMandate({ ...mandate, date: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="mandate-signer">
                        امضاکننده <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="mandate-signer"
                        value={mandate.signer}
                        maxLength={100}
                        placeholder={owner?.ownerName ?? candidate?.ownerName ?? ""}
                        onChange={(e) => setMandate({ ...mandate, signer: e.target.value })}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="mandate-number">
                        شماره <span className="text-xs text-muted-foreground">(اختیاری)</span>
                      </Label>
                      <Input
                        id="mandate-number"
                        value={mandate.number}
                        maxLength={40}
                        placeholder="—"
                        onChange={(e) => setMandate({ ...mandate, number: e.target.value })}
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={mandate.archived}
                      onCheckedChange={(v) => setMandate({ ...mandate, archived: v === true })}
                    />
                    <span>
                      <b>اصل نامه در دفتر بایگانی شد</b> <span className="text-destructive">*</span>
                    </span>
                  </label>
                  <p className="text-xs text-muted-foreground">متن آزاد؛ فایلی بارگذاری نمی‌شود.</p>
                </div>
              )}

              <div className="space-y-1">
                <Label htmlFor="candidate-bio" className="flex justify-between">
                  <span>{editing ? "سوابق" : "۳. سوابق"}</span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {formatNumber(Array.from(bio).length)} / {formatNumber(CANDIDATE_BIO_MAX)}
                  </span>
                </Label>
                <Textarea
                  id="candidate-bio"
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="candidate-statement" className="flex justify-between">
                  <span>{editing ? "برنامه‌ها" : "۴. برنامه‌ها"}</span>
                  <span className="text-xs font-normal text-muted-foreground">
                    {formatNumber(Array.from(statement).length)} /{" "}
                    {formatNumber(CANDIDATE_STATEMENT_MAX)}
                  </span>
                </Label>
                <Textarea
                  id="candidate-statement"
                  rows={4}
                  value={statement}
                  onChange={(e) => setStatement(e.target.value)}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                متن ساده؛ شکستن خط حفظ می‌شود. سوابق حداکثر {formatNumber(CANDIDATE_BIO_MAX)} و
                برنامه‌ها حداکثر {formatNumber(CANDIDATE_STATEMENT_MAX)} نویسه.
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-medium">پیش‌نمایش کارت، همان‌طور که رأی‌دهنده می‌بیند</p>
              <CandidateCard candidate={preview} mode="ballot" />
              <p className="text-xs text-muted-foreground">
                روی «بیشتر» بزنید تا سوابق و برنامه‌ها باز شود.
              </p>
            </div>
          </div>

          <DialogFooter className="items-center gap-2 sm:space-x-0">
            {error && <span className="me-auto text-sm text-destructive">{error}</span>}
            <Button type="button" variant="outline" onClick={onClose}>
              انصراف
            </Button>
            <Button type="submit" disabled={!!error || pending}>
              {pending ? "در حال ذخیره…" : editing ? "ذخیره" : "ثبت نامزد"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
