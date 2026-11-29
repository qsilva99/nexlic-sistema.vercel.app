import { useState } from "react";
import { DEFAULT_BRAND_LOGO } from "../data/seed";

interface BrandLogoProps {
  logoUrl?: string;
  companyName?: string;
  surface?: "dark" | "light";
  compact?: boolean;
  className?: string;
}

export function BrandLogo({
  logoUrl,
  companyName = "NEXLIC",
  surface = "dark",
  compact = false,
  className = "",
}: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const customLogo = Boolean(logoUrl && logoUrl.trim().length > 0);
  const src = customLogo && !imgFailed ? logoUrl! : DEFAULT_BRAND_LOGO;

  if (compact) {
    return (
      <div
        className={`w-10 h-10 rounded-xl bg-[#071A3D] border border-[#17366E] flex items-center justify-center overflow-hidden shrink-0 ${className}`}
        title={companyName}
      >
        <img
          src={src}
          alt={companyName}
          onError={() => setImgFailed(true)}
          className="w-8 h-8 object-contain"
        />
      </div>
    );
  }

  // Default dark NEXLIC graphic renders natively on dark navy surfaces;
  // on white paper / PDF headers, frame the default dark logo inside a crisp #041128 plate.
  if (surface === "light") {
    return (
      <div
        className={`inline-flex items-center justify-center overflow-hidden ${
          customLogo && !imgFailed
            ? "rounded-lg bg-white"
            : "rounded-xl bg-[#041128] px-3 py-1.5 border border-[#122B59] [print-color-adjust:exact] [-webkit-print-color-adjust:exact]"
        } ${className}`}
      >
        <img
          src={src}
          alt={companyName}
          onError={() => setImgFailed(true)}
          className="h-10 sm:h-11 w-auto max-w-[200px] object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`inline-flex items-center justify-center overflow-hidden ${
        customLogo && !imgFailed
          ? "rounded-xl bg-white/95 px-3 py-1.5 shadow-sm"
          : "rounded-xl bg-[#041128]"
      } ${className}`}
    >
      <img
        src={src}
        alt={companyName}
        onError={() => setImgFailed(true)}
        className="h-11 sm:h-12 w-auto max-w-[220px] object-contain"
      />
    </div>
  );
}
