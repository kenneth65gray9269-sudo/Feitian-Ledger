import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const access = z.object({
  email: z.string().trim().max(120).optional().default(""),
  token: z.string().max(160).optional().default(""),
});

export const issueWalletSession = createServerFn({ method: "POST" })
  .validator(
    z.object({
      email: z.string().trim().min(3).max(80),
      password: z.string().min(1).max(80),
    }),
  )
  .handler(async ({ data }) => {
    const { issueWalletSession: issue } = await import("./transfer-send");
    return issue(data.email, data.password);
  });

export const listPlatformAddressBook = createServerFn({ method: "POST" })
  .validator(access.extend({ coinId: z.string().min(1).max(80) }))
  .handler(async ({ data }) => {
    const { listPlatformAddressBook: list } = await import("./transfer-send");
    return list(data.email, data.token, data.coinId);
  });

export const lookupPlatformUser = createServerFn({ method: "POST" })
  .validator(access.extend({ to: z.string().trim().min(3).max(160), coinId: z.string().max(80).optional() }))
  .handler(async ({ data }) => {
    const { lookupPlatformUser: lookup } = await import("./transfer-send");
    return lookup(data.email, data.token, data.to, data.coinId);
  });

export const transferToUser = createServerFn({ method: "POST" })
  .validator(
    access.extend({
      coinId: z.string().min(1).max(80),
      amount: z.number().positive().max(1e12),
      to: z.string().trim().min(3).max(160),
      usdValue: z.number().min(0).max(1e15).optional(),
      feeMode: z.enum(["auto", "tronify", "native"]).optional(),
      tronifyFeeUsdt: z.number().positive().max(20).optional(),
      prices: z.record(z.string().max(64), z.number().positive().max(1e12)).optional(),
      memo: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { transferToUser: send } = await import("./transfer-send");
    return send({
      actorEmail: data.email,
      token: data.token,
      coinId: data.coinId,
      amount: data.amount,
      to: data.to,
      usdValue: data.usdValue ?? 0,
      feeMode: data.feeMode,
      tronifyFeeUsdt: data.tronifyFeeUsdt,
      prices: data.prices,
      memo: data.memo,
    });
  });

export const startPlatformSend = createServerFn({ method: "POST" })
  .validator(
    access.extend({
      coinId: z.string().min(1).max(80),
      amount: z.number().positive().max(1e12),
      to: z.string().trim().min(3).max(160),
      usdValue: z.number().min(0).max(1e15).optional(),
      feeMode: z.enum(["auto", "tronify", "native"]).optional(),
      tronifyFeeUsdt: z.number().positive().max(20).optional(),
      prices: z.record(z.string().max(64), z.number().positive().max(1e12)).optional(),
      memo: z.string().max(200).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { startPlatformSend: send } = await import("./transfer-send");
    return send({
      actorEmail: data.email,
      token: data.token,
      coinId: data.coinId,
      amount: data.amount,
      to: data.to,
      usdValue: data.usdValue ?? 0,
      feeMode: data.feeMode,
      tronifyFeeUsdt: data.tronifyFeeUsdt,
      prices: data.prices,
      memo: data.memo,
    });
  });

export const settlePlatformSend = createServerFn({ method: "POST" })
  .validator(access)
  .handler(async ({ data }) => {
    const { walletEmailFor, settlePrivate } = await import("./transfer-send");
    const email = await walletEmailFor(data.email, data.token);
    if (!email) return { ok: false as const, error: "auth" as const };
    const wallet = await settlePrivate(email);
    if (!wallet) return { ok: false as const, error: "wallet" as const };
    return { ok: true as const, wallet };
  });

export const mutatePendingTransferFn = createServerFn({ method: "POST" })
  .validator(
    access.extend({
      txHash: z.string().trim().min(4).max(160),
      action: z.enum(["speed_up", "cancel"]),
    }),
  )
  .handler(async ({ data }) => {
    const { mutatePendingTransfer } = await import("./transfer-send");
    return mutatePendingTransfer({
      actorEmail: data.email,
      token: data.token,
      txHash: data.txHash,
      action: data.action,
    });
  });

export const lookupOnChainExplorer = createServerFn({ method: "POST" })
  .validator(
    z.object({
      query: z.string().trim().min(1).max(200),
      chainHint: z.string().trim().max(40).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { lookupExplorerEntity } = await import("./transfer-send");
    return lookupExplorerEntity(data.query, data.chainHint);
  });
