/**
 * SageWeave — SVG Logo mark
 * An interlocking "SW" woven lattice with a geometric weave pattern.
 */

interface SageWeaveLogoProps {
  size?: number
  className?: string
  /** Show the wordmark beside the mark */
  withWordmark?: boolean
  /** Wordmark color class */
  wordmarkClass?: string
}

export function SageWeaveLogo({
  size = 32,
  className = '',
  withWordmark = false,
  wordmarkClass = 'text-ink',
}: SageWeaveLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      {/* Logo mark */}
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="SageWeave logo"
      >
        {/* Background square */}
        <rect width="32" height="32" fill="#1A1A1A" />

        {/* Woven grid — horizontal strands */}
        <rect x="4"  y="8"  width="24" height="2.5" fill="#FFCC00" opacity="0.9" />
        <rect x="4"  y="14.75" width="24" height="2.5" fill="#FFCC00" opacity="0.6" />
        <rect x="4"  y="21.5"  width="24" height="2.5" fill="#FFCC00" opacity="0.9" />

        {/* Woven grid — vertical strands (they cross over/under) */}
        <rect x="7"  y="4"  width="2.5" height="24" fill="#F5F0E8" opacity="0.85" />
        <rect x="13.75" y="4"  width="2.5" height="24" fill="#F5F0E8" opacity="0.55" />
        <rect x="20.5"  y="4"  width="2.5" height="24" fill="#F5F0E8" opacity="0.85" />

        {/* Over-under weave: vertical over horizontal at intersections */}
        {/* Col 1 over row 2 */}
        <rect x="7"  y="14.75" width="2.5" height="2.5" fill="#F5F0E8" />
        {/* Col 3 over row 2 */}
        <rect x="20.5" y="14.75" width="2.5" height="2.5" fill="#F5F0E8" />
        {/* Row 1 over col 2 */}
        <rect x="13.75" y="8"    width="2.5" height="2.5" fill="#FFCC00" />
        {/* Row 3 over col 2 */}
        <rect x="13.75" y="21.5" width="2.5" height="2.5" fill="#FFCC00" />

        {/* Corner accent dots */}
        <rect x="4"  y="4"  width="2.5" height="2.5" fill="#FFCC00" opacity="0.4" />
        <rect x="25.5" y="4"  width="2.5" height="2.5" fill="#FFCC00" opacity="0.4" />
        <rect x="4"  y="25.5" width="2.5" height="2.5" fill="#FFCC00" opacity="0.4" />
        <rect x="25.5" y="25.5" width="2.5" height="2.5" fill="#FFCC00" opacity="0.4" />
      </svg>

      {/* Wordmark */}
      {withWordmark && (
        <span
          className={`font-heading font-bold tracking-tight leading-none select-none ${wordmarkClass}`}
          style={{ fontSize: size * 0.56, letterSpacing: '-0.03em' }}
        >
          SageWeave
        </span>
      )}
    </span>
  )
}
