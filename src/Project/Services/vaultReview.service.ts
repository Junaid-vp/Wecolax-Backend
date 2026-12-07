import fs from "fs";
import type { Deliverable, ProjectStatus } from "@prisma/client";
import { prisma } from "../../Shared/Lib/prisma.js";
import type { UserRole } from "../../Shared/Middleware/requireAuth.js";
import {
  buildProtectedEmbedUrl,
  decryptVaultPayload,
  resolveSafeVaultFilePath,
  signReviewToken,
  verifyReviewToken,
  type SubmittedLinkRecord,
  type VaultFileRecord,
} from "../Utils/vaultCrypto.js";

export interface SerializedDeliverable {
  id: string;
  createdAt: string;
  projectId: string;
  version: number;
  deliveryNote: string;
  reviewExpiresAt: string | null;
  isReviewExpired: boolean;
  firstViewedAt: string | null;
  isFinalApproved: boolean;
  approvedAt: string | null;
  approvalProofHash: string | null;
  vaultFiles: Array<{
    index: number;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    downloadUrl: string | null;
  }>;
  linkDomains: Array<{ label: string; host: string; kind: string }>;
  unlockedLinks: SubmittedLinkRecord[] | null;
}

export function serializeDeliverable(
  deliverable: Deliverable,
  projectStatus: ProjectStatus,
  viewerRole: UserRole
): SerializedDeliverable {
  const vaultFiles = Array.isArray(deliverable.vaultFiles)
    ? (deliverable.vaultFiles as unknown as VaultFileRecord[])
    : [];
  const linkDomains = Array.isArray(deliverable.linkDomains)
    ? (deliverable.linkDomains as Array<{ label: string; host: string; kind: string }>)
    : [];

  const unlockedForViewer =
    deliverable.isFinalApproved ||
    projectStatus === "COMPLETED" ||
    viewerRole === "creator";

  let unlockedLinks: SubmittedLinkRecord[] | null = null;
  if (unlockedForViewer && deliverable.encryptedLinks) {
    try {
      unlockedLinks = decryptVaultPayload<SubmittedLinkRecord[]>(deliverable.encryptedLinks);
    } catch {
      unlockedLinks = [];
    }
  }

  let downloadToken: string | null = null;
  if (unlockedForViewer && vaultFiles.length > 0) {
    downloadToken = signReviewToken(deliverable.id, deliverable.projectId, 24).token;
  }

  const nowMs = Date.now();
  const isReviewExpired = Boolean(
    !deliverable.isFinalApproved &&
      deliverable.reviewExpiresAt &&
      deliverable.reviewExpiresAt.getTime() <= nowMs
  );

  return {
    id: deliverable.id,
    createdAt: deliverable.createdAt.toISOString(),
    projectId: deliverable.projectId,
    version: deliverable.version,
    deliveryNote: deliverable.deliveryNote,
    reviewExpiresAt: deliverable.reviewExpiresAt?.toISOString() ?? null,
    isReviewExpired,
    firstViewedAt: deliverable.firstViewedAt?.toISOString() ?? null,
    isFinalApproved: deliverable.isFinalApproved,
    approvedAt: deliverable.approvedAt?.toISOString() ?? null,
    approvalProofHash: deliverable.approvalProofHash ?? null,
    vaultFiles: vaultFiles.map((file, index) => ({
      index,
      originalName: file.originalName,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      downloadUrl:
        unlockedForViewer && downloadToken
          ? `/api/projects/review-media/${encodeURIComponent(downloadToken)}/${index}?download=1`
          : null,
    })),
    linkDomains,
    unlockedLinks,
  };
}

export async function openProtectedReviewViewer(
  userId: string,
  role: UserRole,
  deliverableId: string
) {
  const deliverable = await prisma.deliverable.findUnique({
    where: { id: deliverableId },
    include: {
      project: {
        include: {
          business: { select: { id: true, businessName: true } },
          agreement: { select: { title: true } },
        },
      },
    },
  });

  if (!deliverable) return { status: "not_found" as const };
  const { project } = deliverable;
  const isParticipant =
    (role === "business" && project.businessId === userId) ||
    (role === "creator" && project.creatorId === userId);
  if (!isParticipant) return { status: "forbidden" as const };

  const now = new Date();
  if (
    !deliverable.isFinalApproved &&
    deliverable.reviewExpiresAt &&
    deliverable.reviewExpiresAt.getTime() <= now.getTime()
  ) {
    return {
      status: "expired" as const,
      expiredAt: deliverable.reviewExpiresAt.toISOString(),
      projectId: project.id,
    };
  }

  let firstViewedAt = deliverable.firstViewedAt;
  if (role === "business" && !firstViewedAt) {
    const updated = await prisma.deliverable.update({
      where: { id: deliverable.id },
      data: { firstViewedAt: now },
      select: { firstViewedAt: true },
    });
    firstViewedAt = updated.firstViewedAt;
  }

  const vaultFiles = Array.isArray(deliverable.vaultFiles)
    ? (deliverable.vaultFiles as unknown as VaultFileRecord[])
    : [];

  let links: SubmittedLinkRecord[] = [];
  if (deliverable.encryptedLinks) {
    try {
      links = decryptVaultPayload<SubmittedLinkRecord[]>(deliverable.encryptedLinks);
    } catch {
      links = [];
    }
  }

  const { token: mediaToken } = signReviewToken(deliverable.id, project.id, 2);

  const mediaPreviews = vaultFiles.map((file, index) => ({
    index,
    originalName: file.originalName,
    mimeType: file.mimeType,
    sizeBytes: file.sizeBytes,
    streamUrl: `/api/projects/review-media/${encodeURIComponent(mediaToken)}/${index}`,
  }));

  const embedPreviews = links.map((link) => {
    const embed = buildProtectedEmbedUrl(link.url);
    return {
      label: link.label,
      host: link.host,
      kind: embed.kind,
      embedSupported: embed.embedSupported,
      embedUrl: embed.embedSupported ? embed.embedUrl : null,
      unlockedOriginalUrl: deliverable.isFinalApproved ? link.url : null,
    };
  });

  const stampDate = now.toISOString().slice(0, 10);
  const watermarkText = `WeColax Protected Preview · ${project.business.businessName} · #${project.id.slice(-6)} · ${stampDate}`;

  return {
    status: "ok" as const,
    viewer: {
      deliverableId: deliverable.id,
      projectId: project.id,
      projectTitle: project.agreement.title,
      version: deliverable.version,
      deliveryNote: deliverable.deliveryNote,
      isFinalApproved: deliverable.isFinalApproved,
      reviewExpiresAt: deliverable.reviewExpiresAt?.toISOString() ?? null,
      firstViewedAt: firstViewedAt?.toISOString() ?? null,
      watermarkText,
      mediaPreviews,
      embedPreviews,
    },
  };
}

export async function authorizeVaultMediaStream(
  userId: string,
  role: UserRole,
  token: string,
  fileIndex: number,
  wantDownload: boolean
) {
  const payload = verifyReviewToken(token);
  if (!payload || payload.exp <= Date.now()) {
    return { status: "expired" as const };
  }

  const deliverable = await prisma.deliverable.findUnique({
    where: { id: payload.deliverableId },
    include: {
      project: {
        select: { id: true, businessId: true, creatorId: true, status: true },
      },
    },
  });

  if (!deliverable || deliverable.projectId !== payload.projectId) {
    return { status: "not_found" as const };
  }

  const isParticipant =
    (role === "business" && deliverable.project.businessId === userId) ||
    (role === "creator" && deliverable.project.creatorId === userId);
  if (!isParticipant) return { status: "forbidden" as const };

  if (
    !deliverable.isFinalApproved &&
    deliverable.reviewExpiresAt &&
    deliverable.reviewExpiresAt.getTime() <= Date.now()
  ) {
    return { status: "expired" as const };
  }

  const vaultFiles = Array.isArray(deliverable.vaultFiles)
    ? (deliverable.vaultFiles as unknown as VaultFileRecord[])
    : [];
  const fileMeta = vaultFiles[fileIndex];
  if (!fileMeta) return { status: "not_found" as const };

  const fullPath = resolveSafeVaultFilePath(fileMeta.storedName);
  if (!fullPath || !fs.existsSync(fullPath)) {
    return { status: "not_found" as const };
  }

  const allowDownload =
    wantDownload &&
    (deliverable.isFinalApproved ||
      deliverable.project.status === "COMPLETED" ||
      role === "creator");

  return {
    status: "ok" as const,
    fullPath,
    mimeType: fileMeta.mimeType,
    originalName: fileMeta.originalName,
    allowDownload,
  };
}

export function cleanupUploadedVaultFiles(files?: Express.Multer.File[]): void {
  if (!files?.length) return;
  for (const f of files) {
    const safePath = resolveSafeVaultFilePath(f.filename);
    if (safePath) {
      fs.unlink(safePath, () => undefined);
    }
  }
}
