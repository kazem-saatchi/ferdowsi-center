"use client"

import { useEffect, useRef, useState } from "react"
import { useCreateAnnualChargeReference } from "@/tanstack/mutation/chargeMutation"
import { useReferenceInputs } from "@/tanstack/query/chargeQuery"
import { Button } from "@/components/ui/button"
import NumericInput from "@/components/NumericInput"
import { Label } from "@/components/ui/label"
import {
  Page,
  PageHeader,
  PageTitle,
  PageDescription,
  PageBody,
  PageFooter,
} from "@/components/layout/Page"
import { toast } from "sonner"
import { useConfirm } from "@/components/ConfirmDialog"
import { ShopAnnualChargeReferenceSchema } from "@/schema/chargeSchema"
import { parseOrThrow } from "@/lib/validation"
import { labels } from "@/utils/label"

export default function GenerateShopAnnualChargeReferencePage() {
  const [formData, setFormData] = useState({
    storeMetric: "",
    officeMetric: "",
  })

  const createChargeReferenceMutation = useCreateAnnualChargeReference()

  // Start from the values the current annual references were built from.
  // Never over what was typed.
  const { data: current } = useReferenceInputs()
  const touched = useRef(false)
  useEffect(() => {
    if (!current || touched.current) return
    const text = (value: number | null) => (value === null ? "" : String(value))
    setFormData({
      storeMetric: text(current.annual.storeMetric),
      officeMetric: text(current.annual.officeMetric),
    })
  }, [current])
  const prefilled =
    !!current &&
    (current.annual.storeMetric !== null || current.annual.officeMetric !== null)

  const setField = (name: keyof typeof formData, value: string) => {
    touched.current = true
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const { confirm, dialog } = useConfirm()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const ok = await confirm({
      title: "مرجع شارژ دوباره ساخته شود؟",
      description: "مرجع شارژ فعلی همه واحدها حذف و با این مقادیر جایگزین می‌شود.",
    })
    if (!ok) return
    try {
      const validatedData = parseOrThrow(ShopAnnualChargeReferenceSchema, {
        storeMetric: Number(formData.storeMetric),
        officeMetric: Number(formData.officeMetric),
      })

      // The mutation hook toasts the server's own success or error message.
      // The form keeps its values: they are now the current references'.
      await createChargeReferenceMutation.mutateAsync(validatedData)
    } catch (error) {
      console.error("Error generating shop charge reference:", error)
      if (error instanceof Error) {
        toast.error(error.message)
      } else {
        toast.error(labels.generalErrorMessage)
      }
    }
  }

  return (
    <Page width="form">
      <div>
        <PageHeader>
          <PageTitle>{labels.generateShopsAnnualChargeReference}</PageTitle>
          {prefilled && (
            <PageDescription>{labels.referenceFormPrefilled}</PageDescription>
          )}
        </PageHeader>
        <form onSubmit={handleSubmit}>
          <PageBody className="space-y-4">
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
              <Label htmlFor="officeMetric">{labels.officeMetricValue}</Label>
              <NumericInput
                id="officeMetric"
                name="officeMetric"
                value={formData.officeMetric}
                onChange={(value) => setField("officeMetric", value)}
                required
              />
            </div>
          </PageBody>
          <PageFooter>
            <Button type="submit" className="w-full" disabled={createChargeReferenceMutation.isPending}>
              {createChargeReferenceMutation.isPending ? labels.generating : labels.generateChargeReference}
            </Button>
          </PageFooter>
        </form>
      </div>
      {dialog}
    </Page>
  )
}

