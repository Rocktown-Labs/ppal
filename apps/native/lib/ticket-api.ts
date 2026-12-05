import type { TicketContract, IngestionMode } from "@ppal/contracts/tickets";
import { reviewTicketRequestSchema, ticketContractSchema } from "@ppal/contracts/tickets";
import { supportedUploadMimeTypes, uploadContractSchema } from "@ppal/contracts/uploads";
import { env } from "@ppal/env/native";
import { digest, CryptoDigestAlgorithm } from "expo-crypto";
import type { DocumentPickerAsset } from "expo-document-picker";
import { File } from "expo-file-system";
import { z as schema } from "zod";
import type { z } from "zod";
import { fetch as expoFetch } from "expo/fetch";
import { authClient } from "./auth-client";

import { client } from "./rpc-client";

export type ReviewLeg = z.infer<typeof reviewTicketRequestSchema>["legs"][number];

const UPLOAD_PATH_PATTERN = /^\/api\/v1\/uploads\/[a-z0-9-]+\/content$/iu,
  readJson = async (response: {
    ok: boolean;
    status: number;
    json: () => Promise<unknown>;
  }): Promise<unknown> => {
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        body && typeof body === "object" && "error" in body && typeof body.error === "string"
          ? body.error
          : `Request failed (${response.status})`;
      throw new Error(message);
    }
    return body;
  };

// Validate persisted/network data at the boundary rather than trusting a cast.
const zTicketResponse = schema.object({ ticket: ticketContractSchema });
const zUploadResponse = schema.object({ upload: uploadContractSchema });
const zIntentResponse = zUploadResponse.extend({ uploadUrl: schema.string() });

export const getTicket = async (ticketId: string): Promise<TicketContract> => {
  const body = await readJson(
    await client.api.v1.tickets[":ticketId"].$get({ param: { ticketId } }),
  );
  return zTicketResponse.parse(body).ticket;
};

export const getUpload = async (uploadId: string) =>
  zUploadResponse.parse(
    await readJson(await client.api.v1.uploads[":uploadId"].$get({ param: { uploadId } })),
  ).upload;

export const uploadTicket = async (asset: DocumentPickerAsset, ingestionMode: IngestionMode) => {
  const mimeType = supportedUploadMimeTypes.find((type) => type === asset.mimeType);
  if (!mimeType) {
    throw new Error("Select a PNG, JPG, WebP screenshot or PDF.");
  }
  if (asset.size !== undefined && asset.size > 10 * 1024 * 1024) {
    throw new Error("The file must be 10 MB or smaller.");
  }
  const bytes = new Uint8Array(await (asset.file ?? new File(asset.uri)).arrayBuffer());
  if (!bytes.length || bytes.length > 10 * 1024 * 1024) {
    throw new Error("Select a nonempty file no larger than 10 MB.");
  }
  const hash = await digest(CryptoDigestAlgorithm.SHA256, bytes),
    sha256 = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join(
      "",
    ),
    { upload, uploadUrl } = zIntentResponse.parse(
      await readJson(
        await client.api.v1.uploads.intents.$post({
          json: {
            idempotencyKey: `${ingestionMode}:${sha256}`,
            ingestionMode,
            mimeType,
            originalFilename: asset.name,
            sha256,
            size: bytes.length,
          },
        }),
      ),
    );
  if (!UPLOAD_PATH_PATTERN.test(uploadUrl)) {
    throw new Error("Invalid upload destination returned by the API.");
  }
  if (upload.status === "uploading") {
    await readJson(
      await expoFetch(new URL(uploadUrl, env.EXPO_PUBLIC_SERVER_URL).toString(), {
        body: bytes,
        headers: { "Content-Type": mimeType, cookie: (await authClient.getCookie()) ?? "" },
        method: "PUT",
      }),
    );
  }
  if (upload.status === "failed") {
    throw new Error(
      upload.error ?? "Extraction failed. Select a new slip or retry from the web app.",
    );
  }
  return upload;
};

export const reviewTicket = async (ticketId: string, legs: ReviewLeg[]) =>
  zTicketResponse.parse(
    await readJson(
      await client.api.v1.tickets[":ticketId"].review.$patch({
        json: { legs, notificationIntervalMinutes: 15 },
        param: { ticketId },
      }),
    ),
  ).ticket;

export const confirmTicket = async (ticketId: string) => {
  await readJson(await client.api.v1.tickets[":ticketId"].confirm.$post({ param: { ticketId } }));
};

export const retryTicketResolution = async (ticketId: string) =>
  zTicketResponse.parse(
    await readJson(await client.api.v1.tickets[":ticketId"].resolve.$post({ param: { ticketId } })),
  ).ticket;

export const searchCatalog = async (q: string) => {
  const response = await client.api.v1.catalog.search.$get({ query: { q } });
  if (!response.ok) {
    await readJson(response);
    throw new Error("Catalog search failed");
  }
  return await response.json();
};

export const toReviewLeg = (leg: TicketContract["legs"][number]): ReviewLeg => ({
  displayDescription: leg.displayDescription ?? leg.rawDescription,
  id: leg.id,
  leagueId: leg.leagueId,
  marketId: leg.marketId,
  operator: leg.operator,
  participantId: leg.participantId,
  secondaryTargetValue: leg.secondaryTargetValue,
  sportId: leg.sportId,
  sportsEventId: leg.sportsEventId,
  subjectName: leg.subjectName,
  subjectType: leg.subjectType,
  targetValue: leg.targetValue,
});
