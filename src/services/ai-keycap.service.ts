import { z } from "zod";
import type { AppEnv } from "../config/env.js";
import { KEYCAP_CASING_STYLES, KEYCAP_FONTS, KEYCAP_MAX_LENGTH, KEYCAP_SIZES } from "../config/production-rules.js";
import type { Prisma, PrismaClient } from "../generated/prisma/client.js";
import { ApiError } from "../utils/api-error.js";

const FALLBACK_MESSAGE = "Asisten AI sedang tidak tersedia. Silakan lengkapi konfigurasi keycap secara manual.";
const AI_PROVIDER = "ai-keycap-api";

const hexColor = z.string().regex(/^#[a-f\d]{6}$/i, "Gunakan warna hex #RRGGBB.").transform((value) => value.toUpperCase());

const draftLetterSchema = z.object({
  character: z.string().regex(/^[A-Z0-9]$/).nullish().transform((value) => value ?? undefined),
  textColorHex: hexColor.nullish().transform((value) => value ?? undefined),
  bodyColorHex: hexColor.nullish().transform((value) => value ?? undefined),
  casingStyle: z.enum(KEYCAP_CASING_STYLES).nullish().transform((value) => value ?? undefined),
});

const draftSchema = z.object({
  text: z.string().regex(/^[A-Z0-9]+$/).max(KEYCAP_MAX_LENGTH).nullish().transform((value) => value ?? undefined),
  fontName: z.enum(KEYCAP_FONTS).nullish().transform((value) => value ?? undefined),
  size: z.enum(KEYCAP_SIZES).nullish().transform((value) => value ?? undefined),
  baseColorHex: hexColor.nullish().transform((value) => value ?? undefined),
  letters: z.array(draftLetterSchema).max(KEYCAP_MAX_LENGTH).nullish().transform((value) => value ?? undefined),
});

const templateOptionSchema = z.object({
  id: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(120),
  tone: z.string().trim().min(1).max(60).nullish().transform((value) => value ?? undefined),
  tags: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  baseColorHex: hexColor.nullish().transform((value) => value ?? undefined),
  capColors: z.array(hexColor).max(16).default([]),
  casingStyle: z.enum(KEYCAP_CASING_STYLES).nullish().transform((value) => value ?? undefined),
  size: z.enum(KEYCAP_SIZES).nullish().transform((value) => value ?? undefined),
});

const keycapDraftRequestSchema = z.object({
  prompt: z.string().trim().min(1, "Prompt wajib diisi.").max(1_000, "Prompt maksimal 1000 karakter."),
  sessionContext: z.object({
    previousDraft: draftSchema.nullable().optional(),
    templates: z.array(templateOptionSchema).max(50).optional(),
  }).optional(),
});

const upstreamResponseSchema = z.object({
  intent: z.string().min(1),
  modelName: z.string().min(1).optional(),
  confidence: z.number().min(0).max(1).optional(),
  summary: z.string(),
  draft: draftSchema.nullable().optional(),
  clarifications: z.array(z.object({
    field: z.string().min(1),
    question: z.string().min(1),
  })).default([]),
});

export async function requestKeycapDraft(prisma: PrismaClient, env: AppEnv, input: unknown) {
  const parsed = keycapDraftRequestSchema.safeParse(input);
  if (!parsed.success) {
    throw new ApiError(422, "VALIDATION_ERROR", "Permintaan draf AI tidak valid.", parsed.error.issues.map((issue) => ({
      field: issue.path.join(".") || "body",
      message: issue.message,
    })));
  }

  const { prompt, sessionContext } = parsed.data;

  async function fallbackResult(provider: string, latencyMs: number, rawResponse?: Prisma.InputJsonValue) {
    const log = await prisma.aiDraftLog.create({
      data: {
        promptText: prompt,
        provider,
        rawResponseJson: rawResponse,
        usedFallback: true,
        latencyMs,
      },
      select: { id: true },
    });
    return {
      aiDraftLogId: log.id,
      fallbackManual: true,
      draft: null,
      clarifications: [],
      summary: null,
      message: FALLBACK_MESSAGE,
    };
  }

  if (!env.AI_KEYCAP_API_URL) {
    return fallbackResult("fallback-unconfigured", 0);
  }

  const colors = await prisma.filamentColor.findMany({
    where: { isActive: true },
    select: { code: true, name: true, hex: true },
    orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
  });

  const templates = sessionContext?.templates ?? [];
  const payload = {
    prompt,
    previousDraft: sessionContext?.previousDraft ?? null,
    constraints: {
      maxLength: KEYCAP_MAX_LENGTH,
      allowedCharacters: "A-Z, 0-9",
      fonts: [...KEYCAP_FONTS],
      casingStyles: [...KEYCAP_CASING_STYLES],
      sizes: [...KEYCAP_SIZES],
      colors,
      ...(templates.length ? { templates } : {}),
    },
  };

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (env.AI_KEYCAP_API_KEY) {
    headers.Authorization = `Bearer ${env.AI_KEYCAP_API_KEY}`;
  }

  const startedAt = Date.now();
  let response: Response;
  try {
    response = await fetch(`${env.AI_KEYCAP_API_URL}/keycap/draft`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(env.AI_REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    const reason = error instanceof Error ? error.name : "UnknownError";
    return fallbackResult(AI_PROVIDER, latencyMs, { error: reason });
  }

  const latencyMs = Date.now() - startedAt;
  const rawText = await response.text().catch(() => "");
  let rawJson: unknown;
  try {
    rawJson = rawText ? JSON.parse(rawText) : null;
  } catch {
    return fallbackResult(AI_PROVIDER, latencyMs, { status: response.status, error: "INVALID_JSON" });
  }

  if (!response.ok) {
    return fallbackResult(AI_PROVIDER, latencyMs, { status: response.status, body: rawJson } as Prisma.InputJsonValue);
  }

  const upstream = upstreamResponseSchema.safeParse(rawJson);
  if (!upstream.success) {
    return fallbackResult(AI_PROVIDER, latencyMs, { status: response.status, error: "INVALID_SCHEMA" });
  }

  const log = await prisma.aiDraftLog.create({
    data: {
      promptText: prompt,
      provider: AI_PROVIDER,
      modelName: upstream.data.modelName,
      rawResponseJson: rawJson as Prisma.InputJsonValue,
      parsedDraftJson: upstream.data.draft ? (upstream.data.draft as Prisma.InputJsonValue) : undefined,
      clarificationsJson: upstream.data.clarifications as Prisma.InputJsonValue,
      usedFallback: false,
      latencyMs,
    },
    select: { id: true },
  });

  return {
    aiDraftLogId: log.id,
    fallbackManual: false,
    intent: upstream.data.intent,
    modelName: upstream.data.modelName,
    draft: upstream.data.draft ?? null,
    clarifications: upstream.data.clarifications,
    summary: upstream.data.summary,
    confidence: upstream.data.confidence,
  };
}
