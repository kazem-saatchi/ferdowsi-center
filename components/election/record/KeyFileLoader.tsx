"use client";

import { useRef, useState } from "react";
import { FileKey2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InspectorKeyFile, parseKeyFile } from "@/lib/election/keyFile";
import { keyFileProblem } from "@/lib/election/inspectorOpen";
import { cn } from "@/lib/utils";

const PROBLEM_TEXT = {
  OTHER_ELECTION: "این فایل کلید مال انتخابات دیگری است.",
  OTHER_INSPECTOR: "این فایل کلید بازرس دیگری است. فایل کلید خودتان را بارگذاری کنید.",
  NOT_A_KEY: "این فایل کلید بازرس نیست.",
} as const;

/** Reads the inspector's key file (ELEC-04) in the browser. The file is read
 *  with FileReader and kept only in the page's memory: it is never uploaded,
 *  and closing or leaving the page forgets it. (No QR scanner: the app has no
 *  QR library, so the printed sheet's text is saved back to a .json file.) */
export default function KeyFileLoader({
  electionId,
  inspectorId,
  inspectorName,
  onLoaded,
}: {
  electionId: string;
  inspectorId: string;
  inspectorName?: string;
  onLoaded: (file: InspectorKeyFile) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  const read = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    const parsed = parseKeyFile(await file.text());
    if (!parsed) {
      setProblem(PROBLEM_TEXT.NOT_A_KEY);
      return;
    }
    const wrong = keyFileProblem(parsed, electionId, inspectorId);
    if (wrong) {
      setProblem(PROBLEM_TEXT[wrong]);
      return;
    }
    onLoaded(parsed);
  };

  return (
    <div className="space-y-2">
      <p className="text-sm">
        فایل کلید خودتان{inspectorName ? ` (${inspectorName})` : ""} را بارگذاری کنید.
      </p>
      <div
        className={cn(
          "flex flex-col items-center gap-2 rounded-lg border-2 border-dashed p-5 text-center text-sm text-muted-foreground",
          over && "border-primary bg-primary/5"
        )}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void read(e.dataTransfer.files?.[0]);
        }}
      >
        <FileKey2 className="h-6 w-6" />
        <span>فایل ‎.json‎ را اینجا رها کنید یا</span>
        <Button type="button" variant="outline" size="sm" onClick={() => input.current?.click()}>
          انتخاب فایل کلید
        </Button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            void read(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {problem && <p className="text-sm text-destructive">{problem}</p>}
      <p className="text-xs text-muted-foreground">
        کلید و آنچه با آن باز می‌شود فقط در حافظه‌ی همین مرورگر می‌ماند و به سرور فرستاده نمی‌شود. با
        بستن یا ترک این صفحه پاک می‌شود.
      </p>
    </div>
  );
}
