/**
 * Mira, the companion. A simple, friendly 2D face: she blinks, her mouth moves
 * while she speaks, and a soft halo pulses while she listens.
 */
export function MiraFace({ talking, listening, size }: { talking?: boolean; listening?: boolean; size?: number }) {
  return (
    <svg
      className={`mira-svg ${talking ? 'talking' : ''} ${listening ? 'listening' : ''}`}
      viewBox="0 0 120 120"
      style={size ? { width: size, height: size } : undefined}
      role="img"
      aria-label={talking ? 'Mira is speaking' : listening ? 'Mira is listening' : 'Mira'}
    >
      <circle className="halo" cx="60" cy="60" r="56" fill="none" stroke="#0E5A55" strokeWidth="4" />
      <circle cx="60" cy="60" r="50" fill="#0E5A55" />
      <path d="M22 52c4-24 22-36 38-36s34 12 38 36c-10-10-22-16-38-16S32 42 22 52z" fill="#0A4440" />
      <ellipse cx="60" cy="66" rx="34" ry="32" fill="#F3D9C4" />
      <g className="eye">
        <ellipse cx="47" cy="62" rx="4.2" ry="5.2" fill="#16191D" />
      </g>
      <g className="eye">
        <ellipse cx="73" cy="62" rx="4.2" ry="5.2" fill="#16191D" />
      </g>
      <circle cx="40" cy="74" r="5" fill="#E9A898" opacity="0.55" />
      <circle cx="80" cy="74" r="5" fill="#E9A898" opacity="0.55" />
      <ellipse className="mouth" cx="60" cy="80" rx="8" ry="3.2" fill="#9C3B32" />
    </svg>
  );
}

/** Mira with a speech bubble: the caption of what she is saying. */
export function MiraSays({
  text,
  talking,
  listening,
  compact,
  label = 'Mira',
}: {
  text?: string;
  talking?: boolean;
  listening?: boolean;
  compact?: boolean;
  label?: string;
}) {
  return (
    <div className={`mira-row ${compact ? 'compact' : ''}`}>
      <MiraFace talking={talking} listening={listening} />
      {text ? (
        <div className="bubble" role="status" aria-live="polite" key={text}>
          <small>{label}</small>
          {text}
        </div>
      ) : null}
    </div>
  );
}
