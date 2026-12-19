"use client";
import { toPersianDigits } from "@/utils/formatNumber";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Page,
  PageSection,
  PageHeader,
  PageTitle,
  PageBody,
  PageFooter,
} from "@/components/layout/Page";
import { useFindAllShops } from "@/tanstack/query/shopQuery";
import { useUpateShopInfo } from "@/tanstack/mutation/shopMutation";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import type { Shop, ShopType } from "@prisma/client";
import { useStore } from "@/store/store";
import { useShallow } from "zustand/react/shallow";
import { CustomSelect } from "@/components/CustomSelect";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { labels } from "@/utils/label";
import { SHOP_TYPE_LABELS } from "@/utils/shopType";
import BankCardOTPForm from "@/components/shop/BankCardOTPForm";
import { cn } from "@/lib/utils";
import JalaliDayCalendar from "@/components/calendar/JalaliDayCalendar";
import NumericInput from "@/components/NumericInput";

export default function EditShopPage() {
  const [selectedShopId, setSelectedShopId] = useState<string | null>(null);
  const [selectedShop, setSelectedShop] = useState<Shop | null>(null);
  const [rentDate, setRentDate] = useState<Date | null>(null);

  const { data, error, isError, isLoading, refetch } = useFindAllShops();

  const { shopsAll, setshopsAll } = useStore(
    useShallow((state) => ({
      shopsAll: state.shopsAll,
      setshopsAll: state.setshopsAll,
    }))
  );
  const updateShopMutation = useUpateShopInfo();

  const [formData, setFormData] = useState<{
    plaque: string;
    area: string;
    floor: string;
    bankCardMonthly: string;
    bankCardYearly: string;
    type: ShopType;
    rentAmount: number | null;
    chargeAmount: number | null;
  }>({
    plaque: "",
    area: "",
    floor: "",
    bankCardMonthly: "",
    bankCardYearly: "",
    type: "STORE",
    rentAmount: null,
    chargeAmount: null,
  });

  useEffect(() => {
    if (data?.data?.shops) {
      setshopsAll(data.data.shops);
    }
  }, [data, setshopsAll]);

  useEffect(() => {
    if (shopsAll && selectedShopId) {
      const selected = shopsAll.find((shop) => shop.id === selectedShopId);
      if (selected) {
        setSelectedShop(selected);
        setFormData({
          plaque: selected.plaque.toString(),
          area: selected.area.toString(),
          floor: selected.floor.toString(),
          bankCardMonthly: selected.bankCardMonthly,
          bankCardYearly: selected.bankCardYearly,
          type: selected.type,
          rentAmount: selected.RentAmount,
          chargeAmount: selected.ChargeAmount,
        });
      }
    } else {
      setSelectedShop(null);
      setFormData({
        plaque: "",
        area: "",
        floor: "",
        bankCardMonthly: "",
        bankCardYearly: "",
        type: "STORE",
        rentAmount: null,
        chargeAmount: null,
      });
    }
  }, [selectedShopId, shopsAll]);

  const handleChangeOTP = ({
    value,
    name,
  }: {
    value: string;
    name: string;
  }) => {
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShopId) {
      toast.error(labels.pleaseSelectShop);
      return;
    }
    try {
      // The mutation hook toasts the server's own success or error message.
      await updateShopMutation.mutateAsync({
        id: selectedShopId,
        plaque: Number.parseInt(formData.plaque),
        area: Number.parseFloat(formData.area),
        floor: Number.parseInt(formData.floor),
        type: formData.type as ShopType,
        bankCardMonthly: formData.bankCardMonthly,
        bankCardYearly: formData.bankCardYearly,
        rentAmount: formData.rentAmount ?? undefined,
        chargeAmount: formData.chargeAmount ?? undefined,
        rentDate: rentDate?.toISOString() || undefined,
      });
    } catch (error) {
      console.error("Error updating shop:", error);
    }
  };

  if (isLoading) return <LoadingComponent text={labels.loadingData} />;

  if (isError)
    return (
      <ErrorComponent
        error={error as Error}
        message={data?.message || labels.errorOccurred}
        retry={refetch}
      />
    );

  const shopOptions =
    shopsAll?.map((shop) => ({
      id: shop.id,
      label: `${labels.unit} ${toPersianDigits(shop.plaque)} (${labels.floorNumber} ${toPersianDigits(shop.floor)})`,
    })) || [];

  return (
    <Page>
      {/* Lookup first, full width like the other lookup pages; the form
          below keeps form width. */}
      <PageHeader>
        <PageTitle>{labels.editShopInfo}</PageTitle>
      </PageHeader>
      <PageBody className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="shop">{labels.selectShop}</Label>
          <CustomSelect
            id="shop"
            options={shopOptions}
            value={selectedShopId || ""}
            onChange={(value) => setSelectedShopId(value)}
            label={labels.selectShop}
          />
        </div>
        {!selectedShop && (
          <p className="text-sm text-muted-foreground">
            {labels.pleaseSelectShopForEdit}
          </p>
        )}
      </PageBody>
      {selectedShop && (
        <PageSection width="form">
          <PageHeader>
            <PageTitle>{labels.shopDetails}</PageTitle>
          </PageHeader>
          <form onSubmit={handleSubmit}>
            <PageBody className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="plaque">{labels.plaqueNumber}</Label>
                <NumericInput
                  id="plaque"
                  grouping={false}
                  name="plaque"
                  value={formData.plaque}
                  onChange={(value) =>
                    setFormData((prev) => ({ ...prev, plaque: value }))
                  }
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="area">{labels.areaM2}</Label>
                <NumericInput
                  id="area"
                  name="area"
                  value={formData.area}
                  onChange={(value) =>
                    setFormData((prev) => ({ ...prev, area: value }))
                  }
                  allowDecimal
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="floor">{labels.floorNumber}</Label>
                <NumericInput
                  id="floor"
                  grouping={false}
                  name="floor"
                  value={formData.floor}
                  onChange={(value) =>
                    setFormData((prev) => ({ ...prev, floor: value }))
                  }
                  allowNegative
                  required
                />
              </div>
              <div className="space-y-2 ">
                <Label htmlFor="bankCardMonthly">
                  {labels.bankCardMonthly}
                </Label>
                <BankCardOTPForm
                  title="bankCardMonthly"
                  value={formData.bankCardMonthly}
                  handleChange={handleChangeOTP}
                />
              </div>
              <div className="space-y-2 ">
                <Label htmlFor="bankCardYearly">{labels.bankCardYearly}</Label>
                <BankCardOTPForm
                  title="bankCardYearly"
                  value={formData.bankCardYearly}
                  handleChange={handleChangeOTP}
                />
              </div>
              <div className="space-y-2 max-w-72">
                <Label htmlFor="type">{labels.storeOrOffice}</Label>
                <Select
                  dir="rtl"
                  value={formData.type}
                  onValueChange={(value: ShopType) =>
                    setFormData((prev) => ({
                      ...prev,
                      type: value,
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="انتخاب نوع مغازه" />
                  </SelectTrigger>
                  <SelectContent>
                    {/* Same list and words as the add-unit form, so a new
                        type shows up here without another edit. */}
                    {(Object.keys(SHOP_TYPE_LABELS) as ShopType[]).map(
                      (type) => (
                        <SelectItem key={type} value={type}>
                          {SHOP_TYPE_LABELS[type]}
                        </SelectItem>
                      )
                    )}
                  </SelectContent>
                </Select>
              </div>

              <div
                className={cn(
                  "flex flex-col w-full border-2 rounded-md",
                  "p-4 gap-4"
                )}
              >
                <div className="flex flex-col md:flex-row items-center justify-start gap-4">
                  <NumericInput
                    value={formData.rentAmount?.toString() || ""}
                    onChange={(value) =>
                      setFormData((prev) => ({
                        ...prev,
                        rentAmount: Number(value),
                      }))
                    }
                    label="مبلغ اجاره"
                    disabled={
                      formData.type === "STORE" || formData.type === "OFFICE"
                    }
                  />

                  <NumericInput
                    value={formData.chargeAmount?.toString() || ""}
                    onChange={(value) =>
                      setFormData((prev) => ({
                        ...prev,
                        chargeAmount: Number(value),
                      }))
                    }
                    label="مبلغ شارژ"
                    disabled={
                      formData.type === "STORE" || formData.type === "OFFICE"
                    }
                  />

                  <div className="space-y-2">
                    <JalaliDayCalendar
                      title="تاریخ قرارداد"
                      date={rentDate || new Date()}
                      setDate={(date) => setRentDate(date as Date)}
                    />
                  </div>
                </div>
                {formData.type === "STORE" || formData.type === "OFFICE" ? (
                  <span className="text-sm text-muted-foreground">
                    مبلغ اجاره و شارژ ماهانه برای فروشگاه و دفتر نیست
                  </span>
                ) : null}
              </div>

              <div className="space-y-2">
                <Label>مالک</Label>
                <Input value={selectedShop.ownerName} disabled />
              </div>
              <div className="space-y-2">
                <Label>مستأجر</Label>
                <Input value={selectedShop.renterName || "ندارد"} disabled />
              </div>
            </PageBody>
            <PageFooter>
              <Button
                type="submit"
                className="w-full"
                disabled={updateShopMutation.isPending}
              >
                {updateShopMutation.isPending
                  ? labels.updatingShopInfo
                  : labels.updateShopInfo}
              </Button>
            </PageFooter>
          </form>
        </PageSection>
      )}
    </Page>
  );
}
