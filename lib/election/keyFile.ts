// The inspector's key file (ELEC-04): what "ساخت کلید" downloads and what the
// inspector later opens evidence and annuls votes with (ELEC-14). Client-safe,
// no imports from the server: the private key never leaves the browser.

export const KEY_FILE_TYPE = "ferdowsi-election-inspector-key";
export const KEY_FILE_VERSION = 1;

export interface InspectorKeyFile {
  type: typeof KEY_FILE_TYPE;
  version: typeof KEY_FILE_VERSION;
  electionId: string;
  electionTitle: string;
  inspectorId: string;
  inspectorName: string;
  /** ISO time the key was made. */
  createdAt: string;
  /** JWK strings, as generateInspectorKeyPair returns them. */
  publicKeyJwk: string;
  privateKeyJwk: string;
}

/** Characters Windows, macOS or Android refuse in a file name. */
function safeFileName(text: string): string {
  return text.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
}

/** `کلید بازرس - <title> - <name>.json` */
export function keyFileName(electionTitle: string, inspectorName: string): string {
  return `${safeFileName(`کلید بازرس - ${electionTitle} - ${inspectorName}`)}.json`;
}

export function keyFileText(file: InspectorKeyFile): string {
  return JSON.stringify(file, null, 2);
}

/** The key file read back, or null when the text is not one. */
export function parseKeyFile(text: string): InspectorKeyFile | null {
  try {
    const file = JSON.parse(text) as Partial<InspectorKeyFile>;
    if (
      file?.type !== KEY_FILE_TYPE ||
      file.version !== KEY_FILE_VERSION ||
      typeof file.electionId !== "string" ||
      typeof file.inspectorId !== "string" ||
      typeof file.privateKeyJwk !== "string" ||
      typeof file.publicKeyJwk !== "string"
    ) {
      return null;
    }
    return file as InspectorKeyFile;
  } catch {
    return null;
  }
}
