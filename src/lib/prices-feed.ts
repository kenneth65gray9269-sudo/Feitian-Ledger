import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export const loadLiveMarkets = createServerFn({ method: "GET" }).handler(async () => {
  const { fetchLiveMarketsServer } = await import("./prices-feed-send");
  return fetchLiveMarketsServer();
});

export const loadLiveChart = createServerFn({ method: "POST" })
  .validator(z.object({ id: z.string().trim().min(1).max(80), days: z.number().min(0.01).max(3660) }))
  .handler(async ({ data }) => {
    const { fetchLiveChartServer } = await import("./prices-feed-send");
    return fetchLiveChartServer(data.id, data.days);
  });
