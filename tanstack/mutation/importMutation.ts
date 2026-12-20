import addBankDataFromFile from "@/app/api/actions/import/addBankData";
import addKioskAction from "@/app/api/actions/import/addKioskFromFile";
import addNetBankDataFromFile from "@/app/api/actions/import/addNetBankData";
import addPersonsShops from "@/app/api/actions/import/addPersonsShopsFromFile";
import addProprietorChargeFromFile from "@/app/api/actions/import/addProprietorChargeFromFile";
import type { AddKioskResponse, AddPersonsShopsResponse } from "@/server/imports/initialData";
import type { AddProprietorChargeResponse } from "@/server/imports/proprietorCharges";
import { BankTransactionData, NetBankTransactionData } from "@/components/upload-file/readFile";
import { AddKioskData, AddPersonsShopsData, AddProprietorChargeData } from "@/schema/importSchema";
import { ActionResponse } from "@/utils/handleServerAction";
import { AccountType } from "@prisma/client";
import { useMutation, useQueryClient } from "@tanstack/react-query";


//------------------IMPORT-EXPORT--------------------

// Add Persons and Shops from File
export function useAddPersonsShops() {
    const queryClient = useQueryClient();
  
    return useMutation<
      ActionResponse<AddPersonsShopsResponse>, // Type of the data returned by the mutationFn
      Error, // Type of error
      AddPersonsShopsData[] // Type of variables passed to mutate/mutateAsync
    >({
      mutationFn: async (data: AddPersonsShopsData[]) => {
        return await addPersonsShops(data);
      },
    });
  }
  
  // Add Kiosk from File
  export function useAddKiosks() {
    const queryClient = useQueryClient();
  
    return useMutation<
      ActionResponse<AddKioskResponse>, // Type of the data returned by the mutationFn
      Error, // Type of error
      AddKioskData[] // Type of variables passed to mutate/mutateAsync
    >({
      mutationFn: async (data: AddKioskData[]) => {
        return await addKioskAction(data);
      },
    });
  }
  
  // Add Proprietor Charge from File
  export function useAddProprietorCharge() {
    const queryClient = useQueryClient();

    return useMutation<
      ActionResponse<AddProprietorChargeResponse>,
      Error,
      { rows: AddProprietorChargeData[]; operationId?: string }
    >({
      mutationFn: async ({ rows, operationId }) => {
        return await addProprietorChargeFromFile(rows, operationId);
      },
    });
  }

  // Add Bank Data
  export function useAddBankDataFromFile() {
    const queryClient = useQueryClient();
    return useMutation({
      mutationFn: async (params: {
        accountType: AccountType;
        bankAccountNumber: string;
        data: BankTransactionData[];
      }) => {
        return await addBankDataFromFile(
          params.accountType,
          params.bankAccountNumber,
          params.data
        );
      },
    });
  }
  
  export function useAddNetBankDataFromFile() {
    const queryClient = useQueryClient();
    return useMutation({
      mutationFn: async (params: {
        accountType: AccountType;
        bankAccountNumber: string;
        data: NetBankTransactionData[];
      }) => {
        return await addNetBankDataFromFile(
          params.accountType,
          params.bankAccountNumber,
          params.data
        );
      },
    });
  }