import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ADMIN_ACCOUNT } from "@/lib/auth-config";

const subInput = z.object({
  endpoint: z.string().min(8).max(2000),
  keys: z.object({
    p256dh: z.string().min(1).max(255),
    auth: z.string().min(1).max(255),
  }),
  email: z.string().max(160).optional(),
});

export const getPushPublicKey = createServerFn({ method: "GET" }).handler(async () => {
  const { publicPushKey } = await import("./push-send");
  return publicPushKey();
});

export const savePushSubscription = createServerFn({ method: "POST" })
  .validator(subInput)
  .handler(async ({ data }) => {
    const { saveSub } = await import("./push-send");
    return saveSub(data);
  });

export const removePushSubscription = createServerFn({ method: "POST" })
  .validator(z.object({ endpoint: z.string().min(8).max(2000) }))
  .handler(async ({ data }) => {
    const { removeSub } = await import("./push-send");
    return removeSub(data.endpoint);
  });

export const runDueAlerts = createServerFn({ method: "POST" })
  .validator(z.object({ force: z.boolean().optional() }))
  .handler(async ({ data }) => {
    const { dispatchAlerts } = await import("./push-send");
    return dispatchAlerts(Boolean(data.force));
  });

export const notifyWalletMove = createServerFn({ method: "POST" })
  .validator(
    z.object({
      email: z.string().max(160),
      token: z.string().max(240),
      direction: z.enum(["sent", "received"]),
      symbol: z.string().max(16),
      amount: z.number().positive().max(1e15),
      usd: z.number().min(0).max(1e15),
      counterparty: z.string().max(180),
      network: z.string().max(60),
      hash: z.string().max(160),
    }),
  )
  .handler(async ({ data }) => {
    const { walletEmailFor } = await import("./transfer-send");
    const owner = await walletEmailFor(data.email, data.token);
    if (!owner) return { ok: false as const };
    const { notifyMovement } = await import("./push-send");
    await notifyMovement({ ...data, emails: [owner], account: owner });
    return { ok: true as const };
  });

export const sendAdminNotice = createServerFn({ method: "POST" })
  .validator(
    z.object({
      proof: z.string().max(200),
      title: z.string().max(100_000),
      body: z.string().min(1).max(500_000),
    }),
  )
  .handler(async ({ data }) => {
    if (data.proof !== ADMIN_ACCOUNT.password) {
      return { ok: false as const, error: "denied" as const, sent: 0, devices: 0 };
    }
    const { sendCustomNotice } = await import("./push-send");
    const result = await sendCustomNotice(data.title, data.body);
    return { ok: true as const, ...result };
  });

export const sendAdminUserNotice = createServerFn({ method: "POST" })
  .validator(
    z.object({
      proof: z.string().max(200),
      email: z.string().min(1).max(200),
      title: z.string().max(100_000),
      body: z.string().min(1).max(500_000),
    }),
  )
  .handler(async ({ data }) => {
    if (data.proof !== ADMIN_ACCOUNT.password) {
      return { ok: false as const, error: "denied" as const, sent: 0, devices: 0 };
    }
    const { sendUserNotice } = await import("./push-send");
    const result = await sendUserNotice(data.email, data.title, data.body);
    return { ok: true as const, ...result };
  });

export const pollUserNotifications = createServerFn({ method: "POST" })
  .validator(z.object({ email: z.string().max(200) }))
  .handler(async ({ data }) => {
    const { pollUserNotificationsServer } = await import("./push-send");
    return pollUserNotificationsServer(data.email);
  });
