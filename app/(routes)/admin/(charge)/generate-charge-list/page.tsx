"use client";

import { useEffect, useRef, useState } from "react";
import { useCreateChargeReference } from "@/tanstack/mutation/chargeMutation";
import { useReferenceInputs } from "@/tanstack/query/chargeQuery";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Page,
  PageHeader,
  PageTitle,
  PageDescription,
  PageBody,
  PageFooter,
} from "@/components/layout/Page";
import { toast } from "sonner";
import { useConfirm } from "@/components/ConfirmDialog";
import { ShopChargeReferenceSchema } from "@/schema/chargeSchema";
import { parseOrThrow } from "@/lib/validation";
import { labels } from "@/utils/label";
import { AlertCircle } from "lucide-react";
import NumericInput from "@/components/NumericInput";

export default function GenerateShopChargeReferencePage() {
  const [formData, setFormData] = useState({
    storeConst: "",
    storeMetric: "",
    officeConst: "",
    officeMetric: "",
    savingPercent: "0",
  });

  const createChargeReferenceMutation = useCreateChargeReference();

  // Start from the values the current references were built from, so adding
  // one unit does not mean retyping every amount. Never over what was typed.
  const { data: current } = useReferenceInputs();
  const touched = useRef(false);
  useEffect(() => {
    if (!current || touched.current) return;
    const m = current.monthly;
    const text = (value: number | null) => (value === null ? "" : String(value));
    const anyKnown = [m.storeConst, m.storeMetric, m.officeConst, m.officeMetric].some(
      (value) => value !== null
    );
    setFormData({
      storeConst: text(m.storeConst),
      storeMetric: text(m.storeMetric),
      officeConst: text(m.officeConst),
      officeMetric: text(m.officeMetric),
      // No references yet: 0 as before. References whose totals cannot pin a
      // percent down: blank, for the admin to decide.
      savingPercent: anyKnown ? text(m.savingPercent) : "0",
    });
  }, [current]);
  const prefilled =
    !!current &&
    [current.monthly.storeConst, current.monthly.officeConst].some((v) => v !== null);

  const setField = (name: keyof typeof formData, value: string) => {
    touched.current = true;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const { confirm, dialog } = useConfirm();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await confirm({
      title: "مرجع شارژ دوباره ساخته شود؟",
      description: "مرجع شارژ فعلی همه واحدها حذف و با این مقادیر جایگزین می‌شود.",
    });
    if (!ok) return;
    try {
      const validatedData = parseOrThrow(ShopChargeReferenceSchema, {
        storeConst: Number(formData.storeConst.replace(/,/g, "")),
        storeMetric: Number(formData.storeMetric.replace(/,/g, "")),
        officeConst: Number(formData.officeConst.replace(/,/g, "")),
        officeMetric: Number(formData.officeMetric.replace(/,/g, "")),
        savingPercent: Number(formData.savingPercent.replace(/,/g, "")),
      });

      // The mutation hook toasts the server's own success or error message.
      // The form keeps its values: they are now the current references'.
      await createChargeReferenceMutation.mutateAsync(validatedData);
    } catch (error) {
      console.error("Error generating shop charge reference:", error);
      if (error instanceof Error) {
        toast.error(error.message);
      } else {
        toast.error(labels.generalErrorMessage);
      }
    }
  };


  return (
    <Page width="form">
      <div>
        <PageHeader>
          <PageTitle>{labels.generateShopChargeReference}</PageTitle>
          <PageDescription className="pt-2 flex flex-row items-center justify-start gap-2">
            <AlertCircle className="h-4 w-4 text-yellow-300" />{" "}
            {labels.rialAllert}
          </PageDescription>
          {prefilled && (
            <PageDescription>{labels.referenceFormPrefilled}</PageDescription>
          )}
        </PageHeader>
        <form onSubmit={handleSubmit}>
          <PageBody className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="storeConst">{labels.shopConstantValue}</Label>
              <NumericInput
                id="storeConst"
                name="storeConst"
                value={formData.storeConst}
                onChange={(value) => setField("storeConst", value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="storeMetric">{labels.shopMetricValue}</Label>
              <NumericInput
                id="storeMetric"
                name="storeMetric"
                value={formData.storeMetric}
                onChange={(value) => setField("storeMetric", value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="officeConst">{labels.officeConstantValue}</Label>
              <NumericInput
                id="officeConst"
                name="officeConst"
                value={formData.officeConst}
                onChange={(value) => setField("officeConst", value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="officeMetric">{labels.officeMetricValue}</Label>

              <NumericInput
                id="officeMetric"
                name="officeMetric"
                value={formData.officeMetric}
                onChange={(value) => setField("officeMetric", value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="savingPercent">{labels.savingPercentValue}</Label>

              <NumericInput
                id="savingPercent"
                name="savingPercent"
                value={formData.savingPercent}
                onChange={(value) => setField("savingPercent", value)}
                allowDecimal
                required
              />
            </div>
          </PageBody>
          <PageFooter>
            <Button
              type="submit"
              className="w-full"
              disabled={createChargeReferenceMutation.isPending}
            >
              {createChargeReferenceMutation.isPending
                ? labels.generating
                : labels.generateChargeReference}
            </Button>
          </PageFooter>
        </form>
      </div>
      {dialog}
    </Page>
  );
}

