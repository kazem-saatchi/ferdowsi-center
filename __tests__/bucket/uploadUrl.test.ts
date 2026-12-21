import { verifyToken } from "@/utils/auth";
import { errorMSG } from "@/utils/messages";

const getSignedUrlPromise = jest.fn();
const S3 = jest.fn((_opts: unknown) => ({ getSignedUrlPromise }));
jest.mock("aws-sdk", () => ({ S3: function (opts: unknown) { return S3(opts); } }));
jest.mock("@/utils/auth", () => ({ verifyToken: jest.fn() }));
jest.mock("crypto", () => ({ ...jest.requireActual("crypto"), randomUUID: () => "0f8b3c2e-uuid" }));

const ENV = {
  LIARA_ACCESS_KEY: "key", LIARA_SECRET_KEY: "secret", LIARA_BUCKET_NAME: "receipts", LIARA_ENDPOINT: "https://storage.example",
};
Object.assign(process.env, ENV);

type Generate = (fileType: string, folderName: string) => Promise<Record<string, unknown>>;
let generateUploadUrl: Generate;
beforeAll(async () => {
  generateUploadUrl = (await import("@/app/api/actions/bucket/GenerateUrl")).default as unknown as Generate;
});

const NOW = new Date("2026-12-21T08:00:00Z").getTime();

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(NOW);
  (verifyToken as jest.Mock).mockResolvedValue({ success: true, person: { id: "admin", role: "ADMIN" } });
  getSignedUrlPromise.mockResolvedValue("https://signed.example/put");
});
afterEach(() => jest.useRealTimers());

describe("a signed upload link", () => {
  it("is made for an admin, in the given folder, under a name the server picks", async () => {
    const result = await generateUploadUrl("image/png", "payment-image");

    expect(result).toEqual({
      success: true,
      uploadUrl: "https://signed.example/put",
      publicUrl: "https://storage.example/receipts/payment-image/0f8b3c2e-uuid.png",
      message: "آدرس بارگذاری ساخته شد.",
    });
    expect(S3).toHaveBeenCalledWith({
      accessKeyId: "key", secretAccessKey: "secret", endpoint: "https://storage.example", s3ForcePathStyle: true, signatureVersion: "v4",
    });
    expect(getSignedUrlPromise).toHaveBeenCalledWith("putObject", {
      Bucket: "receipts", Key: "payment-image/0f8b3c2e-uuid.png", ContentType: "image/png", ACL: "public-read", Expires: 3600,
    });
  });

  it("is refused without a session", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({ success: false });
    expect(await generateUploadUrl("image/png", "cost-image")).toEqual({ success: false, message: errorMSG.unauthorized });
  });

  it("is refused to a role that cannot write", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({ success: true, person: { id: "m", role: "MANAGER" } });
    expect(await generateUploadUrl("image/png", "cost-image")).toEqual({ success: false, message: errorMSG.noPermission });
  });

  it.each([["image/jpeg", "jpg"], ["image/jpg", "jpg"], ["image/png", "png"]])(
    "saves a %s with the .%s extension", async (type, extension) => {
      const result = await generateUploadUrl(type, "income-image");
      expect(result.publicUrl).toBe(`https://storage.example/receipts/income-image/0f8b3c2e-uuid.${extension}`);
    }
  );

  it.each([
    ["a file that is not a picture", "application/pdf", "cost-image"],
    ["a type named like an object property", "constructor", "cost-image"],
    ["a folder no form uses", "image/png", "other-image"],
    ["a folder climbing out", "image/png", ".."],
    ["a nested folder", "image/png", "cost-image/x"],
  ])("is refused for %s", async (_label, type, folder) => {
    expect(await generateUploadUrl(type, folder)).toEqual({ success: false, message: errorMSG.invalidInput });
    expect(getSignedUrlPromise).not.toHaveBeenCalled();
  });

  it("reports a signing failure", async () => {
    getSignedUrlPromise.mockRejectedValue(new Error("no bucket"));
    expect(await generateUploadUrl("image/jpeg", "cost-image")).toEqual({ success: false, message: "no bucket" });
  });
});
