import { useId } from "react";

/**
 * Marca da DApp: um hexágono (bloco da blockchain) com um martelo de leilão.
 * O mesmo desenho é usado no favicon (public/favicon.svg).
 */
export function LogoMark({ size = 40 }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id={`lg-${id}`} x1="6" y1="4" x2="42" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#818cf8" />
          <stop offset="0.55" stopColor="#6366f1" />
          <stop offset="1" stopColor="#8b5cf6" />
        </linearGradient>
        <linearGradient id={`hl-${id}`} x1="24" y1="3" x2="24" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Hexágono com cantos arredondados */}
      <path
        d="M21 3.7a6 6 0 0 1 6 0l13.6 7.85a6 6 0 0 1 3 5.2v15.7a6 6 0 0 1-3 5.2L27 44.3a6 6 0 0 1-6 0L7.4 37.65a6 6 0 0 1-3-5.2v-15.7a6 6 0 0 1 3-5.2z"
        fill={`url(#lg-${id})`}
      />
      <path
        d="M21 3.7a6 6 0 0 1 6 0l13.6 7.85a6 6 0 0 1 3 5.2v4H4.4v-4a6 6 0 0 1 3-5.2z"
        fill={`url(#hl-${id})`}
      />
      {/* Martelo inclinado */}
      <g transform="rotate(-42 24 22)" fill="#fff">
        <rect x="15.5" y="12" width="17" height="8.5" rx="2.4" />
        <rect x="13.8" y="11.2" width="3.2" height="10.1" rx="1.4" opacity="0.85" />
        <rect x="31" y="11.2" width="3.2" height="10.1" rx="1.4" opacity="0.85" />
        <rect x="22.4" y="19.5" width="3.2" height="15" rx="1.6" />
      </g>
      {/* Base onde o martelo bate */}
      <rect x="11.5" y="34.2" width="15" height="4" rx="2" fill="#fff" opacity="0.92" />
    </svg>
  );
}

/** Logo completa: marca + nome. */
export default function Logo({ size = 40, tagline = true }) {
  return (
    <div className="logo">
      <LogoMark size={size} />
      <div className="logo-text">
        <span className="logo-name">
          Leilões <span>Descentralizados</span>
        </span>
        {tagline && <span className="logo-tagline">Contract Factory · Ethereum</span>}
      </div>
    </div>
  );
}
