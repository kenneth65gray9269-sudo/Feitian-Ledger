import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const listHardwareVaults = createServerFn({ method: "POST" }).handler(async () => {
  const { listHardwareVaultsServer } = await import("./hardware-key-send");
  return listHardwareVaultsServer();
});

export const enrollHardwareVault = createServerFn({ method: "POST" })
  .validator(
    z.object({
      credentialId: z.string().min(16).max(512),
      keyLabel: z.string().max(60).optional(),
      transports: z.array(z.string().max(24)).max(8).optional(),
      authenticatorDataB64: z.string().max(4096).optional(),
      clientDataB64: z.string().min(16).max(4096),
      requireUv: z.boolean().optional(),
      biometricEnrolled: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { enrollHardwareVaultServer } = await import("./hardware-key-send");
    return enrollHardwareVaultServer(data);
  });

export const unlockHardwareVault = createServerFn({ method: "POST" })
  .validator(
    z.object({
      credentialId: z.string().min(16).max(512),
      authenticatorDataB64: z.string().min(16).max(4096),
      signatureB64: z.string().min(16).max(4096),
      clientDataB64: z.string().min(16).max(4096),
      requireUv: z.boolean().optional(),
      biometricEnrolled: z.boolean().optional(),
      targetWalletEmail: z.string().max(180).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { unlockHardwareVaultServer } = await import("./hardware-key-send");
    return unlockHardwareVaultServer(data);
  });

export const listAccountWallets = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ownerOrWalletEmail: z.string().min(1).max(180),
      token: z.string().max(256).optional(),
      credentialId: z.string().max(512).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { listAccountWalletsServer } = await import("./hardware-key-send");
    return listAccountWalletsServer(data);
  });

export const createAccountSubWallet = createServerFn({ method: "POST" })
  .validator(
    z.object({
      ownerOrWalletEmail: z.string().min(1).max(180),
      token: z.string().max(256).optional(),
      credentialId: z.string().max(512).optional(),
      label: z.string().max(80).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { createAccountSubWalletServer } = await import("./hardware-key-send");
    return createAccountSubWalletServer(data);
  });

export const switchAccountSubWallet = createServerFn({ method: "POST" })
  .validator(
    z.object({
      targetWalletEmail: z.string().min(1).max(180),
      token: z.string().max(256).optional(),
      credentialId: z.string().max(512).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const { switchAccountSubWalletServer } = await import("./hardware-key-send");
    return switchAccountSubWalletServer(data);
  });
