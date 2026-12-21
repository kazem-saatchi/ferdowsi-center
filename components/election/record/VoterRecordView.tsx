"use client";

import Link from "next/link";
import {
  ArrowRight,
  Ban,
  Eye,
  Flag,
  Globe,
  IdCard,
  Link2,
  ShieldAlert,
  Smartphone,
  Timer,
  Users,
} from "lucide-react";
import type { VoterRecord } from "@/server/elections/voterRecord";
import ElectionStatusBadge from "@/components/election/ElectionStatusBadge";
import { countryName, place } from "@/components/election/admin/LogTab";
import { formatWeight } from "@/components/election/admin/SettingsTab";
import { CHANNEL_LABEL, WEIGHTING_LABEL } from "@/lib/election/labels";
import { LINK_STATUS_CLASS, LINK_STATUS_LABEL } from "@/lib/election/linkStatus";
import { logEventClass, logEventLabel } from "@/lib/election/logEvents";
import { plaqueList } from "@/lib/election/plaques";
import { describeProxyDoc } from "@/lib/election/proxyDoc";
import { formatNumber, toPersianDigits } from "@/utils/formatNumber";
import { formatTehranDateTime } from "@/utils/localeDate";
import { cn } from "@/lib/utils";

const time = (date: Date | string) => formatTehranDateTime(date);

export function Section({
  icon: Icon,
  title,
  sub,
  children,
  className,
  actions,
}: {
  icon: typeof Users;
  title: string;
  sub?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  actions?: React.ReactNode;
}) {
  return (
    <section className={cn("rounded-lg border", className)}>
      <div className="flex flex-wrap items-start justify-between gap-2 border-b p-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold">
            <Icon className="h-4 w-4 text-muted-foreground" /> {title}
          </h2>
          {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
        </div>
        {actions}
      </div>
      <div className="p-3 text-sm">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 py-1.5">
      <dt className="w-32 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}

const Pill = ({ className, children }: { className: string; children: React.ReactNode }) => (
  <span className={cn("whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold", className)}>
    {children}
  </span>
);

function Ltr({ children }: { children: React.ReactNode }) {
  return (
    <span dir="ltr" className="text-xs">
      {children}
    </span>
  );
}

/** Pills under the name: link status, the vote, annulled, referred. */
function StatusPills({ record }: { record: VoterRecord }) {
  const { vote, annulment, referral, link } = record;
  return (
    <div className="flex flex-wrap gap-1.5">
      {vote && vote.counts && (
        <Pill className="bg-emerald-100 text-emerald-800">
          رأی داده · {vote.channel ? CHANNEL_LABEL[vote.channel] : "—"}
        </Pill>
      )}
      {annulment && (
        <Pill className="bg-red-100 text-red-700">
          رأی باطل شده{annulment.revoteAllowed ? " · رأی مجدد مجاز" : ""}
        </Pill>
      )}
      {!vote?.counts && link.status !== "ANNULLED" && (
        <Pill className={LINK_STATUS_CLASS[link.status]}>
          {annulment?.revoteAllowed ? "لینک جدید: " : ""}
          {LINK_STATUS_LABEL[link.status]}
        </Pill>
      )}
      {referral && <Pill className="bg-amber-100 text-amber-800">ارجاع شده به بازرس</Pill>}
    </div>
  );
}

function AnnulmentBanner({ record }: { record: VoterRecord }) {
  const a = record.annulment;
  if (!a) return null;
  return (
    <div className="space-y-1 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
      <p className="font-semibold">
        رأی این مالک در {time(a.at)} باطل شد · رأی مجدد: {a.revoteAllowed ? "مجاز" : "مجاز نیست"}
      </p>
      {a.reason && <p>دلیل: «{a.reason}»</p>}
      <p className="text-xs">
        ابطال‌کننده: {a.byName ?? "—"} (بازرس)، با کلید خودش · وزن{" "}
        {formatWeight(record.owner.weight, record.election.weighting)} از جدول شمارش کم شد
        {a.previous?.votedAt &&
          ` · رأی قبلی (${time(a.previous.votedAt)}${
            a.previous.channel ? `، ${CHANNEL_LABEL[a.previous.channel]}` : ""
          }) به گزارش منتقل شد`}
      </p>
      <p className="text-xs">
        محدودیت شناخته‌شده: برگه‌ی باطل‌شده دیگر مخفی نیست. دارنده‌ی کلید بازرس، یا هر کس به پایگاه
        داده دسترسی دارد، می‌تواند این رأی‌دهنده را به آن برگه ربط دهد. رأی بقیه مخفی می‌ماند
        {a.revoteAllowed && "؛ رأی جدید این مالک هم برگه و مُهر تازه دارد و مثل بقیه مخفی است"}.
      </p>
    </div>
  );
}

/** Annulments whose revote the owner used: the vote now on the record is the
 *  new one, counted and open to annulment like any other. */
function EarlierAnnulments({ record }: { record: VoterRecord }) {
  const list = record.earlierAnnulments;
  if (list.length === 0) return null;
  return (
    <div className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      {list.map((a, i) => (
        <p key={i}>
          رأی قبلی این مالک{a.at ? ` در ${time(a.at)}` : ""} باطل شد
          {a.byName ? ` (${a.byName}، بازرس)` : ""} و با لینک جدید دوباره رأی داد
          {a.reason ? ` · دلیل: «${a.reason}»` : ""}
        </p>
      ))}
      <p className="text-xs">
        برگه‌ی باطل‌شده‌ی قبلی باطل می‌ماند و لغو ابطالش دیگر ممکن نیست. رأی تازه مثل هر رأی دیگری
        شمرده می‌شود و بازرس می‌تواند آن را هم باطل کند.
      </p>
    </div>
  );
}

function Owner({ record, personHref }: { record: VoterRecord; personHref?: string }) {
  const { owner, election } = record;
  return (
    <Section
      icon={IdCard}
      title="مالک"
      actions={
        personHref ? (
          <Link href={personHref} className="text-xs text-primary hover:underline">
            صفحه‌ی شخص
          </Link>
        ) : undefined
      }
    >
      <dl>
        <Row label="نام">{owner.personName}</Row>
        <Row label="کد ملی (در سامانه)">
          {owner.idOnFile ? <Ltr>{owner.idOnFile}</Ltr> : "—"}
          {owner.idOnFileKind === "PHONE" && (
            <span className="ms-2 rounded bg-amber-100 px-1.5 text-xs text-amber-800">
              در سامانه شماره تلفن ثبت شده
            </span>
          )}
          {owner.idOnFileKind === "OTHER" && (
            <span className="ms-2 rounded bg-amber-100 px-1.5 text-xs text-amber-800">
              کد ملی ده‌رقمی نیست
            </span>
          )}
        </Row>
        <Row label="پلاک">{plaqueList(owner.plaques)}</Row>
        <Row label="واحد">{toPersianDigits(owner.unitCount)}</Row>
        <Row label="متراژ">{formatWeight(owner.area, "BY_AREA")}</Row>
        <Row label="وزن">
          {formatWeight(owner.weight, election.weighting)}{" "}
          <span className="text-xs text-muted-foreground">({WEIGHTING_LABEL[election.weighting]})</span>
        </Row>
      </dl>
    </Section>
  );
}

function Phone({ record }: { record: VoterRecord }) {
  const { owner, link } = record;
  return (
    <Section icon={Smartphone} title="موبایل و لینک">
      <dl>
        <Row label="شماره‌ی پرونده">
          {owner.phoneOne ? <Ltr>{owner.phoneOne}</Ltr> : "—"}
          {owner.phoneTwo && (
            <>
              {" · "}
              <Ltr>{owner.phoneTwo}</Ltr>
            </>
          )}
        </Row>
        <Row label="لینک فرستاده می‌شود به">
          {link.phone ? <Ltr>{link.phone}</Ltr> : "—"}
          {link.phoneChange && (
            <span className="block text-xs text-muted-foreground">
              با لینک جدید {time(link.phoneChange.at)} عوض شد
              {link.phoneChange.from && (
                <>
                  {" "}
                  (قبلاً <Ltr>{link.phoneChange.from}</Ltr>)
                </>
              )}
            </span>
          )}
        </Row>
        <Row label="نسخه‌ی لینک">
          {toPersianDigits(link.tokenVersion)}
          {link.tokenVersion > 1 && (
            <span className="text-xs text-muted-foreground">
              {" "}
              (نسخه‌های قبلی باطل)
            </span>
          )}
        </Row>
        <Row label="ارسال">
          {link.sendCount
            ? `${toPersianDigits(link.sendCount)} بار · آخرین: ${link.lastSentAt ? time(link.lastSentAt) : "پیش از لینک جدید"}`
            : "هنوز فرستاده نشده"}
        </Row>
        <Row label="اولین باز شدن">{link.firstOpenedAt ? time(link.firstOpenedAt) : "—"}</Row>
      </dl>
    </Section>
  );
}

function Vote({ record, actions }: { record: VoterRecord; actions?: React.ReactNode }) {
  const { vote, annulment } = record;
  return (
    <Section icon={Ban} title="رأی" sub="انتخاب‌ها هرگز اینجا نمایش داده نمی‌شوند." actions={actions}>
      {!vote ? (
        <p className="text-muted-foreground">
          {annulment?.revoteAllowed
            ? "رأی قبلی باطل شد؛ با لینک جدید هنوز رأی نداده است."
            : "هنوز رأی نداده است."}
        </p>
      ) : (
        <dl>
          <Row label="روش">
            {vote.channel ? CHANNEL_LABEL[vote.channel] : "—"}
            {vote.channel && vote.channel !== "ONLINE" && "، در دفتر"}
            {!vote.counts && <span className="ms-2 text-red-700">· باطل</span>}
          </Row>
          <Row label="زمان">{time(vote.votedAt)}</Row>
          {vote.channel === "ONLINE" && (
            <Row label="از">
              {vote.castIp && <Ltr>{vote.castIp}</Ltr>}
              {vote.castDevice && (
                <>
                  {" · "}
                  <Ltr>{vote.castDevice}</Ltr>
                </>
              )}
              {(vote.castCity || vote.castCountry) &&
                ` · ${place({ city: vote.castCity, country: vote.castCountry })}`}
            </Row>
          )}
          {vote.proxy && (
            <>
              <Row label="نماینده (وکیل)">{vote.proxy.personName ?? "—"}</Row>
              <Row label="وکالت‌نامه">{vote.proxy.doc ? describeProxyDoc(vote.proxy.doc) : "—"}</Row>
            </>
          )}
          {vote.staffName && <Row label="ثبت‌کننده">{vote.staffName}</Row>}
        </dl>
      )}
    </Section>
  );
}

function Flags({
  record,
  voterHref,
  reportHint,
}: {
  record: VoterRecord;
  voterHref: (id: string) => string;
  reportHint?: React.ReactNode;
}) {
  const { flags } = record;
  const items: React.ReactNode[] = [];
  flags.afterCopy.forEach((f, i) =>
    items.push(
      <li key={`copy-${i}`} className="flex gap-2">
        <Timer className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <span>
          رأی {f.minutes < 1 ? "کمتر از ۱ دقیقه" : `${toPersianDigits(f.minutes)} دقیقه`} پس از{" "}
          {f.via === "LINK_WHATSAPP" ? "واتس‌اپ" : "کپی لینک"} توسط {f.copiedBy ?? "—"} (
          {time(f.copiedAt)} ← {time(f.castAt)})
        </span>
      </li>
    )
  );
  flags.sameDevice.forEach((f, i) =>
    items.push(
      <li key={`dev-${i}`} className="flex gap-2">
        <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <span>
          یک IP و یک دستگاه با {toPersianDigits(f.ballots - 1)} رأی دیگر ({time(f.from)} تا{" "}
          {time(f.to)}) · <Ltr>{f.ip}</Ltr>
          {f.device && (
            <>
              {" · "}
              <Ltr>{f.device}</Ltr>
            </>
          )}
          {f.others.length > 0 && " · "}
          {f.others.map((o, j) => (
            <span key={o.id}>
              {j > 0 && "، "}
              <Link href={voterHref(o.id)} className="underline">
                {o.personName}
              </Link>
            </span>
          ))}
        </span>
      </li>
    )
  );
  if (flags.repeated) {
    const r = flags.repeated;
    items.push(
      <li key="repeat" className="flex gap-2">
        <IdCard className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <span>
          {r.identityTimes.length > 1 &&
            `مرحله‌ی هویت ${toPersianDigits(r.identityTimes.length)} بار (${r.identityTimes
              .map(time)
              .join("، ")})`}
          {r.reissues.map((x, i) => (
            <span key={i}>
              {(i > 0 || r.identityTimes.length > 1) && " · "}
              لینک جدید {time(x.at)}
              {x.by && ` توسط ${x.by}`}
              {x.reason && ` (${x.reason})`}
            </span>
          ))}
        </span>
      </li>
    );
  }
  flags.abroad.forEach((f, i) =>
    items.push(
      <li key={`abroad-${i}`} className="flex gap-2">
        <Globe className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        <span>
          رأی از خارج ایران: {[f.city, countryName(f.country)].filter(Boolean).join("، ")} (
          {time(f.at)}) · فقط برای اطلاع، شاید VPN
        </span>
      </li>
    )
  );
  return (
    <Section
      icon={ShieldAlert}
      title="نشانه‌ها از گزارش فعالیت مشکوک"
      sub="نشانه‌اند، نه حکم."
      actions={reportHint}
    >
      {items.length ? (
        <ul className="space-y-2">{items}</ul>
      ) : (
        <p className="text-muted-foreground">نشانه‌ای برای این رأی‌دهنده نیست.</p>
      )}
    </Section>
  );
}

function Timeline({ record }: { record: VoterRecord }) {
  return (
    <Section icon={Link2} title="فعالیت لینک" sub="باز شدن، مرحله‌ی هویت و رأی؛ به وقت تهران.">
      {record.timeline.length === 0 ? (
        <p className="text-muted-foreground">لینک هنوز باز نشده است.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-muted-foreground">
              <tr className="border-b">
                <th className="p-2 text-start font-medium">زمان</th>
                <th className="p-2 text-start font-medium">رویداد</th>
                <th className="p-2 text-start font-medium">IP</th>
                <th className="p-2 text-start font-medium">مکان</th>
                <th className="p-2 text-start font-medium">دستگاه</th>
                <th className="p-2 text-start font-medium">زبان · منطقه‌ی زمانی</th>
              </tr>
            </thead>
            <tbody>
              {record.timeline.map((t) => (
                <tr key={t.id} className="border-b align-top last:border-0">
                  <td className="whitespace-nowrap p-2">{time(t.at)}</td>
                  <td className="p-2">
                    <Pill className={logEventClass(t.event)}>{logEventLabel(t.event)}</Pill>
                    {t.details && <span className="ms-1 text-muted-foreground">{t.details}</span>}
                    {t.actorName && (
                      <span className="block text-muted-foreground">ثبت‌کننده: {t.actorName}</span>
                    )}
                  </td>
                  <td className="p-2">
                    <Ltr>{t.ip ?? ""}</Ltr>
                  </td>
                  <td className="p-2">{place(t)}</td>
                  <td className="p-2" title={t.userAgent ?? undefined}>
                    <Ltr>{[t.device, t.screen].filter(Boolean).join(" · ")}</Ltr>
                  </td>
                  <td className="p-2">
                    <Ltr>{[t.language, t.timeZone].filter(Boolean).join(" · ")}</Ltr>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}

function Entries({
  icon,
  title,
  sub,
  rows,
  empty,
}: {
  icon: typeof Users;
  title: string;
  sub?: string;
  rows: VoterRecord["linkHistory"];
  empty: string;
}) {
  return (
    <Section icon={icon} title={title} sub={sub}>
      {rows.length === 0 ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <ul className="divide-y">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2">
              <span className="whitespace-nowrap text-xs text-muted-foreground">{time(r.at)}</span>
              <Pill className={logEventClass(r.event)}>{logEventLabel(r.event)}</Pill>
              {r.actorName && <span>{r.actorName}</span>}
              {r.details && <span className="text-xs text-muted-foreground">{r.details}</span>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Related({ record, voterHref }: { record: VoterRecord; voterHref: (id: string) => string }) {
  return (
    <Section
      icon={Users}
      title="رأی‌دهندگان مرتبط"
      sub="رأی یا باز کردن لینک از همان IP، یا همان IP و دستگاه. وای‌فای مجتمع برای همه یک IP است؛ «فقط IP» به‌تنهایی معنای زیادی ندارد."
    >
      {record.related.length === 0 ? (
        <p className="text-muted-foreground">موردی نیست.</p>
      ) : (
        <ul className="divide-y">
          {record.related.map((r) => (
            <li key={r.id} className="space-y-1 py-2">
              <p className="flex flex-wrap items-center gap-2">
                <Link href={voterHref(r.id)} className="font-medium underline">
                  {r.personName}
                </Link>
                <span className="text-xs text-muted-foreground">({plaqueList(r.plaques)})</span>
                <Pill
                  className={r.sameDevice ? "bg-amber-100 text-amber-800" : "bg-muted text-foreground"}
                >
                  {r.sameDevice ? "همان IP و دستگاه" : "فقط همان IP"}
                </Pill>
              </p>
              <p className="text-xs text-muted-foreground">
                {r.events.slice(0, 6).map((e, i) => (
                  <span key={i}>
                    {i > 0 && " · "}
                    {logEventLabel(e.event)} {time(e.at)}
                  </span>
                ))}
                {r.events.length > 6 && ` · و ${toPersianDigits(r.events.length - 6)} مورد دیگر`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** ELEC-14: one voter in detail, the same on the admin page and on the
 *  inspector's page. What differs comes in as slots: the admin's referral
 *  button, the inspector's annul and restore, and each side's evidence
 *  section. Nothing here can show a choice: the record has none. */
export default function VoterRecordView({
  record,
  backHref,
  backLabel,
  voterHref,
  personHref,
  headerActions,
  voteActions,
  evidence,
  reportHint,
}: {
  record: VoterRecord;
  backHref: string;
  backLabel: string;
  voterHref: (id: string) => string;
  personHref?: string;
  headerActions?: React.ReactNode;
  voteActions?: React.ReactNode;
  evidence: React.ReactNode;
  reportHint?: React.ReactNode;
}) {
  const { owner, election, referral } = record;
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary"
        >
          <ArrowRight className="h-4 w-4" /> {backLabel}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h1 className="text-xl font-bold leading-8">
              {owner.personName}{" "}
              <span className="text-base font-normal text-muted-foreground">
                (واحد {plaqueList(owner.plaques)})
              </span>
            </h1>
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {election.title} <ElectionStatusBadge status={election.status} />
            </p>
            <StatusPills record={record} />
          </div>
          <div className="flex flex-wrap gap-2">{headerActions}</div>
        </div>
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <Eye className="h-3.5 w-3.5" /> مشاهده‌ی این پرونده با نام شما ثبت شد (
          {time(record.viewedAt)}) · {formatNumber(record.views.count + 1)} بار مشاهده تا کنون
        </p>
      </div>

      {referral && (
        <div className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="flex items-center gap-1 font-semibold">
            <Flag className="h-4 w-4" /> ارجاع به بازرس · {referral.byName ?? "—"} · {time(referral.at)}
          </p>
          {referral.note && <p>یادداشت: «{referral.note}»</p>}
          {record.inspectors.length > 0 && (
            <p className="text-xs">
              بازرسان ({record.inspectors.join("، ")}) این رأی‌دهنده را بالای فهرست خود می‌بینند.
            </p>
          )}
        </div>
      )}

      <EarlierAnnulments record={record} />
      <AnnulmentBanner record={record} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Owner record={record} personHref={personHref} />
        <Phone record={record} />
        <Vote record={record} actions={voteActions} />
      </div>

      <Flags record={record} voterHref={voterHref} reportHint={reportHint} />
      {evidence}
      <Timeline record={record} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Entries
          icon={Link2}
          title="تاریخچه‌ی لینک"
          sub="کپی، واتس‌اپ، خروجی پیامک (برای همه) و لینک جدید، با نام مدیر."
          rows={record.linkHistory}
          empty="هنوز کاری با لینک نشده است."
        />
        <Entries
          icon={ShieldAlert}
          title="ارجاع و بازرسی"
          sub="ارجاع‌ها، باز کردن و بررسی شواهد، ابطال و لغو ابطال."
          rows={record.reviews}
          empty="موردی نیست."
        />
      </div>
      <Related record={record} voterHref={voterHref} />
    </div>
  );
}
