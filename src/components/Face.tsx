import type { Person } from '../types';

export function initials(name: string) {
  const parts = name.replace(/^(mrs?|ms|dr|madam|encik|puan|uncle|aunty)\.?\s+/i, '').split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

/** A person's photo, or a calm initials tile when there is no photo. */
export function Face({ person, className = '', style }: { person?: Pick<Person, 'name' | 'photo' | 'color'>; className?: string; style?: React.CSSProperties }) {
  if (!person) return <div className={`face ${className}`} style={style} aria-hidden="true" />;
  return (
    <div className={`face ${className}`} style={{ background: person.color || 'var(--teal)', ...style }} aria-hidden="true">
      {person.photo ? <img src={person.photo} alt="" /> : <span>{initials(person.name)}</span>}
    </div>
  );
}
