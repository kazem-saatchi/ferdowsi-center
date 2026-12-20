// The one-time setup imports: units with their owners, renters and opening
// balances from the previous accounting system. Called by the actions in
// app/api/actions/import, which add the session and role check. Each call
// handles one chunk of the file.

import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { AddKioskData, AddPersonsShopsData } from "@/schema/importSchema";
import { hashPassword } from "@/utils/hashPassword";
import { Operation, Person, Prisma, Shop, ShopType } from "@prisma/client";

export interface InitialImportResult {
  message: string;
  addedShops: number;
  failedShops: number;
  processed: number;
}

export type AddPersonsShopsResponse = InitialImportResult;
export type AddKioskResponse = InitialImportResult;

/** Every imported unit's history starts here. */
const HISTORY_START = "2024-01-01T00:00:00.000Z";

const OPENING_BALANCE_DESCRIPTION =
  "این مبلغ از سیستم حسابداری قبلی وارد شده است.";

const chunkMessage = (added: number, failed: number, processed: number) =>
  `Chunk processed: ${added} added, ${failed} failed out of ${processed}.`;

const fullName = (person: Pick<Person, "firstName" | "lastName">) =>
  `${person.firstName} ${person.lastName}`;

/** The person with this national id, or a new one. Their first password is
 *  `phoneOne`, hashed. The fields are only built when a person is created. */
async function findOrCreatePerson(
  tx: Prisma.TransactionClient,
  IdNumber: string,
  newPerson: () => {
    firstName: string;
    lastName: string;
    phoneOne: string;
  },
): Promise<Person> {
  const existing = await tx.person.findUnique({ where: { IdNumber } });
  if (existing) return existing;

  const fields = newPerson();
  return tx.person.create({
    data: {
      IdNumber,
      ...fields,
      address: "",
      password: await hashPassword(fields.phoneOne),
    },
  });
}

/** A balance carried over from the previous system, as a charge dated today. */
function createOpeningBalance(
  tx: Prisma.TransactionClient,
  operation: Operation,
  shop: Shop,
  person: Person,
  charge: {
    amount: number;
    title: string;
    description: string;
    proprietor: boolean;
    date: string;
  },
) {
  return tx.charge.create({
    data: {
      ...charge,
      daysCount: 0,
      operationName: operation.title,
      operationId: operation.id,
      plaque: shop.plaque,
      shopId: shop.id,
      personId: person.id,
      personName: fullName(person),
    },
  });
}

/** Ownership by the owner, and occupancy by the renter — or, with none, the
 *  `vacant` state — both from HISTORY_START. */
function createStartingHistory(
  tx: Prisma.TransactionClient,
  shop: Shop,
  vacant: "ActiveByOwner" | "InActive",
) {
  const entries: Prisma.ShopHistoryCreateManyInput[] = [
    {
      shopId: shop.id,
      plaque: shop.plaque,
      personId: shop.ownerId,
      personName: shop.ownerName,
      type: "Ownership",
      startDate: HISTORY_START,
      shopType: shop.type,
    },
    {
      shopId: shop.id,
      plaque: shop.plaque,
      personId: shop.renterId || shop.ownerId,
      personName: shop.renterName || shop.ownerName,
      type: shop.renterId ? "ActiveByRenter" : vacant,
      startDate: HISTORY_START,
      shopType: shop.type,
    },
  ];
  return tx.shopHistory.createMany({ data: entries });
}

//------------------------------------------------------------------------------

/** Stores and offices with their owner, optional renter, and three opening
 *  balances: the owner's and the renter's monthly, and the owner's مالکانه. */
export async function importPersonsAndShops(
  data: AddPersonsShopsData[],
): Promise<AddPersonsShopsResponse> {
  let addedShops = 0;
  let failedShops = 0;

  const todayDate = new Date().toISOString();

  const operation = await db.operation.create({
    data: {
      date: todayDate,
      title: `ثبت اطلاعات اولیه از فایل - `,
    },
  });

  for (const row of data) {
    // The catch sits outside the transaction on purpose. Catching inside it
    // made the callback succeed, so Prisma committed whatever the row had
    // written before failing — a person created for a unit that never was.
    try {
      const outcome = await db.$transaction(
        async (prisma): Promise<"added" | "skipped"> => {
          // Read before the lookup, as it always was: a row with no owner
          // phone fails here even when the owner already exists.
          const ownerPhoneOne = row.ownerPhoneOne.toString();
          const owner = await findOrCreatePerson(
            prisma,
            row.ownerIdNumber.toString(),
            () => ({
              firstName: row.ownerFirstName.toString(),
              lastName: row.ownerLastName.toString(),
              phoneOne: ownerPhoneOne,
            }),
          );

          let renter: Person | null = null;
          if (row.renterIdNumber) {
            // Read before the lookup, as it always was: a renter row with no
            // phone fails here even when the renter already exists.
            const renterPhoneOne = row.renterPhoneOne.toString();
            renter = await findOrCreatePerson(
              prisma,
              row.renterIdNumber.toString(),
              () => ({
                firstName: row.renterFirstName.toString(),
                lastName: row.renterLastName.toString(),
                phoneOne: renterPhoneOne,
              }),
            );
          }

          const existingShop = await prisma.shop.findUnique({
            where: { plaque: +row.plaque },
          });

          if (existingShop) {
            return "skipped";
          }

          const newShop = await prisma.shop.create({
            data: {
              plaque: row.plaque,
              area: row.area,
              floor: row.floor,
              type: row.type as ShopType,
              ownerId: owner.id,
              renterId: renter ? renter.id : null,
              ownerName: fullName(owner),
              renterName: renter ? fullName(renter) : null,
              bankCardMonthly: row.bankCardMonthly,
              bankCardYearly: row.bankCardYearly,
            },
          });

          const opening = {
            date: todayDate,
            description: OPENING_BALANCE_DESCRIPTION,
          };

          await createOpeningBalance(prisma, operation, newShop, owner, {
            ...opening,
            amount: row.ownerBalance,
            title: "بدهی قبلی",
            proprietor: false,
          });

          if (renter) {
            await createOpeningBalance(prisma, operation, newShop, renter, {
              ...opening,
              amount: row.renterBalance,
              title: "بدهی قبلی",
              proprietor: false,
            });
          }

          await createOpeningBalance(prisma, operation, newShop, owner, {
            ...opening,
            amount: row.ownershipBalance,
            title: "بدهی قبلی مالکانه",
            proprietor: true,
          });

          await createStartingHistory(prisma, newShop, "ActiveByOwner");
          console.log(`shop ${newShop.plaque} added successfully`);
          return "added";
        },
        { timeout: 60_000 }, // Increases timeout to 60 seconds
      );
      if (outcome === "added") addedShops++;
      else failedShops++;
    } catch (error) {
      failedShops++;
      console.error("Failed to add plaque:", row.plaque, error);
    }
  }

  return {
    addedShops,
    failedShops,
    processed: data.length,
    message: chunkMessage(addedShops, failedShops, data.length),
  };
}

//------------------------------------------------------------------------------

/** The complex itself, which owns every kiosk. Its national id is a
 *  placeholder that anyone can guess, so the account is created with a random
 *  password nobody knows: it exists to own units, not to sign in. An admin can
 *  set a real password later if the complex ever needs to log in. */
const COMPLEX_OWNER = {
  IdNumber: "0000000000",
  firstName: "مجتمع فردوسی",
  lastName: "آبادگران",
  phoneOne: "0000000000",
};

/** Kiosks, parking, boards and storage, owned by the complex: an inactive unit
 *  on its own, or a rented one with its renter and two opening balances (rent
 *  and monthly). */
export async function importKiosks(
  data: AddKioskData[],
): Promise<AddKioskResponse> {
  let addedShops = 0;
  let failedShops = 0;

  const todayDate = new Date().toISOString();

  const operation = await db.operation.create({
    data: {
      date: todayDate,
      title: `ثبت اطلاعات اولیه غرفه ها از فایل - `,
    },
  });

  let owner = await db.person.findUnique({
    where: { IdNumber: COMPLEX_OWNER.IdNumber },
  });

  if (!owner) {
    owner = await db.person.create({
      data: {
        IdNumber: COMPLEX_OWNER.IdNumber,
        firstName: COMPLEX_OWNER.firstName,
        lastName: COMPLEX_OWNER.lastName,
        phoneOne: COMPLEX_OWNER.phoneOne,
        phoneTwo: null,
        address: "",
        password: await hashPassword(randomBytes(32).toString("hex")),
      },
    });
  }
  const complex = owner;

  for (const row of data) {
    // The catch sits outside the transaction on purpose. Catching inside it
    // made the callback succeed, so Prisma committed whatever the row had
    // written before failing — a person created for a unit that never was.
    try {
      const outcome = await db.$transaction(
        async (prisma): Promise<"added" | "skipped"> => {
          let newShop: Shop | null = await prisma.shop.findUnique({
            where: { plaque: +row.plaque },
          });

          console.log(row.plaque, row);

          if (newShop) {
            console.log(`Plaque ${row.plaque} already exists, skipping.`);
            return "skipped";
          }

          const unit = {
            plaque: row.plaque,
            area: row.area,
            floor: row.floor,
            type: row.type as ShopType,
            ownerId: complex.id,
            ownerName: fullName(complex),
            bankCardMonthly: row.bankCardMonthly || "",
            bankCardYearly: row.bankCardYearly || "",
            RentAmount: row.rentAmount || 0,
            ChargeAmount: row.chargeAmount || 0,
          };

          if (!row.isActive) {
            console.log("shop is inactive, creating shop");
            newShop = await prisma.shop.create({
              data: { ...unit, isActive: false },
            });
            console.log(`shop ${row.plaque} added successfully`);
          }

          let renter: Person | null = null;
          if (row.renterIdNumber) {
            renter = await prisma.person.findUnique({
              where: { IdNumber: row.renterIdNumber.toString() },
            });
          }

          if (renter) {
            console.log("renter found", renter);
          }

          if (row.renterPhoneOne && row.renterIdNumber) {
            const renterPhoneOne = row.renterPhoneOne.toString();
            if (!renter) {
              console.log("renter not found, creating renter");
              renter = await findOrCreatePerson(
                prisma,
                row.renterIdNumber.toString(),
                () => ({
                  firstName: row.renterFirstName?.toString() || "",
                  lastName: row.renterLastName?.toString() || "",
                  phoneOne: renterPhoneOne,
                }),
              );
            }

            newShop = await prisma.shop.create({
              data: {
                ...unit,
                renterId: renter.id,
                renterName: fullName(renter),
              },
            });

            const opening = {
              date: todayDate,
              title: "بدهی قبلی شارژ ماهانه",
            };

            await createOpeningBalance(prisma, operation, newShop, renter, {
              ...opening,
              amount: row.renterRentBalance || 0,
              description: "بدهی قبلی اجاره",
              proprietor: true,
            });

            await createOpeningBalance(prisma, operation, newShop, renter, {
              ...opening,
              amount: row.renterChargeBalance || 0,
              description: OPENING_BALANCE_DESCRIPTION,
              proprietor: false,
            });
          }

          if (!newShop) {
            console.log(`shop ${row.plaque} not found, skipping.`);
            return "skipped";
          }

          await createStartingHistory(prisma, newShop, "InActive");
          console.log(`shop ${newShop.plaque} added successfully`);
          return "added";
        },
        { timeout: 60_000 }, // Increases timeout to 60 seconds
      );
      if (outcome === "added") addedShops++;
      else failedShops++;
    } catch (error) {
      failedShops++;
      console.error("Failed to add plaque:", row.plaque, error);
    }
  }

  return {
    addedShops,
    failedShops,
    processed: data.length,
    message: chunkMessage(addedShops, failedShops, data.length),
  };
}
