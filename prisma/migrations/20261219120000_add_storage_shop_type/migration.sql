-- A storage space (انبار) the complex rents out. Billed like a parking space:
-- rent only, from RentAmount, to whoever rents it (see utils/shopType.ts).
--
-- Adding an enum value is safe while the previous app version is running: it
-- never meets the new value. Moving a unit onto it (e.g. plaque 2001) is NOT,
-- so that is a separate data step, run only after the new code is deployed.
ALTER TYPE "ShopType" ADD VALUE IF NOT EXISTS 'STORAGE';
