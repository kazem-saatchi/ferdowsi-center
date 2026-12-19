import type { ShopType } from "@prisma/client";
import { labels } from "./label";

/** The Persian name of each unit type, in one place: the dashboard, the person
 *  balance page and its report all print the same word for a type. */
export const SHOP_TYPE_LABELS: Record<ShopType, string> = {
  STORE: labels.store,
  OFFICE: labels.office,
  KIOSK: labels.kiosk,
  PARKING: labels.parking,
  BOARD: labels.board,
  STORAGE: labels.storage,
};

export const shopTypeLabel = (type: ShopType): string =>
  SHOP_TYPE_LABELS[type] ?? type;

/** Units the building management rents out. On these a `proprietor` charge or
 *  payment is rent owed by the occupant, not a مالکانه levy on the owner, and
 *  the rent run bills only the spans a renter holds. */
export const RENTABLE_SHOP_TYPES: readonly ShopType[] = [
  "KIOSK",
  "PARKING",
  "BOARD",
  "STORAGE",
];

/** Rented-out units that carry no monthly charge at all — rent is their only
 *  bill. A kiosk pays a monthly charge as well. */
export const RENT_ONLY_SHOP_TYPES: readonly ShopType[] = [
  "PARKING",
  "BOARD",
  "STORAGE",
];

export const isRentableShopType = (type?: ShopType | null): boolean =>
  !!type && RENTABLE_SHOP_TYPES.includes(type);

export const isRentOnlyShopType = (type?: ShopType | null): boolean =>
  !!type && RENT_ONLY_SHOP_TYPES.includes(type);

/** How a unit reads in a unit picker. Digits stay Latin so typing "101" in
 *  the picker's search still finds it. */
export const shopOptionLabel = (shop: {
  plaque: number | string;
  floor: number | string | null;
}): string => `${labels.unit} ${shop.plaque} (${labels.floorNumber} ${shop.floor ?? "-"})`;
