"use client";

import { useState } from "react";
import { Download, FileKey2, KeyRound, Printer, ShieldAlert, Smartphone } from "lucide-react";
import { toast } from "sonner";
import type { InspectorElectionView } from "@/server/elections/queries";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ConfirmDialog";
import { generateInspectorKeyPair } from "@/lib/election/sealOpen";
import {
  InspectorKeyFile,
  KEY_FILE_TYPE,
  KEY_FILE_VERSION,
  keyFileName,
} from "@/lib/election/keyFile";
import { useSetInspectorKey } from "@/tanstack/mutation/electionMutation";
import { formatTehranDateTime } from "@/utils/localeDate";
import { downloadKeyFile, printKeyFile } from "./keyFileActions";

interface Made {
  file: InspectorKeyFile;
  fileName: string;
}

/** ELEC-04: "ساخت کلید". The key pair is made here, in the inspector's own
 *  browser. Only the public half is sent; the private half is downloaded as
 *  a file and kept in this page's memory for "download again" and printing,
 *  and is gone when the page closes. */
export default function KeySetup({ election }: { election: InspectorElectionView }) {
  const setKey = useSetInspectorKey();
  const { confirm, dialog } = useConfirm();
  const [made, setMade] = useState<Made | null>(null);
  const [working, setWorking] = useState(false);
  const keySetAt = made ? new Date(made.file.createdAt) : election.me.keySetAt;

  const generate = async () => {
    if (keySetAt) {
      const ok = await confirm({
        title: "ساخت کلید تازه",
        description:
          "کلید فعلی از کار می‌افتد و فایل قبلی دیگر به کاری نمی‌آید. فقط پیش از شروع انتخابات ممکن است.",
        confirmLabel: "ساخت کلید تازه",
        destructive: true,
      });
      if (!ok) return;
    }
    setWorking(true);
    try {
      const pair = await generateInspectorKeyPair();
      const response = await setKey.mutateAsync({
        electionId: election.id,
        publicKeyJwk: pair.publicKeyJwk,
      });
      if (!response.success || !response.data) return; // the hook showed why
      const file: InspectorKeyFile = {
        type: KEY_FILE_TYPE,
        version: KEY_FILE_VERSION,
        electionId: election.id,
        electionTitle: election.title,
        inspectorId: election.me.inspectorId,
        inspectorName: election.me.personName,
        createdAt: new Date(response.data.keySetAt).toISOString(),
        publicKeyJwk: pair.publicKeyJwk,
        privateKeyJwk: pair.privateKeyJwk,
      };
      const fileName = keyFileName(election.title, election.me.personName);
      downloadKeyFile(file, fileName);
      setMade({ file, fileName });
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setWorking(false);
    }
  };

  const print = () => {
    if (made && !printKeyFile(made.file, made.fileName)) {
      toast.error("مرورگر اجازه‌ی باز کردن برگه‌ی چاپ را نداد.");
    }
  };

  return (
    <div className="space-y-3 rounded-lg border p-4 text-sm">
      <h2 className="flex items-center gap-2 font-semibold">
        <KeyRound className="h-4 w-4 text-primary" /> کلید بازرس شما
      </h2>

      {made ? (
        <div className="space-y-3">
          <div className="space-y-1.5 rounded-md border bg-card p-3">
            <p className="flex items-start gap-2 break-words font-medium [overflow-wrap:anywhere]">
              <FileKey2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> {made.fileName}
            </p>
            <p className="text-xs text-muted-foreground">
              ساخته‌شده {formatTehranDateTime(made.file.createdAt)} · دانلود شد · نیمه‌ی عمومی روی
              سرور ذخیره شد
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={print}>
                <Printer className="me-1 h-4 w-4" /> چاپ برگه‌ی کلید
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => downloadKeyFile(made.file, made.fileName)}
              >
                <Download className="me-1 h-4 w-4" /> دانلود دوباره
              </Button>
            </div>
          </div>
          <p className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 leading-6 text-red-800">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              این فایل (یا برگه‌ی چاپی) را امن نگه دارید. <b>بدون آن</b> نمی‌توانید شواهد هویت را
              باز کنید یا رأیی را باطل کنید. <b>هر کس آن را داشته باشد</b> شواهد هویت را می‌بیند.
              «دانلود دوباره» فقط تا وقتی این صفحه باز است کار می‌کند.
            </span>
          </p>
        </div>
      ) : keySetAt ? (
        <p className="rounded-md bg-emerald-50 p-3 text-emerald-900">
          کلید شما در {formatTehranDateTime(keySetAt)} ساخته شده است. فایل آن نزد خود شماست؛ سرور
          فقط نیمه‌ی عمومی را دارد و نمی‌تواند فایل را دوباره بسازد.
        </p>
      ) : (
        <div className="space-y-3">
          <p className="leading-7">
            کلید در همین مرورگر ساخته می‌شود. نیمه‌ی عمومی آن به سرور می‌رود و هر رأی و شواهد هویتش
            با آن مهر و موم می‌شود. نیمه‌ی خصوصی فقط به‌صورت یک فایل نزد شما می‌ماند؛ هیچ مدیری آن
            را ندارد.
          </p>
          <p className="flex items-start gap-2 rounded-md bg-accent p-3">
            <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>این کار را روی دستگاه خودتان بکنید، نه رایانه‌ی دفتر مجتمع.</span>
          </p>
        </div>
      )}

      {keySetAt ? (
        <button
          type="button"
          disabled={working}
          onClick={generate}
          className="text-xs text-muted-foreground underline disabled:opacity-50"
        >
          ساخت کلید تازه (کلید فعلی از کار می‌افتد؛ فقط پیش از شروع ممکن است)
        </button>
      ) : (
        <Button className="h-11 w-full sm:w-auto" disabled={working} onClick={generate}>
          <KeyRound className="me-1 h-4 w-4" /> {working ? "در حال ساخت…" : "ساخت کلید"}
        </Button>
      )}
      {dialog}
    </div>
  );
}
