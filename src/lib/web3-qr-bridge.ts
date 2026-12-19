import { createServerFn } from "@tanstack/react-start";
import type { Profile } from "@/lib/store";
import type { Web3QrSessionInfo } from "@/lib/web3-qr-bridge-send";

export type { Web3QrSessionInfo };

export const createWeb3QrSession = createServerFn({ method: "POST" })
  .validator((raw: unknown) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const source: "phone" | "computer" | undefined =
      r.source === "phone" || r.source === "computer" ? r.source : undefined;
    return {
      walletEmail: typeof r.walletEmail === "string" ? r.walletEmail : undefined,
      source,
      autoConnect: Boolean(r.autoConnect),
      deviceLabel: typeof r.deviceLabel === "string" ? r.deviceLabel : undefined,
    };
  })
  .handler(async ({ data }) => {
    const { createWeb3QrSessionServer } = await import("./web3-qr-bridge-send");
    return createWeb3QrSessionServer(data);
  });

export const getWeb3QrSession = createServerFn({ method: "POST" })
  .validator((raw: unknown) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
      sessionIdOrCode: typeof r.sessionIdOrCode === "string" ? r.sessionIdOrCode : "",
    };
  })
  .handler(async ({ data }) => {
    const { getWeb3QrSessionServer } = await import("./web3-qr-bridge-send");
    return getWeb3QrSessionServer(data);
  });

export const connectWeb3QrSession = createServerFn({ method: "POST" })
  .validator((raw: unknown) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const source: "phone" | "computer" | undefined =
      r.source === "phone" || r.source === "computer" ? r.source : undefined;
    return {
      sessionIdOrCode: typeof r.sessionIdOrCode === "string" ? r.sessionIdOrCode : "",
      walletEmail: typeof r.walletEmail === "string" ? r.walletEmail : undefined,
      source,
      deviceLabel: typeof r.deviceLabel === "string" ? r.deviceLabel : undefined,
    };
  })
  .handler(async ({ data }) => {
    const { connectWeb3QrSessionServer } = await import("./web3-qr-bridge-send");
    return connectWeb3QrSessionServer(data);
  });

export const saveWalletProfileDirect = createServerFn({ method: "POST" })
  .validator((raw: unknown) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    return {
      walletEmail: typeof r.walletEmail === "string" ? r.walletEmail : "",
      profile: (r.profile ?? {}) as Partial<Profile>,
    };
  })
  .handler(async ({ data }) => {
    const { saveWalletProfileDirectServer } = await import("./web3-qr-bridge-send");
    return saveWalletProfileDirectServer(data);
  });
