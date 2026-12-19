import { cn } from "@/lib/utils";

export function K49DeviceIllustration({
  status = "ready",
  compact = false,
  className,
  onSensorClick,
}: {
  status?: "ready" | "waiting" | "signing" | "verified" | "error";
  compact?: boolean;
  className?: string;
  onSensorClick?: () => void;
}) {
  const ledColor =
    status === "error"
      ? "#f43f5e"
      : status === "waiting" || status === "signing"
        ? "#f59e0b"
        : "#10b981";
  const pulsing = status === "waiting" || status === "signing";

  return (
    <div
      onClick={onSensorClick}
      role={onSensorClick ? "button" : undefined}
      tabIndex={onSensorClick ? 0 : undefined}
      onKeyDown={
        onSensorClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSensorClick();
              }
            }
          : undefined
      }
      className={cn(
        "relative select-none",
        compact ? "w-56" : "w-72 sm:w-80",
        onSensorClick ? "cursor-pointer transition-transform active:scale-[0.98]" : "",
        className,
      )}
    >
      <div
        className={cn(
          "pointer-events-none absolute -inset-4 rounded-3xl blur-2xl transition-opacity duration-500",
          pulsing ? "opacity-55" : "opacity-30",
        )}
        style={{ background: `radial-gradient(circle, ${ledColor}35, transparent 70%)` }}
      />
      <svg viewBox="0 0 360 156" className="relative w-full drop-shadow-[0_18px_36px_rgba(0,0,0,0.65)]" aria-hidden="true">
        <defs>
          <linearGradient id="k49-body" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#1d2636" />
            <stop offset="55%" stopColor="#111722" />
            <stop offset="100%" stopColor="#090d14" />
          </linearGradient>
          <linearGradient id="k49-usb" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#d4dce8" />
            <stop offset="45%" stopColor="#94a3b8" />
            <stop offset="100%" stopColor="#64748b" />
          </linearGradient>
          <linearGradient id="k49-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={ledColor} />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
        </defs>

        {/* USB-C / USB-A Metallic Connector */}
        <rect x="14" y="50" width="46" height="56" rx="6" fill="url(#k49-usb)" stroke="#cbd5e1" strokeWidth="1" />
        <rect x="22" y="61" width="12" height="10" rx="2" fill="#334155" />
        <rect x="22" y="85" width="12" height="10" rx="2" fill="#334155" />
        <line x1="56" y1="50" x2="56" y2="106" stroke="#0f172a" strokeWidth="2" />

        {/* Key Alloy Chassis */}
        <rect x="56" y="26" width="276" height="104" rx="22" fill="url(#k49-body)" stroke="#334155" strokeWidth="1.5" />
        <rect x="64" y="34" width="260" height="88" rx="16" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />

        {/* Keychain Ring Hole */}
        <circle cx="308" cy="78" r="10" fill="#06090e" stroke="#475569" strokeWidth="2" />

        {/* Branding Engraving */}
        <text
          x="82"
          y="58"
          fill="#e2e8f0"
          fontSize="12"
          fontWeight="700"
          letterSpacing="0.18em"
          fontFamily="Space Grotesk, sans-serif"
        >
          FEITIAN
        </text>
        <text
          x="82"
          y="75"
          fill="#64748b"
          fontSize="9.5"
          fontWeight="600"
          letterSpacing="0.14em"
          fontFamily="JetBrains Mono, monospace"
        >
          BIOPASS FIDO2 K49
        </text>

        {/* NFC Wave Icon */}
        <g transform="translate(83, 89)" stroke="#475569" strokeWidth="1.8" fill="none" strokeLinecap="round">
          <path d="M0 10a10 10 0 0 1 10-10" />
          <path d="M0 14a14 14 0 0 1 14-14" />
          <circle cx="2" cy="12" r="1.5" fill={ledColor} stroke="none" />
        </g>

        {/* Status LED Bar */}
        <rect
          x="114"
          y="96"
          width="36"
          height="5"
          rx="2.5"
          fill={ledColor}
          className={pulsing ? "animate-pulse" : undefined}
        />

        {/* Capacitive Biometric Fingerprint Sensor */}
        <circle
          cx="236"
          cy="78"
          r="33"
          fill="#070b11"
          stroke="url(#k49-ring)"
          strokeWidth={pulsing ? "3" : "2"}
          className={pulsing ? "animate-pulse" : undefined}
        />
        <g transform="translate(216, 58)" stroke={ledColor} strokeWidth="1.75" fill="none" strokeLinecap="round" opacity="0.9">
          <path d="M12 16c0-4.4 3.6-8 8-8s8 3.6 8 8" />
          <path d="M9.5 21c.5 5.5 2.2 9.2 4.6 12" />
          <path d="M20 14v13c0 3-1 5.6-2.4 7.4" />
          <path d="M26 16c1 5.5.2 10.2-2 15" />
          <path d="M15.5 20c.3 4.8.2 8.6-1.2 12.2" />
          <path d="M14 12.5c1.5-2 3.8-3.2 6.2-3.2 4.4 0 8 3.4 8 7.8 0 4-.6 7-1.7 10.4" />
        </g>
      </svg>
    </div>
  );
}
