import { cn } from "@/lib/utils";
import { useSite } from "@/lib/site-store";

export function LogoMark({ className, size = 30 }: { className?: string; size?: number }) {
  const logo = useSite((s) => s.logo);
  if (logo) {
    return (
      <img
        src={logo}
        alt="FEITIAN LEDGER"
        width={size}
        height={size}
        className={cn("shrink-0 rounded-lg object-cover", className)}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <svg
      viewBox="0 0 40 40"
      width={size}
      height={size}
      className={cn("shrink-0", className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="feitian-hex" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#10b981" />
          <stop offset="100%" stopColor="#059669" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="9" fill="#0b131e" stroke="#1e293b" strokeWidth="1.5" />
      <path
        d="M20 7.5 30.5 13.5v13L20 32.5 9.5 26.5v-13L20 7.5Z"
        fill="#071512"
        stroke="url(#feitian-hex)"
        strokeWidth="2"
      />
      <path
        d="M15.5 24.5V15.5h9M15.5 20h6.8"
        fill="none"
        stroke="#edf2f7"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="25.5" cy="24.5" r="2.1" fill="#10b981" />
    </svg>
  );
}

export function LogoWord({ className }: { className?: string }) {
  const brandName = useSite((s) => s.brandName);
  return (
    <span className={cn("flex items-center gap-2.5 font-display text-[15px] font-bold tracking-[0.06em] uppercase", className)}>
      <LogoMark size={30} />
      <span className="flex flex-col leading-none">
        <span>{brandName || "FEITIAN LEDGER"}</span>
        <span className="mt-0.5 font-mono text-[9px] font-medium tracking-[0.18em] text-primary">BIOPASS K49 HSM</span>
      </span>
    </span>
  );
}
