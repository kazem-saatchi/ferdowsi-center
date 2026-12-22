import { toPersianDigits } from "@/utils/formatNumber";
import React, { useState } from "react";
import { PageBody, PageFooter } from "@/components/layout/Page";
import { Label } from "../ui/label";
import { Switch } from "../ui/switch";
import { CustomSelect } from "../CustomSelect";
import { Input } from "../ui/input";
import JalaliDayCalendar from "../calendar/JalaliDayCalendar";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { parseOrThrow } from "@/lib/validation";
import { labels } from "@/utils/label";
import { hasMonthlyBucket } from "@/utils/dashboardStats";
import { shopOptionLabel } from "@/utils/shopType";
import UploadImage from "../upload-file/UploadImage";
import { useStore } from "@/store/store";
import { useShallow } from "zustand/react/shallow";
import { AddPaymentByInfoData, addPaymentByInfoSchema, PaymentType } from "@/schema/paymentSchema";
import { formatNumberFromString } from "@/utils/formatNumber";
import { useAddPaymentByShop } from "@/tanstack/mutation/paymentMutation";
import { toast } from "sonner";



function AddPaymentForm() {
  //---------- States For Form ----------//
  const [selectedShopId, setSelectedShopId] = useState("");
  const [selectedPersonId, setSelectedPersonId] = useState("");
  const [paymentDate, setPaymentDate] = useState<Date | null>(null);
  const [amount, setAmount] = useState("");
  const [amountPersian, setAmountPersian] = useState("");
  const [description, setDescription] = useState("");
  const [receiptImageUrl, setReceiptImageUrl] = useState("");
  const [proprietor, setProprietor] = useState<boolean>(false);
  const [type, setType] = useState<PaymentType>("CASH");
  const [uploadPage, setUploadPage] = useState<boolean>(false);

  //---------- State For Shop and Person ----------//
  const { shopsAll, personsAll } = useStore(
    useShallow((state) => ({
      shopsAll: state.shopsAll,
      personsAll: state.personsAll,
    }))
  );

  //---------- Utils For Displaying ----------//
  const shopOptions =
    shopsAll?.map((shop) => ({
      id: shop.id,
      label: shopOptionLabel(shop),
    })) || [];

  const personOptions =
    personsAll?.map((person) => ({
      id: person.id,
      label: `${person.firstName} ${person.lastName} (${toPersianDigits(person.IdNumber)})`,
    })) || [];

  const handleChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = event.target;
    const { formattedPersianNumber, formattedNumber } =
      formatNumberFromString(value);

    setAmountPersian(formattedPersianNumber);
    setAmount(formattedNumber);
  };

  //---------- End of Utils For Displaying ----------//

  //---------- Mutation Function ----------//

  const addPaymentMutation = useAddPaymentByShop();

  const { isPending } = addPaymentMutation; // For Disabling Button

  //---------- Function For Submiting Payment ----------//
  // پارکینگ, تابلو and انبار have no monthly list: lock the switch to مالکانه
  // rather than let the server refuse the default.
  const selectedShop = shopsAll?.find((shop) => shop.id === selectedShopId);
  const monthlyLocked = !!selectedShop && !hasMonthlyBucket(selectedShop.type);
  const effectiveProprietor = monthlyLocked || proprietor;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedShopId || !selectedPersonId || !paymentDate || !amount) {
      toast.error(labels.selectRequiredFieldsPayment);
      return;
    }
    try {
      const paymentData: AddPaymentByInfoData = {
        shopId: selectedShopId,
        personId: selectedPersonId,
        date: paymentDate,
        amount: parseInt(amount, 10),
        description,
        receiptImageUrl,
        proprietor: effectiveProprietor,
        type,
      };

      const validatedData = parseOrThrow(addPaymentByInfoSchema, paymentData);

      if (type !== "CASH" && type !== "OTHER" && receiptImageUrl === "") {
        toast.error(labels.receiptRequired);
      } else {
        const result = await addPaymentMutation.mutateAsync(validatedData);

        // The mutation hook toasts the server's own success or error message.
        if (result.success) {
          // Reset form after successful submission. The receipt must go too,
          // or the next payment silently reuses this one's image.
          setSelectedShopId("");
          setSelectedPersonId("");
          setPaymentDate(null);
          setAmount("");
          setAmountPersian("");
          setType("CASH");
          setDescription("");
          setProprietor(false);
          setReceiptImageUrl("");
          setUploadPage(false);
        }
      }
    } catch (error) {
      console.error("Error adding payment:", error);
      if (error instanceof Error) {
        toast.error(error.message);
      } else {
        toast.error(labels.paymentAddedError);
      }
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      <PageBody className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="shop">{labels.selectUnit}</Label>
          <CustomSelect id="shop"
            options={shopOptions}
            value={selectedShopId}
            onChange={setSelectedShopId}
            label={labels.unit}
          />
        </div>
        {selectedShopId !== "" && shopsAll && (
          <>
            <div className="space-y-2">
              <Label htmlFor="owner">{labels.ownerName}</Label>
              <Input
                id="owner"
                type="text"
                value={
                  shopsAll.find((shop) => shop.id === selectedShopId)?.ownerName
                }
                disabled
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="renter">{labels.renterName}</Label>
              <Input
                id="renter"
                type="text"
                value={
                  shopsAll.find((shop) => shop.id === selectedShopId)
                    ?.renterName || ""
                }
                disabled
              />
            </div>
          </>
        )}
        <div className="space-y-2">
          <Label htmlFor="person">{labels.payingPerson}</Label>
          <CustomSelect id="person"
            options={personOptions}
            value={selectedPersonId}
            onChange={setSelectedPersonId}
            label={labels.person}
          />
        </div>
        {selectedShopId !== "" &&
          selectedPersonId !== "" &&
          shopsAll?.find((shop) => shop.id === selectedShopId)?.ownerId !==
            selectedPersonId &&
          shopsAll?.find((shop) => shop.id === selectedShopId)?.renterId !==
            selectedPersonId && (
            <p className="text-red-400">{labels.personNotOwnerOrRenter}</p>
          )}
        <JalaliDayCalendar
          date={paymentDate}
          setDate={setPaymentDate}
          title={labels.paymentDate}
        />
        <div className="space-y-2">
          <Label htmlFor="amount">{labels.amountInRials}</Label>
          <Input
            id="amount"
            type="text"
            value={amountPersian}
            onChange={handleChange}
            required
          />
        </div>
        <div className="flex flex-row gap-2 items-center">
          <Label htmlFor="proprietor">{labels.chargeType}</Label>
          <Switch
            id="proprietor"
            checked={effectiveProprietor}
            onCheckedChange={setProprietor}
            disabled={monthlyLocked}
          />
          <span className="text-sm">
            {effectiveProprietor ? labels.proprietorCharge : labels.monthlyCharge}
          </span>
        </div>
        <div className="space-y-2">
          <Label htmlFor="description">{labels.description}</Label>
          <Textarea
            id="description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="type">{labels.paymentMethod}</Label>
          <Select
            value={type}
            onValueChange={(value) => setType(value as PaymentType)}
          >
            <SelectTrigger className="w-full sm:w-[180px]">
              <SelectValue placeholder={labels.paymentMethod} />
            </SelectTrigger>
            <SelectContent dir="rtl">
              <SelectItem value="CASH">{labels.cash}</SelectItem>
              <SelectItem value="CHEQUE">{labels.cheque}</SelectItem>
              <SelectItem value="POS_MACHINE">{labels.posDevice}</SelectItem>
              <SelectItem value="BANK_TRANSFER">
                {labels.bankTransfer}
              </SelectItem>
              <SelectItem value="OTHER">{labels.otherMethods}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {["BANK_TRANSFER", "CHEQUE", "POS_MACHINE"].includes(type) && (
          <Button
            variant="secondary"
            type="button"
            onClick={() => setUploadPage((prev) => !prev)}
          >
            {labels.uploadReceiptImage}
          </Button>
        )}
        {uploadPage && (
          <UploadImage
            setUploadPage={setUploadPage}
            setImageUrl={setReceiptImageUrl}
            folderName="payment-image"
          />
        )}
      </PageBody>
      <PageFooter>
        <Button
          type="submit"
          className="w-full"
          disabled={
            isPending ||
            !selectedShopId ||
            !selectedPersonId ||
            !paymentDate ||
            !amount
          }
        >
          {isPending ? labels.submitting : labels.submit}
        </Button>
      </PageFooter>
    </form>
  );
}

export default AddPaymentForm;
