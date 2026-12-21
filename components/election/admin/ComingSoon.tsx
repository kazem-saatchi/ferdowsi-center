import { Clock } from "lucide-react";

/** A tab whose ticket is still to come. */
export default function ComingSoon({ what }: { what: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-12 text-center text-muted-foreground">
      <Clock className="h-8 w-8" />
      <p className="font-semibold">به‌زودی</p>
      <p className="text-sm">{what}</p>
    </div>
  );
}
