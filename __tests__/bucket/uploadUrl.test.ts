import { verifyToken } from "@/utils/auth";
import { errorMSG } from "@/utils/messages";

const getSignedUrlPromise = jest.fn();
const S3 = jest.fn((_opts: unknown) => ({ getSignedUrlPromise }));
jest.mock("aws-sdk", () => ({ S3: function (opts: unknown) { return S3(opts); } }));
jest.mock("@/utils/auth", () => ({ verifyToken: jest.fn() }));

const ENV = {
  LIARA_ACCESS_KEY: "key", LIARA_SECRET_KEY: "secret", LIARA_BUCKET_NAME: "receipts", LIARA_ENDPOINT: "https://storage.example",
};
Object.assign(process.env, ENV);

type Generate = (id: string, fileType: string, folderName: string) => Promise<Record<string, unknown>>;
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
  it("is made for an admin, in the given folder, public, for an hour", async () => {
    const result = await generateUploadUrl("shop-1", "image/png", "payment-image");

    expect(result).toEqual({
      success: true,
      uploadUrl: "https://signed.example/put",
      publicUrl: `https://storage.example/receipts/payment-image/shop-1t${NOW}`,
      message: "آدرس بارگذاری ساخته شد.",
    });
    expect(S3).toHaveBeenCalledWith({
      accessKeyId: "key", secretAccessKey: "secret", endpoint: "https://storage.example", s3ForcePathStyle: true, signatureVersion: "v4",
    });
    expect(getSignedUrlPromise).toHaveBeenCalledWith("putObject", {
      Bucket: "receipts", Key: `payment-image/shop-1t${NOW}`, ContentType: "image/png", ACL: "public-read", Expires: 3600,
    });
  });

  it("is refused without a session", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({ success: false });
    expect(await generateUploadUrl("a", "image/png", "f")).toEqual({ success: false, message: errorMSG.unauthorized });
  });

  it("is refused to a role that cannot write", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({ success: true, person: { id: "m", role: "MANAGER" } });
    expect(await generateUploadUrl("a", "image/png", "f")).toEqual({ success: false, message: errorMSG.noPermission });
  });

  it.each([
    ["a file that is not a picture", "a", "application/pdf", "f"],
    ["an empty name", "", "image/png", "f"],
    ["a name with a slash", "a/b", "image/png", "f"],
    ["a folder climbing out", "a", "image/png", ".."],
    ["a folder with a backslash", "a", "image/jpeg", "x\\y"],
  ])("is refused for %s", async (_label, id, type, folder) => {
    expect(await generateUploadUrl(id, type, folder)).toEqual({ success: false, message: errorMSG.invalidInput });
    expect(getSignedUrlPromise).not.toHaveBeenCalled();
  });

  it("reports a signing failure", async () => {
    getSignedUrlPromise.mockRejectedValue(new Error("no bucket"));
    expect(await generateUploadUrl("a", "image/jpeg", "f")).toEqual({ success: false, message: "no bucket" });
  });
});
