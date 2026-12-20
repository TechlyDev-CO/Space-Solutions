import {
  type AttachmentAdapter,
  type PendingAttachment,
  type CompleteAttachment,
  SimpleImageAttachmentAdapter,
  CompositeAttachmentAdapter,
} from "@assistant-ui/react";

export const LIMITS = {
  imageBytes: 5 * 1024 * 1024,
  pdfBytes: 10 * 1024 * 1024,
  textBytes: 200 * 1024,
} as const;

export const TEXT_EXTENSIONS = [".txt", ".csv", ".json", ".cut", ".md", ".xml", ".dxf"];

export type CheckResult =
  | { ok: true; kind: "image" | "pdf" | "text" }
  | { ok: false; message: string };

const TEXT_LIMIT_MB = "0.2";

export function checkFile(file: {
  name: string;
  size: number;
  type: string;
}): CheckResult {
  const { name, size, type } = file;

  if (type.startsWith("image/")) {
    if (size > LIMITS.imageBytes) {
      return { ok: false, message: `${name} is too large (limit 5 MB)` };
    }
    return { ok: true, kind: "image" };
  }

  if (type === "application/pdf" || name.toLowerCase().endsWith(".pdf")) {
    if (size > LIMITS.pdfBytes) {
      return { ok: false, message: `${name} is too large (limit 10 MB)` };
    }
    return { ok: true, kind: "pdf" };
  }

  const ext = "." + name.split(".").pop()?.toLowerCase();
  if (TEXT_EXTENSIONS.includes(ext)) {
    if (size > LIMITS.textBytes) {
      return { ok: false, message: `${name} is too large (limit ${TEXT_LIMIT_MB} MB)` };
    }
    return { ok: true, kind: "text" };
  }

  return { ok: false, message: `${name} can't be read here. Try a PDF, image or text file.` };
}

async function toBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export class PdfAttachmentAdapter implements AttachmentAdapter {
  accept = "application/pdf";

  async add(state: { file: File }): Promise<PendingAttachment> {
    const result = checkFile(state.file);
    if (!result.ok) throw new Error(result.message);
    return {
      id: crypto.randomUUID(),
      type: "document",
      name: state.file.name,
      contentType: "application/pdf",
      file: state.file,
      status: { type: "running", reason: "uploading", progress: 0 },
    };
  }

  async send(attachment: PendingAttachment): Promise<CompleteAttachment> {
    const data = await toBase64(attachment.file!);
    return {
      id: attachment.id,
      type: "document",
      name: attachment.name,
      contentType: "application/pdf",
      content: [
        {
          type: "file",
          filename: attachment.name,
          data,
          mimeType: "application/pdf",
        },
      ],
      status: { type: "complete" },
    };
  }

  async remove(): Promise<void> {}
}

export class ShopTextAttachmentAdapter implements AttachmentAdapter {
  accept = TEXT_EXTENSIONS.join(",");

  async add(state: { file: File }): Promise<PendingAttachment> {
    const result = checkFile(state.file);
    if (!result.ok) throw new Error(result.message);
    return {
      id: crypto.randomUUID(),
      type: "file",
      name: state.file.name,
      contentType: "text/plain",
      file: state.file,
      status: { type: "running", reason: "uploading", progress: 0 },
    };
  }

  async send(attachment: PendingAttachment): Promise<CompleteAttachment> {
    // The file stays inside its tag: a name or text can't close it early.
    const text = (await attachment.file!.text()).replace(/<\/file>/gi, "</ file>");
    const name = attachment.name.replace(/["<>]/g, "");
    return {
      id: attachment.id,
      type: "file",
      name: attachment.name,
      contentType: "text/plain",
      content: [
        {
          type: "text",
          text: `<file name="${name}">\n${text}\n</file>`,
        },
      ],
      status: { type: "complete" },
    };
  }

  async remove(): Promise<void> {}
}

export class LimitedImageAttachmentAdapter extends SimpleImageAttachmentAdapter {
  async add(state: { file: File }): Promise<PendingAttachment> {
    const result = checkFile(state.file);
    if (!result.ok) throw new Error(result.message);
    return super.add(state);
  }
}

export function attachmentAdapter(): CompositeAttachmentAdapter {
  return new CompositeAttachmentAdapter([
    new LimitedImageAttachmentAdapter(),
    new PdfAttachmentAdapter(),
    new ShopTextAttachmentAdapter(),
  ]);
}