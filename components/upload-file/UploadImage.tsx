"use client";

import generateUploadUrl from "@/app/api/actions/bucket/GenerateUrl";
import type { UploadFolder } from "@/utils/uploadFolders";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";

import { Check } from "lucide-react";
import Image from "next/image";
import React, { useState, ChangeEvent, Dispatch, SetStateAction } from "react";

interface UploadImageProps {
  folderName: UploadFolder;
  setUploadPage: Dispatch<SetStateAction<boolean>>;
  setImageUrl: Dispatch<SetStateAction<string>>;
}

function UploadImage({ setImageUrl, setUploadPage, folderName }: UploadImageProps) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadUrl, setUploadUrl] = useState<string | null>(null);
  const [publicUrl, setPublicUrl] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event.target.files?.[0] || null;
    setFile(selectedFile);
    setError(null);
    setUploadUrl(null);
    setPublicUrl(null);
  };

  const handleUpload = async () => {
    if (!file) {
      setError("ابتدا یک عکس انتخاب کنید.");
      return;
    }

    try {
      setUploading(true);
      setError(null);

      // Check size limit
      if (file.size > 2 * 1024 * 1024) {
        // 2 MB limit
        throw new Error("حجم عکس بیشتر از ۲ مگابایت است.");
      }

      // Check types
      const acceptedTypes = ["image/jpeg", "image/jpg", "image/png"];
      if (!acceptedTypes.includes(file.type)) {
        throw new Error(
          "فقط عکس با پسوند JPG یا PNG پذیرفته می‌شود."
        );
      }

      // Get pre-signed URLs from the server
      const { success, message, publicUrl, uploadUrl } =
        await generateUploadUrl(file.type, folderName);

      if (!success || !uploadUrl || !publicUrl) {
        throw new Error(message);
      }

      // Upload the file directly to S3
      const uploadResponse = await fetch(uploadUrl, {
        method: "PUT",
        body: file,
        headers: {
          "Content-Type": file.type,
        },
      });

      if (!uploadResponse.ok) {
        throw new Error("بارگذاری عکس انجام نشد.");
      }

      setImageUrl(publicUrl);

      // Set the links
      setPublicUrl(publicUrl);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "خطای ناشناخته‌ای رخ داد."
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <>
      <CardHeader className="p-0 pb-2 text-sm text-muted-foreground">
        حداکثر حجم عکس ۲ مگابایت است
      </CardHeader>
      <CardContent className="p-0">
        <div className="flex items-center gap-2 mb-2">
          <Button asChild variant="secondary">
            <label htmlFor="file">انتخاب عکس</label>
          </Button>
          <Input
            type="file"
            id="file"
            accept="image/jpeg, image/jpg, image/png"
            onChange={handleFileChange}
            className="p-2 border rounded"
            style={{ display: "none" }}
          />
          <Button
            type="button"
            onClick={handleUpload}
            disabled={!file || uploading}
            className="px-4 py-2 bg-blue-500 text-white rounded disabled:opacity-50"
          >
            آپلود
          </Button>
        </div>
        {publicUrl && (
          <Image src={publicUrl} alt="عکس بارگذاری‌شده" width={400} height={400} />
        )}

        {error && <p className="text-red-500">{error}</p>}
      </CardContent>
      <CardFooter className="p-0 pt-4">
        <Button
          type="button"
          variant="default"
          className="sm:w-24"
          onClick={() => setUploadPage(false)}
        >
          <Check className=" h-4 w-4" />
          <span>بازگشت</span>
        </Button>
      </CardFooter>
    </>
  );
}

export default UploadImage;
