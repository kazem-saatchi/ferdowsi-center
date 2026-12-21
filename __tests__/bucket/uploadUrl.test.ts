import { verifyToken } from "@/utils/auth";
import { errorMSG } from "@/utils/messages";

const S3Client = jest.fn();
const createPresignedPost = jest.fn();
jest.mock("@aws-sdk/client-s3", () => ({
  S3Client: function (opts: unknown) { S3Client(opts); return { client: true }; },
}));
jest.mock("@aws-sdk/s3-presigned-post", () => ({
  createPresignedPost: (...args: unknown[]) => createPresignedPost(...args),
}));
const SIGNED = { url: "https://storage.example/receipts", fields: { key: "k", Policy: "p" } };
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
  createPresignedPost.mockResolvedValue(SIGNED);
});
afterEach(() => jest.useRealTimers());

describe("a signed upload link", () => {
  it("is made for an admin, in the given folder, under a name the server picks", async () => {
    const result = await generateUploadUrl("image/png", "payment-image");

    expect(result).toEqual({
      success: true,
      upload: SIGNED,
      publicUrl: "https://storage.example/receipts/payment-image/0f8b3c2e-uuid.png",
      message: "آدرس بارگذاری ساخته شد.",
    });
    expect(S3Client).toHaveBeenCalledWith({
      credentials: { accessKeyId: "key", secretAccessKey: "secret" }, endpoint: "https://storage.example", forcePathStyle: true, region: "us-east-1", requestChecksumCalculation: "WHEN_REQUIRED",
    });
    expect(createPresignedPost).toHaveBeenCalledWith({ client: true }, {
      Bucket: "receipts",
      Key: "payment-image/0f8b3c2e-uuid.png",
      Conditions: [
        // The storage service itself refuses anything over 2 MB.
        ["content-length-range", 1, 2 * 1024 * 1024],
        ["eq", "$Content-Type", "image/png"],
        { acl: "public-read" },
      ],
      Fields: { acl: "public-read", "Content-Type": "image/png" },
      Expires: 3600,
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
    expect(createPresignedPost).not.toHaveBeenCalled();
  });

  it("reports a signing failure in Persian, keeping the raw error for the log", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    createPresignedPost.mockRejectedValue(new Error("no bucket"));
    expect(await generateUploadUrl("image/jpeg", "cost-image")).toEqual({
      success: false, message: "آدرس بارگذاری ساخته نشد. دوباره تلاش کنید.",
    });
  });
});
