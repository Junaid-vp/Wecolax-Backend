import crypto from "crypto";
import fs from "fs";
import path from "path";
import multer from "multer";
import { env } from "../../Shared/Config/env.js";

export const VAULT_ROOT = path.resolve(process.cwd(), "uploads", "vault");

export interface VaultFileRecord {
  storedName: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface SubmittedLinkRecord {
  label: string;
  url: string;
  host: string;
  kind: string;
}

function getVaultKey(): Buffer {
  const rawSecret = env.VAULT_ENCRYPTION_KEY || env.ACCESS_TOKEN_KEY;
  return crypto.createHash("sha256").update(rawSecret).digest();
}

function getTokenSecret(): string {
  return env.VAULT_ENCRYPTION_KEY || env.ACCESS_TOKEN_KEY;
}

export function ensureVaultDir(): void {
  fs.mkdirSync(VAULT_ROOT, { recursive: true });
}

export function encryptVaultPayload(payload: unknown): string {
  const key = getVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const serialized = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(serialized, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [
    iv.toString("base64url"),
    authTag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function decryptVaultPayload<T>(ciphertext: string): T {
  const parts = ciphertext.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed vault payload");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64url");
  const authTag = Buffer.from(tagB64, "base64url");
  const encrypted = Buffer.from(dataB64, "base64url");
  const decipher = crypto.createDecipheriv("aes-256-gcm", getVaultKey(), iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  return JSON.parse(decrypted) as T;
}

export function hashReviewToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export interface ReviewTokenPayload {
  deliverableId: string;
  projectId: string;
  exp: number;
  nonce: string;
}

export function signReviewToken(deliverableId: string, projectId: string, ttlHours = 48): {
  token: string;
  tokenHash: string;
  expiresAt: Date;
} {
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);
  const payload: ReviewTokenPayload = {
    deliverableId,
    projectId,
    exp: expiresAt.getTime(),
    nonce: crypto.randomBytes(8).toString("hex"),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getTokenSecret())
    .update(encoded)
    .digest("base64url");
  const token = `${encoded}.${sig}`;
  return {
    token,
    tokenHash: hashReviewToken(token),
    expiresAt,
  };
}

export function verifyReviewToken(token: string): ReviewTokenPayload | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getTokenSecret())
    .update(encoded)
    .digest("base64url");

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as ReviewTokenPayload;
    if (!parsed?.deliverableId || !parsed?.projectId || typeof parsed.exp !== "number") {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const PRIVATE_IP_PATTERNS = [
  /^127\./,
  /^10\./,
  /^0\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^::1$/,
  /^fc00:/i,
  /^fe80:/i,
];

export function validateSafeExternalHttpsUrl(rawUrl: string): {
  valid: true;
  normalizedUrl: string;
  host: string;
  kind: string;
} | {
  valid: false;
  error: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, error: "Invalid deliverable URL." };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, error: "Deliverable links must start with https://" };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, error: "Embedded credentials in URLs are not allowed." };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === "localhost" ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    PRIVATE_IP_PATTERNS.some((pattern) => pattern.test(hostname))
  ) {
    return { valid: false, error: "Local or private network URLs are not allowed." };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    host: hostname,
    kind: detectLinkKind(hostname),
  };
}

function detectLinkKind(hostname: string): string {
  if (hostname.includes("drive.google.com") || hostname.includes("docs.google.com")) {
    return "google_drive";
  }
  if (hostname.includes("figma.com")) return "figma";
  if (hostname.includes("loom.com")) return "loom";
  if (hostname.includes("youtube.com") || hostname.includes("youtu.be")) return "youtube";
  if (hostname.includes("vimeo.com")) return "vimeo";
  if (hostname.includes("dropbox.com")) return "dropbox";
  if (hostname.includes("frame.io")) return "frame_io";
  if (hostname.includes("canva.com")) return "canva";
  if (hostname.includes("github.com")) return "github";
  return "staging_or_web";
}

export function buildProtectedEmbedUrl(rawUrl: string): {
  host: string;
  kind: string;
  embedUrl: string | null;
  embedSupported: boolean;
} {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    const kind = detectLinkKind(host);

    if (host.includes("drive.google.com")) {
      const fileMatch = parsed.pathname.match(/\/file\/d\/([^/]+)/);
      if (fileMatch?.[1]) {
        return {
          host,
          kind,
          embedUrl: `https://drive.google.com/file/d/${fileMatch[1]}/preview`,
          embedSupported: true,
        };
      }
      return { host, kind, embedUrl: null, embedSupported: false };
    }

    if (host.includes("docs.google.com")) {
      const docUrl = new URL(rawUrl);
      docUrl.pathname = docUrl.pathname.replace(/\/(edit|view).*$/, "/preview");
      return { host, kind, embedUrl: docUrl.toString(), embedSupported: true };
    }

    if (host.includes("figma.com")) {
      return {
        host,
        kind,
        embedUrl: `https://www.figma.com/embed?embed_host=wecolax&url=${encodeURIComponent(rawUrl)}`,
        embedSupported: true,
      };
    }

    if (host.includes("loom.com")) {
      const match = parsed.pathname.match(/\/share\/([a-zA-Z0-9]+)/);
      if (match?.[1]) {
        return {
          host,
          kind,
          embedUrl: `https://www.loom.com/embed/${match[1]}`,
          embedSupported: true,
        };
      }
    }

    if (host.includes("youtube.com") || host.includes("youtu.be")) {
      const videoId = host.includes("youtu.be")
        ? parsed.pathname.replace(/^\//, "").split("/")[0]
        : parsed.searchParams.get("v");
      if (videoId) {
        return {
          host,
          kind,
          embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
          embedSupported: true,
        };
      }
    }

    if (host.includes("vimeo.com")) {
      const match = parsed.pathname.match(/\/(\d+)/);
      if (match?.[1]) {
        return {
          host,
          kind,
          embedUrl: `https://player.vimeo.com/video/${match[1]}`,
          embedSupported: true,
        };
      }
    }

    if (host.includes("github.com") || host.includes("dropbox.com")) {
      return { host, kind, embedUrl: null, embedSupported: false };
    }

    // Custom staging URLs (Vercel, Netlify, Shopify preview, Framer, Webflow, etc.)
    return { host, kind, embedUrl: rawUrl, embedSupported: true };
  } catch {
    return { host: "external", kind: "unknown", embedUrl: null, embedSupported: false };
  }
}

export function resolveSafeVaultFilePath(storedName: string): string | null {
  if (!storedName || path.basename(storedName) !== storedName) {
    return null;
  }
  const fullPath = path.resolve(VAULT_ROOT, storedName);
  if (!fullPath.startsWith(VAULT_ROOT + path.sep)) {
    return null;
  }
  return fullPath;
}

const ALLOWED_MIME_PREFIXES = ["image/", "video/mp4", "video/webm", "video/quicktime"];
const ALLOWED_EXACT_MIMES = new Set([
  "application/pdf",
  "application/zip",
  "application/x-zip-compressed",
]);

export function isAllowedVaultMime(mimeType: string): boolean {
  const lower = mimeType.toLowerCase();
  if (ALLOWED_EXACT_MIMES.has(lower)) return true;
  return ALLOWED_MIME_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    ensureVaultDir();
    cb(null, VAULT_ROOT);
  },
  filename(_req, file, cb) {
    const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, "").slice(0, 12);
    const uniqueName = `${Date.now()}-${crypto.randomBytes(12).toString("hex")}${ext}`;
    cb(null, uniqueName);
  },
});

export const vaultUpload = multer({
  storage,
  limits: {
    files: 5,
    fileSize: 50 * 1024 * 1024, // 50 MB per file for private vault review uploads
  },
  fileFilter(_req, file, cb) {
    if (!isAllowedVaultMime(file.mimetype)) {
      cb(
        new Error(
          "Unsupported file type. Upload images, MP4/WebM/MOV videos, PDFs, or ZIP archives (or paste a cloud Drive/Figma/Staging link)."
        )
      );
      return;
    }
    cb(null, true);
  },
});
