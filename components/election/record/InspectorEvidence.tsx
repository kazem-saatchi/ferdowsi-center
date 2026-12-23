"use client";

import { useState } from "react";
import { Ban, Eye, Lock, X } from "lucide-react";
import type { VoterRecord } from "@/server/elections/voterRecord";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import {
  DOCUMENT_TYPE_LABEL,
  IdentityEvidence,
  OnlineEvidence,
  sameNationalId,
} from "@/lib/election/evidence";
import {
  evidenceTime,
  mentionsEvidence,
  openEvidenceCopies,
  OpenedEvidence,
  sameOnlineValues,
} from "@/lib/election/inspectorOpen";
import type { InspectorKeyFile } from "@/lib/election/keyFile";
import { describeProxyDoc } from "@/lib/election/proxyDoc";
import { plaqueList } from "@/lib/election/plaques";
import { EvidenceResult } from "@/schema/electionSchema";
import { useOpenEvidence, useReviewEvidence } from "@/tanstack/mutation/electionMutation";
import { toPersianDigits } from "@/utils/formatNumber";
import { formatTehranDateTime } from "@/utils/localeDate";
import { cn } from "@/lib/utils";
import KeyFileLoader from "./KeyFileLoader";
import { Section } from "./VoterRecordView";

const RESULTS: { value: EvidenceResult; label: string }[] = [
  { value: "MATCH", label: "با کارت ملی مالک مطابقت دارد" },
  { value: "MISMATCH", label: "مطابقت ندارد" },
  { value: "UNAVAILABLE", label: "مالک در دسترس نبود" },
];

/** The reason "مطابقت ندارد" fills in for an annulment: words only, never a
 *  value from the evidence. */
export const MISMATCH_REASON = "شواهد هویت این رأی با کارت ملی مالک مطابقت ندارد.";

function Value({ children }: { children: React.ReactNode }) {
  return (
    <span dir="ltr" className="font-mono">
      {children}
    </span>
  );
}

function Pair({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-3 py-1">
      <dt className="w-36 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}

function Online({ evidence, record }: { evidence: OnlineEvidence; record: VoterRecord }) {
  const onFile = record.owner.idOnFile;
  const same = sameNationalId(evidence.nationalId, onFile);
  return (
    <dl>
      <Pair label="کد ملی واردشده">
        <Value>{evidence.nationalId}</Value>
        {evidence.nationalId.length !== 10 && (
          <span className="ms-2 text-xs text-amber-700">ده‌رقمی نیست</span>
        )}
      </Pair>
      <Pair label="در سامانه">
        {onFile ? <Value>{onFile}</Value> : "—"}
        {record.owner.idOnFileKind === "PHONE" ? (
          <span className="ms-2 rounded bg-amber-100 px-1.5 text-xs text-amber-800">
            در سامانه شماره تلفن ثبت شده
          </span>
        ) : (
          onFile && (
            <span
              className={cn(
                "ms-2 rounded px-1.5 text-xs",
                same ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700"
              )}
            >
              {same ? "یکسان" : "متفاوت"}
            </span>
          )
        )}
      </Pair>
      <Pair label="تاریخ تولد واردشده">
        <Value>{evidence.birthDate}</Value>
      </Pair>
      <Pair label="زمان اعلام">{formatTehranDateTime(evidence.declaredAt)}</Pair>
      <Pair label="متن اعلام">
        «اینجانب مالک واحد(های) {plaqueList(record.owner.plaques)} هستم و شخصاً رأی می‌دهم.» ✓
      </Pair>
    </dl>
  );
}

function Office({ evidence, record }: { evidence: IdentityEvidence & { kind: "IN_PERSON" | "PROXY" }; record: VoterRecord }) {
  const proxy = evidence.kind === "PROXY";
  return (
    <dl>
      {proxy && <Pair label="نماینده">{evidence.representativeName ?? "—"}</Pair>}
      <Pair label="نوع مدرک">
        {DOCUMENT_TYPE_LABEL[evidence.documentType] ?? evidence.documentType}
        {proxy && <span className="text-xs text-muted-foreground"> (مدرک نماینده)</span>}
      </Pair>
      <Pair label="شماره‌ی مدرک">
        <Value>{evidence.documentNumber}</Value>
      </Pair>
      <Pair label="رؤیت">
        {evidence.staffName} · {formatTehranDateTime(evidence.seenAt)}
      </Pair>
      {proxy && record.vote?.proxy?.doc && (
        <Pair label="وکالت‌نامه">{describeProxyDoc(record.vote.proxy.doc)}</Pair>
      )}
    </dl>
  );
}

function EvidenceView({ evidence, record }: { evidence: IdentityEvidence; record: VoterRecord }) {
  return evidence.kind === "ONLINE" ? (
    <Online evidence={evidence} record={record} />
  ) : (
    <Office evidence={evidence} record={record} />
  );
}

/** The evidence section on the inspector's page (ELEC-14). "نمایش" asks for
 *  the key file, fetches the inspector's own sealed copies (logged as
 *  EVIDENCE_OPENED) and opens them here. The values stay in this component's
 *  memory and are never sent anywhere; the review sends only the result and
 *  a note checked to be free of them. */
export default function InspectorEvidence({
  record,
  keyFile,
  onKey,
  onOpened,
  onAnnul,
}: {
  record: VoterRecord;
  keyFile: InspectorKeyFile | null;
  onKey: (file: InspectorKeyFile | null) => void;
  /** Tells the page which evidence is open (none after closing it), so an
   *  annul reason can be checked against it. */
  onOpened?: (opened: readonly OpenedEvidence[]) => void;
  /** Opens the annul dialog with the reason filled in. */
  onAnnul?: (reason: string) => void;
}) {
  const fetchCopies = useOpenEvidence();
  const review = useReviewEvidence();
  const [asking, setAsking] = useState(false);
  const [opened, setOpened] = useState<{ list: OpenedEvidence[]; failed: number; at: Date } | null>(
    null
  );
  const [opening, setOpening] = useState(false);
  const [result, setResult] = useState<EvidenceResult | "">("");
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState<string | null>(null);

  const open = async (file: InspectorKeyFile) => {
    onKey(file);
    setAsking(false);
    setOpening(true);
    try {
      const response = await fetchCopies.mutateAsync({
        electionId: record.election.id,
        voterId: record.voterId,
      });
      if (!response.success || !response.data) return;
      const { opened: list, failed } = await openEvidenceCopies(file.privateKeyJwk, response.data.copies);
      list.sort((a, b) => evidenceTime(b.evidence).localeCompare(evidenceTime(a.evidence)));
      setOpened({ list, failed, at: new Date() });
      onOpened?.(list);
    } finally {
      setOpening(false);
    }
  };

  const clear = () => {
    setOpened(null);
    onOpened?.([]);
    setResult("");
    setNote("");
    onKey(null);
  };

  const list = opened?.list ?? [];
  const latest = list.find((o) => o.current) ?? list[0];
  const earlier = list.filter((o) => o !== latest);
  const leaks = mentionsEvidence(note, list);
  const isOffice = latest && latest.evidence.kind !== "ONLINE";

  const save = async () => {
    if (!result || leaks) return;
    const response = await review.mutateAsync({
      electionId: record.election.id,
      voterId: record.voterId,
      result,
      note: note.trim(),
    });
    if (response.success) setSaved(RESULTS.find((r) => r.value === result)?.label ?? "");
  };

  return (
    <Section
      icon={Lock}
      title="شواهد هویت"
      sub="فقط بازرسان · هر باز کردن در گزارش ثبت می‌شود · مقادیر هرگز به سرور برنمی‌گردند"
      actions={
        opened ? (
          <Button size="sm" variant="outline" onClick={clear}>
            <X className="me-1 h-4 w-4" /> بستن و پاک کردن
          </Button>
        ) : undefined
      }
    >
      {!opened ? (
        <div className="space-y-3">
          <dl>
            <Pair label="ثبت شده در تاریخ">
              {record.evidence.at ? formatTehranDateTime(record.evidence.at) : "ثبت نشده"}
            </Pair>
            <Pair label="دفعات ثبت">{toPersianDigits(record.evidence.submissions)}</Pair>
          </dl>
          <p className="text-xs text-muted-foreground">
            محتوا برای هر بازرس جدا مهر و موم شده؛ مدیران نمی‌توانند آن را بخوانند. با کلید شما باز
            می‌شود، فقط در همین مرورگر.
          </p>
          {asking ? (
            <div className="space-y-2">
              <KeyFileLoader
                electionId={record.election.id}
                inspectorId={record.inspector!.inspectorId}
                onLoaded={open}
              />
              <Button size="sm" variant="ghost" onClick={() => setAsking(false)}>
                انصراف
              </Button>
            </div>
          ) : (
            <Button
              onClick={() => (keyFile ? void open(keyFile) : setAsking(true))}
              disabled={opening || (!record.evidence.at && record.evidence.submissions === 0)}
            >
              <Eye className="me-1 h-4 w-4" /> {opening ? "در حال باز کردن…" : "نمایش"}
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            باز شده در همین مرورگر با کلید شما · {formatTehranDateTime(opened.at)}
          </p>
          {!latest ? (
            <p className="text-destructive">
              کلید شما هیچ‌یک از شواهد این رأی‌دهنده را باز نکرد. فایل کلید درست را بارگذاری کنید.
            </p>
          ) : (
            <EvidenceView evidence={latest.evidence} record={record} />
          )}
          {opened.failed > 0 && (
            <p className="text-xs text-amber-700">
              {toPersianDigits(opened.failed)} نسخه با این کلید باز نشد.
            </p>
          )}
          {earlier.length > 0 && (
            <div className="space-y-2">
              <p className="font-semibold">ثبت‌های قبلی</p>
              {earlier.map((o, i) => {
                const different = latest && !sameOnlineValues(o.evidence, latest.evidence);
                return (
                  <div
                    key={i}
                    className={cn(
                      "rounded-md border p-2",
                      different ? "border-amber-300 bg-amber-50" : "opacity-70"
                    )}
                  >
                    <p className="text-xs text-muted-foreground">
                      {formatTehranDateTime(evidenceTime(o.evidence))}
                      {different ? " · با مقادیر متفاوت" : " · همان مقادیر"}
                    </p>
                    <EvidenceView evidence={o.evidence} record={record} />
                  </div>
                );
              })}
            </div>
          )}

          {latest && (
            <div className="space-y-3 rounded-md border p-3">
              <p className="font-semibold">
                {isOffice ? "مقایسه با مدرک نماینده و وکالت‌نامه" : "مقایسه با کارت ملی یا شناسنامه‌ی مالک"}
              </p>
              <RadioGroup
                value={result}
                onValueChange={(v) => {
                  setResult(v as EvidenceResult);
                  setSaved(null);
                }}
                className="flex flex-wrap gap-4"
              >
                {RESULTS.map((r) => (
                  <div key={r.value} className="flex items-center gap-2">
                    <RadioGroupItem value={r.value} id={`review-${r.value}`} />
                    <Label htmlFor={`review-${r.value}`}>{r.label}</Label>
                  </div>
                ))}
              </RadioGroup>
              <div className="space-y-1">
                <Label htmlFor="review-note">یادداشت</Label>
                <Textarea
                  id="review-note"
                  rows={2}
                  maxLength={500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                {leaks ? (
                  <p className="text-xs text-destructive">
                    کد ملی، تاریخ تولد یا شماره‌ی مدرک را در یادداشت ننویسید.
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    در گزارش فقط نتیجه و یادداشت ثبت می‌شود، نه مقادیر.
                  </p>
                )}
              </div>
              {result === "MISMATCH" && onAnnul && record.inspector?.canAnnul && (
                <div className="space-y-1 rounded-md bg-red-50 p-2 text-sm text-red-800">
                  <p>شواهد این رأی جور نیست.</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    onClick={() => onAnnul(MISMATCH_REASON)}
                  >
                    <Ban className="me-1 h-4 w-4" /> ابطال رأی
                  </Button>
                  <p className="text-xs">
                    دلیل از پیش پر می‌شود، بدون کد ملی، تاریخ تولد یا مقادیر دیگر. کلید شما همین حالا
                    باز است، پس مرحله‌ی کلید تکرار نمی‌شود.
                  </p>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={save} disabled={!result || leaks || review.isPending}>
                  ثبت بررسی
                </Button>
                {saved && <span className="text-sm text-emerald-700">بررسی ثبت شد: {saved}</span>}
              </div>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
