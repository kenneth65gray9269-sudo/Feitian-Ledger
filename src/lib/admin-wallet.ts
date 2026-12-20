import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { ADMIN_ACCOUNT } from "@/lib/auth-config";
import type { Holding, Profile, Transaction, WalletAddresses } from "@/lib/store";
export type { AdminWalletSummary } from "./admin-wallet-send";

function checkAdmin(proof: string) {
  if (proof !== ADMIN_ACCOUNT.password) throw new Error("unauthorized");
}

const adminWalletReadInput = z.object({
  proof: z.string().max(200),
  email: z.string().min(1).max(160),
});

const adminWalletWriteInput = z.object({
  proof: z.string().max(200),
  email: z.string().min(1).max(160),
  profile: z.custom<Profile>(),
  holdings: z.array(z.object({ id: z.string().max(80), amount: z.number().min(0).max(1e15) })).max(60),
  addresses: z.record(z.string().max(40), z.string().max(180)),
  scenario: z.enum(["T20", "F20", "K20"]).nullable(),
  transactions: z.custom<Transaction[]>().optional(),
});

const adminCreateWalletInput = z.object({
  proof: z.string().max(200),
  label: z.string().max(100).optional().default(""),
  email: z.string().max(160).optional(),
  useStarterBalances: z.boolean().optional(),
  initialUsdt: z.number().min(0).max(1e15).optional(),
  initialBtc: z.number().min(0).max(1e15).optional(),
  initialEth: z.number().min(0).max(1e15).optional(),
});

export const loadAdminWallet = createServerFn({ method: "POST" })
  .validator(adminWalletReadInput)
  .handler(async ({ data }) => {
    checkAdmin(data.proof);
    const { adminReadWallet } = await import("./admin-wallet-send");
    return adminReadWallet(data.email);
  });

export const saveAdminWallet = createServerFn({ method: "POST" })
  .validator(adminWalletWriteInput)
  .handler(async ({ data }) => {
    checkAdmin(data.proof);
    const { adminWriteWallet } = await import("./admin-wallet-send");
    return adminWriteWallet(data.email, {
      profile: data.profile,
      holdings: data.holdings as Holding[],
      addresses: data.addresses as WalletAddresses,
      scenario: data.scenario,
      transactions: data.transactions,
    });
  });

export const listAllAdminWallets = createServerFn({ method: "POST" })
  .validator(z.object({ proof: z.string().max(200) }))
  .handler(async ({ data }) => {
    checkAdmin(data.proof);
    const { adminListAllWallets } = await import("./admin-wallet-send");
    return adminListAllWallets();
  });

export const createAdminKeylessWallet = createServerFn({ method: "POST" })
  .validator(adminCreateWalletInput)
  .handler(async ({ data }) => {
    checkAdmin(data.proof);
    const { adminCreateKeylessWallet } = await import("./admin-wallet-send");
    return adminCreateKeylessWallet({
      label: data.label,
      email: data.email,
      useStarterBalances: data.useStarterBalances,
      initialUsdt: data.initialUsdt,
      initialBtc: data.initialBtc,
      initialEth: data.initialEth,
    });
  });

export const removeAdminWallet = createServerFn({ method: "POST" })
  .validator(adminWalletReadInput)
  .handler(async ({ data }) => {
    checkAdmin(data.proof);
    const { adminDeleteWalletServer } = await import("./admin-wallet-send");
    return adminDeleteWalletServer(data.email);
  });

export const saveAdminSendPopup = createServerFn({ method: "POST" })
  .validator(
    z.object({
      proof: z.string().max(200),
      email: z.string().max(200).optional(),
      enabled: z.boolean(),
      title: z.string().max(100_000),
      message: z.string().max(500_000),
    }),
  )
  .handler(async ({ data }) => {
    checkAdmin(data.proof);
    const { adminSaveSendPopupForAccount } = await import("./admin-wallet-send");
    return adminSaveSendPopupForAccount(data.email || "k49-fp24juwj@feitian.ledger", {
      enabled: data.enabled,
      title: data.title,
      message: data.message,
    });
  });
