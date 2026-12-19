import { Area, AreaChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ChartPoint } from "@/lib/prices";
import { formatUsdFull } from "@/lib/format";

function formatAxisPrice(value: number): string {
  if (!Number.isFinite(value)) return "";
  if (Math.abs(value) < 2) return value.toFixed(6);
  if (Math.abs(value) < 100) return value.toFixed(3);
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function PriceChart({
  data,
  positive,
  advanced = false,
}: {
  data: ChartPoint[];
  positive: boolean;
  advanced?: boolean;
}) {
  const stroke = positive ? "#05d18c" : "#ef4444";
  const rows = data.map((d) => ({ t: d.t, p: d.p }));
  const latest = rows[rows.length - 1]?.p;

  return (
    <div className="relative h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={rows} margin={{ top: 10, right: 6, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="px" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={advanced ? 0.36 : 0.25} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="t"
            tickFormatter={(v: number) =>
              new Date(v).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
            }
            minTickGap={48}
            tick={{ fontSize: 10, fill: "#71717a" }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            dataKey="p"
            orientation="right"
            domain={["auto", "auto"]}
            width={62}
            tickFormatter={formatAxisPrice}
            tick={{ fontSize: 10, fill: "#71717a" }}
            axisLine={false}
            tickLine={false}
          />
          {latest !== undefined ? (
            <ReferenceLine y={latest} stroke="#52525b" strokeDasharray="3 3" strokeWidth={1} />
          ) : null}
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.[0]) return null;
              const row = payload[0].payload as { t: number; p: number };
              return (
                <div className="rounded-md bg-card-elevated px-3 py-2 text-xs shadow-border">
                  <div className="tabular font-medium">{formatUsdFull(row.p)}</div>
                  <div className="mt-0.5 text-muted">{new Date(row.t).toLocaleString()}</div>
                </div>
              );
            }}
          />
          <Area type="monotone" dataKey="p" stroke={stroke} strokeWidth={2} fill="url(#px)" />
        </AreaChart>
      </ResponsiveContainer>
      {latest !== undefined ? (
        <span
          className="pointer-events-none absolute top-1 right-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold text-background tabular"
          style={{ backgroundColor: stroke }}
        >
          {formatAxisPrice(latest)}
        </span>
      ) : null}
    </div>
  );
}
