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

export type MiraStripMode = 'off' | 'listening' | 'thinking' | 'waiting' | 'speaking';

const MODE_LABEL: Record<MiraStripMode, string> = {
  off: 'Mira is off',
  listening: 'Mira is listening',
  thinking: 'Mira is thinking',
  waiting: 'Mira will say this at the next pause',
  speaking: 'Mira is speaking',
};

/**
 * Mira's place on a call screen: a strip below the video (never over it).
 * Shows clearly whether she is listening, thinking or speaking, what she
 * says, and a quiet tip. The same strip appears on both phones.
 */
export function MiraStrip({
  mode,
  text,
  tip,
  onAsk,
  forName,
}: {
  mode: MiraStripMode;
  text?: string;
  tip?: string;
  onAsk?: () => void;
  /** Set on the caller's screen: "Mira is speaking to Ajju". */
  forName?: string;
}) {
  const label = forName && mode === 'speaking' ? `Mira is speaking to ${forName}` : MODE_LABEL[mode];
  const showText = mode === 'speaking' || mode === 'thinking' || mode === 'waiting' ? text : tip || text;
  return (
    <section className={`mira-strip mode-${mode}`} aria-live="polite" aria-label={label}>
      <div className="mira-strip-face">
        <MiraFace talking={mode === 'speaking'} listening={mode === 'listening'} size={56} />
      </div>
      <div className="mira-strip-body">
        <div className="mira-status">
          {mode === 'speaking' ? (
            <span className="wave" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          ) : mode === 'thinking' ? (
            <span className="dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          ) : mode === 'listening' ? (
            <span className="pulse" aria-hidden="true" />
          ) : null}
          <span>{label}</span>
        </div>
        {showText ? (
          <p className={`mira-text ${mode === 'speaking' ? 'live' : tip && showText === tip ? 'tip' : ''}`} key={showText}>
            {showText}
          </p>
        ) : null}
      </div>
      {onAsk ? (
        <button className="btn btn-primary ask-mira" onClick={onAsk} disabled={mode === 'thinking' || mode === 'waiting' || mode === 'speaking'}>
          Ask Mira
        </button>
      ) : null}
    </section>
  );
}
