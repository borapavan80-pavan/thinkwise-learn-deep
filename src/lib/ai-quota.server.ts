// Server-only AI usage limiting. Counters live in the database (public.ai_usage)
// and are consumed through a transactional function, so refreshing the page or
// opening extra tabs cannot bypass the limits.

export type QuotaKind = "chat" | "image" | "quiz";

export const AI_LIMITS: Record<QuotaKind, { daily: number; minIntervalMs: number }> = {
  chat: { daily: 60, minIntervalMs: 1_500 },
  image: { daily: 15, minIntervalMs: 8_000 },
  quiz: { daily: 10, minIntervalMs: 10_000 },
};

export type QuotaResult =
  | { allowed: true; used: number; limit: number; remaining: number }
  | { allowed: false; reason: string; message: string; retryAfter?: number };

const friendly: Record<QuotaKind, string> = {
  chat: "learning questions",
  image: "image generations",
  quiz: "quiz generations",
};

export async function consumeAiQuota(userId: string, kind: QuotaKind): Promise<QuotaResult> {
  const { daily, minIntervalMs } = AI_LIMITS[kind];
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.rpc("consume_ai_quota" as never, {
    _user_id: userId,
    _kind: kind,
    _daily_limit: daily,
    _min_interval_ms: minIntervalMs,
  } as never);

  if (error) {
    console.error("AI quota check failed", error.message);
    // Fail closed so a broken counter can never become unlimited usage.
    return {
      allowed: false,
      reason: "unavailable",
      message: "Usage limits can’t be verified right now. Please try again in a moment.",
    };
  }

  const result = (data ?? {}) as {
    allowed?: boolean;
    reason?: string;
    used?: number;
    limit?: number;
    remaining?: number;
    retry_after?: number;
  };

  if (result.allowed) {
    return {
      allowed: true,
      used: result.used ?? 0,
      limit: result.limit ?? daily,
      remaining: result.remaining ?? 0,
    };
  }

  if (result.reason === "throttled") {
    return {
      allowed: false,
      reason: "throttled",
      retryAfter: result.retry_after ?? Math.ceil(minIntervalMs / 1000),
      message: `You’re going a little fast — please wait a few seconds before your next ${
        kind === "chat" ? "message" : "request"
      }.`,
    };
  }

  return {
    allowed: false,
    reason: result.reason ?? "daily_limit",
    message: `You’ve reached today’s limit of ${daily} ${friendly[kind]}. Your limit resets tomorrow.`,
  };
}

export function quotaResponse(result: Extract<QuotaResult, { allowed: false }>, json = false) {
  const headers: Record<string, string> = {};
  if (result.retryAfter) headers["Retry-After"] = String(result.retryAfter);
  if (json) headers["Content-Type"] = "application/json";
  return new Response(json ? JSON.stringify({ error: result.message }) : result.message, {
    status: 429,
    headers,
  });
}
