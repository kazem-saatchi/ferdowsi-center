"use client";

import { useEffect, useMemo, useState } from "react";
import { Lock, MessageSquare } from "lucide-react";
import type { VoteWeighting } from "@prisma/client";
import type { ElectionDetail } from "@/server/elections/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import NumericInput from "@/components/NumericInput";
import LoadingComponent from "@/components/LoadingComponent";
import { useRollWeights } from "@/tanstack/query/electionQuery";
import { useUpdateElectionSettings } from "@/tanstack/mutation/electionMutation";
import { WEIGHTING_HELP, WEIGHTING_LABEL } from "@/lib/election/labels";
import {
  DEFAULT_MESSAGE_TEMPLATE,
  fillTemplate,
  MESSAGE_TEMPLATE_MAX,
  SAMPLE_TOKEN,
  smsParts,
} from "@/lib/election/template";
import { formatNumber, toPersianDigits } from "@/utils/formatNumber";
import { formatTehranDateTime } from "@/utils/localeDate";
import { cn } from "@/lib/utils";
import { formatWeight } from "@/lib/election/weight";
import DateTimeField from "./DateTimeField";

/** A weight in its unit: "۱۷۲" units or "۹٬۶۸۴٫۵ متر". */
// Moved to lib/election/weight.ts for the owner portal; re-exported for the
// admin components that import it from here.
export { formatWeight };

function percent(share: number): string {
  return `${toPersianDigits((share * 100).toFixed(1))}٪`;
}

// The longest kind of message: three plaques and a long name.
const SAMPLE_NAME = "حسین کاویانی";
const SAMPLE_PLAQUES = "۲۱۲، ۲۱۳ و ۲۱۴";

export default function SettingsTab({ election }: { election: ElectionDetail }) {
  const draft = election.status === "DRAFT";
  const open = election.status === "OPEN";
  const editable = draft || open;

  const [title, setTitle] = useState(election.title);
  const [description, setDescription] = useState(election.description ?? "");
  const [opensAt, setOpensAt] = useState<Date | null>(election.opensAt);
  const [closesAt, setClosesAt] = useState<Date | null>(election.closesAt);
  const [quorum, setQuorum] = useState(String(election.quorumPercent));
  const [template, setTemplate] = useState(
    election.messageTemplate ?? DEFAULT_MESSAGE_TEMPLATE
  );
  const [weighting, setWeighting] = useState<VoteWeighting>(election.weighting);
  const [origin, setOrigin] = useState("https://…");

  // Saved values come back through the query; start again from them.
  useEffect(() => {
    setTitle(election.title);
    setDescription(election.description ?? "");
    setOpensAt(election.opensAt);
    setClosesAt(election.closesAt);
    setQuorum(String(election.quorumPercent));
    setTemplate(election.messageTemplate ?? DEFAULT_MESSAGE_TEMPLATE);
    setWeighting(election.weighting);
  }, [election]);

  useEffect(() => setOrigin(window.location.origin), []);

  const weights = useRollWeights(election.id, draft);
  const save = useUpdateElectionSettings();

  const quorumPercent = Number(quorum) || 0;
  const summary = weights.data?.data?.byWeighting[weighting];
  const roll = weights.data?.data;

  const preview = useMemo(
    () =>
      fillTemplate(template, {
        name: SAMPLE_NAME,
        plaques: SAMPLE_PLAQUES,
        link: `${origin}/v/${SAMPLE_TOKEN}`,
        closesAt: closesAt ? formatTehranDateTime(closesAt) : "…",
      }),
    [template, origin, closesAt]
  );
  const sms = smsParts(preview);

  const badOrder = !!opensAt && !!closesAt && closesAt <= opensAt;
  const shortened = open && !!closesAt && closesAt < election.closesAt;
  // Voting time is over: the server refuses an extension; the admin closes.
  const ended = open && new Date(election.closesAt).getTime() <= Date.now();
  const canSave =
    editable &&
    !!title.trim() &&
    !!opensAt &&
    !!closesAt &&
    !badOrder &&
    !shortened &&
    quorumPercent >= 1 &&
    quorumPercent <= 100;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    // Once open, the locked fields go back exactly as stored; the server
    // refuses any difference.
    save.mutate(
      draft
        ? {
            id: election.id,
            title,
            description: description || null,
            opensAt: opensAt!,
            closesAt: closesAt!,
            quorumPercent,
            messageTemplate: template || null,
            weighting,
          }
        : {
            id: election.id,
            title: election.title,
            description: description || null,
            opensAt: election.opensAt,
            closesAt: closesAt!,
            quorumPercent: election.quorumPercent,
            messageTemplate: election.messageTemplate,
            weighting: election.weighting,
          }
    );
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {!draft && (
        <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {open
              ? "انتخابات شروع شده است: فقط «توضیح» و «پایان رأی‌گیری» قابل تغییرند. تمدید زمان پایان در گزارش رویدادها ثبت می‌شود."
              : "این انتخابات دیگر قابل ویرایش نیست."}
          </span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-4 rounded-lg border p-4">
          <h2 className="font-semibold">مشخصات</h2>
          <div className="space-y-2">
            <Label htmlFor="election-title">عنوان</Label>
            <Input
              id="election-title"
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
              disabled={!draft}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="election-description">
              توضیح{" "}
              <span className="text-xs font-normal text-muted-foreground">
                (به رأی‌دهندگان نمایش داده می‌شود)
              </span>
            </Label>
            <Textarea
              id="election-description"
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={!editable}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <DateTimeField
              id="election-opens"
              label="شروع رأی‌گیری"
              value={opensAt}
              onChange={setOpensAt}
              disabled={!draft}
            />
            <DateTimeField
              id="election-closes"
              label="پایان رأی‌گیری"
              value={closesAt}
              onChange={setClosesAt}
              disabled={!editable || ended}
            />
          </div>
          {ended && (
            <p className="text-sm text-amber-700">
              زمان رأی‌گیری تمام شده است؛ انتخابات را ببندید. تمدید پس از پایان ممکن نیست.
            </p>
          )}
          {badOrder && (
            <p className="text-sm text-destructive">پایان رأی‌گیری باید بعد از شروع آن باشد.</p>
          )}
          {shortened && (
            <p className="text-sm text-destructive">
              پس از شروع، زمان پایان فقط می‌تواند تمدید شود، نه جلو بیاید.
            </p>
          )}

          <div className="space-y-3 rounded-md border bg-muted/30 p-3">
            <p className="text-sm font-medium">وزن هر رأی</p>
            {draft ? (
              <div className="inline-flex rounded-md border bg-background p-0.5" role="radiogroup">
                {(["PER_UNIT", "BY_AREA"] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    role="radio"
                    aria-checked={weighting === w}
                    onClick={() => setWeighting(w)}
                    className={cn(
                      "rounded px-3 py-1 text-sm",
                      weighting === w ? "bg-primary text-primary-foreground" : "hover:bg-accent"
                    )}
                  >
                    {WEIGHTING_LABEL[w]}
                    {w === "PER_UNIT" && (
                      <span className="ms-1 text-[10px] opacity-75">پیش‌فرض</span>
                    )}
                  </button>
                ))}
              </div>
            ) : (
              <p className="flex items-center gap-2 text-sm">
                <Lock className="h-4 w-4" />
                <b>{WEIGHTING_LABEL[election.weighting]}</b>
                <span className="text-muted-foreground">
                  · هنگام شروع انتخابات در فهرست رأی‌دهندگان ثابت شد و دیگر تغییر نمی‌کند.
                </span>
              </p>
            )}
            <p className="text-sm text-muted-foreground">{WEIGHTING_HELP[weighting]}</p>

            {draft &&
              (weights.isLoading ? (
                <LoadingComponent inline text="محاسبه‌ی اثر روی فهرست فعلی" />
              ) : summary && roll ? (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    اثر روی فهرست فعلی ({formatNumber(roll.voters)} مالک، {formatNumber(roll.units)}{" "}
                    واحد)
                  </p>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-md border bg-background p-2">
                      <p className="text-xs text-muted-foreground">مجموع وزن</p>
                      <p className="font-semibold">{formatWeight(summary.totalWeight, weighting)}</p>
                    </div>
                    <div className="rounded-md border bg-background p-2">
                      <p className="text-xs text-muted-foreground">
                        حد نصاب {toPersianDigits(quorumPercent)}٪
                      </p>
                      <p className="font-semibold">
                        {formatWeight((summary.totalWeight * quorumPercent) / 100, weighting)}
                      </p>
                    </div>
                    <div className="rounded-md border bg-background p-2">
                      <p className="text-xs text-muted-foreground">بزرگ‌ترین سهم یک مالک</p>
                      {summary.largest ? (
                        <>
                          <p className="font-semibold">{percent(summary.largest.share)}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {summary.largest.ownerName}:{" "}
                            {weighting === "BY_AREA"
                              ? formatWeight(summary.largest.weight, weighting)
                              : `${formatNumber(summary.largest.weight)} واحد`}
                          </p>
                        </>
                      ) : (
                        <p className="font-semibold">—</p>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-destructive">
                  {weights.data?.message ?? "محاسبه‌ی فهرست فعلی ممکن نشد."}
                </p>
              ))}
            <p className="text-xs text-muted-foreground">
              در هر دو حالت برگه‌ی رأی وزن ندارد، تا وزنی مثل «۵ واحد» یا «۴۱۲ متر» رأی‌دهنده را
              لو ندهد؛ مجموع وزن‌ها جدا شمرده می‌شود.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="election-quorum">حد نصاب (درصد مجموع وزن)</Label>
            <div className="flex items-center gap-2">
              <div className="w-24">
                <NumericInput
                  id="election-quorum"
                  value={quorum}
                  onChange={setQuorum}
                  grouping={false}
                  disabled={!draft}
                />
              </div>
              <span className="text-sm text-muted-foreground">
                ٪ · فقط نمایش داده می‌شود؛ مانع انتشار نیست.
              </span>
            </div>
          </div>
        </section>

        <section className="space-y-3 rounded-lg border p-4">
          <h2 className="font-semibold">متن پیام لینک</h2>
          <p className="text-sm text-muted-foreground">
            برای واتس‌اپ، کپی و فایل پیامک. جای‌گذاری‌ها:{" "}
            <code dir="ltr">{"{name}"}</code> <code dir="ltr">{"{plaques}"}</code>{" "}
            <code dir="ltr">{"{link}"}</code> <code dir="ltr">{"{closesAt}"}</code>
          </p>
          <Textarea
            rows={7}
            maxLength={MESSAGE_TEMPLATE_MAX}
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            disabled={!draft}
          />
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              پیش‌نمایش برای «{SAMPLE_NAME}» (طولانی‌ترین پیام)
            </p>
            <div className="whitespace-pre-line rounded-md border bg-muted/30 p-3 text-sm leading-7">
              {preview}
            </div>
            <p className="flex items-center gap-1 text-xs text-muted-foreground">
              <MessageSquare className="h-3.5 w-3.5" />
              {formatNumber(sms.chars)} نویسه · {formatNumber(sms.parts)} پیامک برای هر نفر (فارسی:
              ۷۰ نویسه در پیامک تک، ۶۷ در هر بخش)
            </p>
          </div>
        </section>
      </div>

      {editable && (
        <div className="flex justify-end">
          <Button type="submit" disabled={!canSave || save.isPending}>
            {save.isPending ? "در حال ذخیره…" : draft ? "ذخیره" : "ذخیره‌ی توضیح و زمان پایان"}
          </Button>
        </div>
      )}
    </form>
  );
}
