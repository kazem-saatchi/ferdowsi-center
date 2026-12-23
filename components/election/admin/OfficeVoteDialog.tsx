"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, CircleCheck, EyeOff, Info, Search } from "lucide-react";
import type { RollRow } from "@/server/elections/queries";
import type { BallotRace } from "@/server/elections/voterPage";
import type { SafePerson } from "@/schema/personSchema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import LoadingComponent from "@/components/LoadingComponent";
import {
  BallotForm,
  BallotSelection,
  BallotSummary,
  emptySelection,
  missingMessage,
  missingRaces,
  toBallotChoices,
} from "@/components/election/ballot/Ballot";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useElectionCandidates, useSearchPersons } from "@/tanstack/query/electionQuery";
import { useCastOfficeVote } from "@/tanstack/mutation/electionMutation";
import { DOCUMENT_TYPE_LABEL, DOCUMENT_TYPES, DocumentType } from "@/lib/election/evidence";
import { formatReceiptCode } from "@/lib/election/receipt";
import { plaqueList } from "@/lib/election/plaques";
import { toPersianDigits } from "@/utils/formatNumber";
import { errorMSG } from "@/utils/messages";
import { cn } from "@/lib/utils";

export type OfficeChannel = "IN_PERSON" | "PROXY";

const fieldClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none";

const STEPS = [
  ["verify", "بررسی"],
  ["ballot", "برگه‌ی رأی"],
  ["done", "ثبت شد"],
] as const;

function DocumentFields({
  who,
  seen,
  setSeen,
  type,
  setType,
  number,
  setNumber,
}: {
  who: React.ReactNode;
  seen: boolean;
  setSeen: (v: boolean) => void;
  type: DocumentType | "";
  setType: (v: DocumentType | "") => void;
  number: string;
  setNumber: (v: string) => void;
}) {
  return (
    <div className="space-y-3 rounded-md border p-3">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 accent-sky-500"
          checked={seen}
          onChange={(e) => setSeen(e.target.checked)}
        />
        <span>
          <b>مدرک شناسایی رؤیت شد</b>
          <br />
          <span className="text-muted-foreground">{who}</span>
        </span>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="font-medium">
            نوع مدرک <span className="text-destructive">*</span>
          </span>
          <select
            className={fieldClass}
            value={type}
            onChange={(e) => setType(e.target.value as DocumentType | "")}
          >
            <option value="">انتخاب کنید</option>
            {DOCUMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {DOCUMENT_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1.5">
          <span className="font-medium">
            شماره‌ی مدرک <span className="text-destructive">*</span>
          </span>
          <input
            className={fieldClass}
            value={number}
            maxLength={60}
            autoComplete="off"
            onChange={(e) => setNumber(e.target.value)}
          />
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        هر شماره‌ای که روی مدرک است، بدون بررسی قالب. نوع و شماره برای تک‌تک بازرسان مهر و موم می‌شود؛
        مدیران بعداً آن را نمی‌بینند.
      </p>
    </div>
  );
}

/** ELEC-08: a vote recorded at the office, in person or by proxy. Step 1
 *  checks the document (and for a proxy the representative and the power of
 *  attorney); step 2 is the same ballot as online, on this device, in the
 *  voter's hands; step 3 shows the receipt code. Nothing is saved before
 *  «ثبت نهایی»: the checks and the ballot go to the server together. */
export default function OfficeVoteDialog({
  electionId,
  voter,
  channel,
  onClose,
}: {
  electionId: string;
  voter: RollRow;
  channel: OfficeChannel;
  onClose: () => void;
}) {
  const candidates = useElectionCandidates(electionId);
  const cast = useCastOfficeVote();
  const [step, setStep] = useState<"verify" | "ballot" | "confirm" | "done">("verify");

  // Document
  const [seen, setSeen] = useState(false);
  const [docType, setDocType] = useState<DocumentType | "">("");
  const [docNumber, setDocNumber] = useState("");
  // Proxy
  const [repSource, setRepSource] = useState<"existing" | "new">("existing");
  const [repQuery, setRepQuery] = useState("");
  const [rep, setRep] = useState<SafePerson | null>(null);
  const [newRep, setNewRep] = useState({ firstName: "", lastName: "", IdNumber: "", phoneOne: "" });
  const [poa, setPoa] = useState({ number: "", date: "", notaryOffice: "" });
  const [archived, setArchived] = useState(false);
  const persons = useSearchPersons(useDebouncedValue(channel === "PROXY" ? repQuery : ""));
  // Ballot
  const [selection, setSelection] = useState<BallotSelection>({});
  const [missing, setMissing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);

  const races: BallotRace[] = useMemo(() => {
    const rows = candidates.data?.success ? candidates.data.data ?? [] : [];
    return rows.map((race) => ({
      id: race.id,
      title: race.title,
      seats: race.seats,
      maxChoices: race.maxChoices,
      candidates: race.candidates.map((c) => ({
        id: c.id,
        personName: c.personName,
        ownerName: c.ownerName,
        isRepresentative: c.isRepresentative,
        plaques: c.plaques,
        bio: c.bio,
        statement: c.statement,
        withdrawn: c.withdrawn,
      })),
    }));
  }, [candidates.data]);

  const repName =
    repSource === "existing"
      ? rep
        ? `${rep.firstName} ${rep.lastName}`
        : ""
      : `${newRep.firstName} ${newRep.lastName}`.trim();

  /** Why «باز کردن برگه‌ی رأی» is not possible yet, in the server's words. */
  const verifyProblem: string | null = (() => {
    if (channel === "PROXY") {
      if (repSource === "existing" ? !rep : !newRep.firstName.trim() || !newRep.lastName.trim() || !newRep.IdNumber.trim() || !newRep.phoneOne.trim()) {
        return errorMSG.proxyRepresentativeRequired;
      }
      if (repSource === "existing" && rep?.id === voter.personId) {
        return errorMSG.proxyRepresentativeIsOwner;
      }
    }
    if (!seen) return errorMSG.documentNotSeen;
    if (!docType) return errorMSG.documentTypeRequired;
    if (!docNumber.trim()) return errorMSG.documentNumberRequired;
    if (channel === "PROXY") {
      if (!poa.number.trim() || !poa.date.trim() || !poa.notaryOffice.trim()) {
        return errorMSG.proxyDocRequired;
      }
      if (!archived) return errorMSG.proxyDocNotArchived;
    }
    return null;
  })();

  const openBallot = () => {
    if (verifyProblem || races.length === 0) return;
    setSelection((current) => (Object.keys(current).length ? current : emptySelection(races)));
    setStep("ballot");
  };

  const review = () => {
    const left = missingRaces(races, selection);
    if (left.length) {
      setMissing(missingMessage(left));
      return;
    }
    setMissing(null);
    setStep("confirm");
  };

  const submit = async () => {
    setError(null);
    const document = { seen: true as const, type: docType as DocumentType, number: docNumber };
    const ballot = toBallotChoices(races, selection);
    const response = await cast.mutateAsync(
      channel === "IN_PERSON"
        ? { channel, voterId: voter.id, document, ballot }
        : {
            channel,
            voterId: voter.id,
            document,
            ballot,
            proxyDoc: { ...poa, archived: true as const },
            ...(repSource === "existing"
              ? { representativeId: rep?.id }
              : { newRepresentative: newRep }),
          }
    );
    if (response.success && response.data) {
      setReceipt(response.data.receiptCode);
      setSelection({});
      setStep("done");
    } else {
      setError(response.message);
    }
  };

  const stepIndex = step === "confirm" ? 1 : STEPS.findIndex(([s]) => s === step);
  const personList = persons.data?.success ? persons.data.data ?? [] : [];

  return (
    <Dialog open onOpenChange={(open) => !open && step !== "ballot" && step !== "confirm" && onClose()}>
      <DialogContent className="flex max-h-[94vh] flex-col gap-0 p-0 sm:max-w-3xl">
        <DialogHeader className="border-b p-5 text-start">
          <DialogTitle>{channel === "IN_PERSON" ? "ثبت رأی حضوری" : "ثبت رأی وکالتی"}</DialogTitle>
          <DialogDescription>
            {voter.personName} · {voter.plaques.length > 1 ? "واحدهای" : "واحد"}{" "}
            {plaqueList(voter.plaques)} · وزن {toPersianDigits(voter.weight)}
          </DialogDescription>
        </DialogHeader>

        <ol className="flex gap-2 border-b px-5 py-3 text-xs">
          {STEPS.map(([key, label], i) => (
            <li key={key} className="flex items-center gap-1.5">
              <span
                className={cn(
                  "flex h-5 w-5 items-center justify-center rounded-full border",
                  i < stepIndex && "border-emerald-500 bg-emerald-500 text-white",
                  i === stepIndex && "border-primary bg-primary text-white"
                )}
              >
                {toPersianDigits(i + 1)}
              </span>
              {key === "verify"
                ? channel === "IN_PERSON"
                  ? "بررسی مدرک شناسایی"
                  : "نماینده، مدرک و وکالت‌نامه"
                : label}
              {i < STEPS.length - 1 && <span className="ms-1 text-muted-foreground">←</span>}
            </li>
          ))}
        </ol>

        <div className="flex-1 overflow-y-auto p-5 text-sm">
          {step === "verify" && (
            <div className="space-y-4">
              {channel === "PROXY" && (
                <div className="space-y-2 rounded-md border p-3">
                  <p className="font-medium">نماینده (وکیل)</p>
                  <div className="flex gap-1 rounded-md bg-muted p-1 text-xs">
                    {(["existing", "new"] as const).map((source) => (
                      <button
                        key={source}
                        type="button"
                        onClick={() => setRepSource(source)}
                        className={cn(
                          "flex-1 rounded px-2 py-1",
                          repSource === source && "bg-background shadow-sm"
                        )}
                      >
                        {source === "existing" ? "شخص موجود" : "شخص جدید"}
                      </button>
                    ))}
                  </div>
                  {repSource === "existing" ? (
                    rep ? (
                      <div className="flex items-center justify-between gap-2 rounded-md border bg-accent/40 p-2">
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
                        <div className="relative">
                          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                          <Input
                            type="search"
                            className="ps-9"
                            value={repQuery}
                            placeholder="نام، کد ملی یا موبایل"
                            onChange={(e) => setRepQuery(e.target.value)}
                          />
                        </div>
                        {repQuery.trim().length >= 2 && (
                          <ul className="max-h-48 divide-y overflow-y-auto rounded-md border">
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
                    <div className="grid gap-2 sm:grid-cols-2">
                      {(
                        [
                          ["firstName", "نام"],
                          ["lastName", "نام خانوادگی"],
                          ["IdNumber", "کد ملی"],
                          ["phoneOne", "موبایل"],
                        ] as const
                      ).map(([key, label]) => (
                        <label key={key} className="block space-y-1">
                          <span className="text-xs font-medium">
                            {label} <span className="text-destructive">*</span>
                          </span>
                          <input
                            className={fieldClass}
                            value={newRep[key]}
                            dir={key === "IdNumber" || key === "phoneOne" ? "ltr" : undefined}
                            maxLength={60}
                            onChange={(e) => setNewRep({ ...newRep, [key]: e.target.value })}
                          />
                        </label>
                      ))}
                      <p className="text-xs text-muted-foreground sm:col-span-2">
                        در «مدیریت اشخاص» به‌عنوان شخص بدون واحد ساخته می‌شود.
                      </p>
                    </div>
                  )}
                </div>
              )}

              <DocumentFields
                who={
                  channel === "IN_PERSON"
                    ? `نام و چهره‌ی روی مدرک با مالک (${voter.personName}) یکی است.`
                    : `مدرک خود نماینده${repName ? ` (${repName})` : ""}، نه مالک.`
                }
                seen={seen}
                setSeen={setSeen}
                type={docType}
                setType={setDocType}
                number={docNumber}
                setNumber={setDocNumber}
              />

              {channel === "PROXY" && (
                <div className="space-y-2 rounded-md border p-3">
                  <span className="font-medium">وکالت‌نامه</span>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {(
                      [
                        ["number", "شماره"],
                        ["date", "تاریخ"],
                        ["notaryOffice", "دفترخانه"],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="block space-y-1.5">
                        <span className="text-xs font-medium">
                          {label} <span className="text-destructive">*</span>
                        </span>
                        <input
                          className={fieldClass}
                          value={poa[key]}
                          maxLength={key === "notaryOffice" ? 120 : 60}
                          onChange={(e) => setPoa({ ...poa, [key]: e.target.value })}
                        />
                      </label>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">همه متن آزاد، بدون بررسی قالب. فایلی بارگذاری نمی‌شود.</p>
                  <label className="flex items-start gap-3 rounded-md bg-muted/50 p-2.5">
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4 accent-sky-500"
                      checked={archived}
                      onChange={(e) => setArchived(e.target.checked)}
                    />
                    <span>
                      <b>اصل یا کپی وکالت‌نامه در دفتر بایگانی شد</b>{" "}
                      <span className="text-destructive">*</span>
                    </span>
                  </label>
                </div>
              )}

              <p className="flex items-start gap-2 rounded-md bg-accent p-3">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                {channel === "IN_PERSON"
                  ? "برگه‌ی رأی روی همین دستگاه باز می‌شود. دستگاه را به مالک بدهید و به صفحه نگاه نکنید. نام شما به‌عنوان ثبت‌کننده در گزارش می‌آید، نه انتخاب‌ها. لینک آنلاین مالک پس از ثبت از کار می‌افتد."
                  : "رأی وکالتی فقط در دفتر: برگه‌ی رأی روی همین دستگاه باز می‌شود. دستگاه را به نماینده بدهید و به صفحه نگاه نکنید. لینک آنلاین مالک پس از ثبت از کار می‌افتد و به نماینده فرستاده نمی‌شود."}
              </p>
            </div>
          )}

          {(step === "ballot" || step === "confirm") && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                <EyeOff className="h-4 w-4" /> حالت رأی‌دهی در دفتر: از این لحظه دستگاه دست{" "}
                <b>{channel === "IN_PERSON" ? `${voter.personName} (مالک)` : `${repName} (وکیل)`}</b> است.
              </div>
              {step === "ballot" ? (
                <BallotForm
                  className="grid gap-6 space-y-0 md:grid-cols-2"
                  races={races}
                  selection={selection}
                  onChange={(next) => {
                    setSelection(next);
                    setMissing(null);
                  }}
                />
              ) : (
                <>
                  <h3 className="font-semibold">بازبینی رأی</h3>
                  <BallotSummary races={races} selection={selection} />
                  <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-900">
                    پس از ثبت قابل تغییر نیست.
                  </p>
                </>
              )}
              {missing && (
                <p className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900" role="alert">
                  {missing}
                </p>
              )}
            </div>
          )}

          {step === "done" && receipt && (
            <div className="flex flex-col items-center gap-3 p-6 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <CircleCheck className="h-8 w-8" />
              </span>
              <p className="text-lg font-semibold">رأی ثبت شد</p>
              <p className="text-muted-foreground">
                روش: {channel === "IN_PERSON" ? "حضوری" : `وکالتی (در دفتر) · نماینده: ${repName}`}
              </p>
              <div className="rounded-lg border-2 border-dashed border-primary bg-accent px-6 py-3">
                <p className="text-xs text-muted-foreground">کد رهگیری (به رأی‌دهنده بدهید)</p>
                <p className="font-mono text-2xl font-bold tracking-widest" dir="ltr">
                  {formatReceiptCode(receipt)}
                </p>
              </div>
              <p className="text-xs text-muted-foreground">
                این کد فقط همین‌جا نشان داده می‌شود و جایی کنار نام رأی‌دهنده ذخیره نمی‌شود. لینک آنلاین
                مالک از این پس «رأی شما قبلاً ثبت شده است» نشان می‌دهد.
              </p>
            </div>
          )}

          {candidates.isLoading && step === "verify" && <LoadingComponent inline />}
        </div>

        <div className="flex items-center justify-end gap-2 border-t p-4">
          <span className="flex-1 text-xs text-destructive">
            {error ?? (step === "verify" ? verifyProblem : null)}
          </span>
          {step === "verify" && (
            <>
              <Button variant="outline" onClick={onClose}>
                انصراف
              </Button>
              <Button disabled={!!verifyProblem || races.length === 0} onClick={openBallot}>
                باز کردن برگه‌ی رأی
              </Button>
            </>
          )}
          {step === "ballot" && (
            <>
              <Button variant="outline" onClick={() => setStep("verify")}>
                بازگشت
              </Button>
              <Button onClick={review}>بازبینی</Button>
            </>
          )}
          {step === "confirm" && (
            <>
              <Button variant="outline" disabled={cast.isPending} onClick={() => setStep("ballot")}>
                ویرایش
              </Button>
              <Button disabled={cast.isPending} onClick={submit}>
                {cast.isPending ? "در حال ثبت…" : "ثبت نهایی (قابل تغییر نیست)"}
              </Button>
            </>
          )}
          {step === "done" && <Button onClick={onClose}>بستن</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
