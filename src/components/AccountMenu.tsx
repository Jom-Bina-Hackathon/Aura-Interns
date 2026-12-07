import { useState } from 'react';

/** Three dots: shows who is signed in on this device and lets them sign out (with a confirmation). */
export function AccountMenu({
  who,
  detail,
  onSignOut,
}: {
  who: string;
  detail: string;
  onSignOut: () => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="phone-menu">
      <button
        className="dots-btn"
        aria-label="Account menu"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          setSure(false);
        }}
      >
        <span />
        <span />
        <span />
      </button>
      {open ? (
        <div className="menu-pop" role="menu">
          <div className="menu-info">
            Signed in as <b>{who}</b>
            <br />
            {detail}
          </div>
          {sure ? (
            <>
              <p style={{ fontSize: 15 }}>Sign out of Anchor on this device? You will need the family code to sign in again.</p>
              <button
                className="btn btn-danger btn-block"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await onSignOut();
                }}
              >
                {busy ? 'Signing out…' : 'Yes, sign out'}
              </button>
              <button className="btn btn-ghost btn-block" onClick={() => setSure(false)}>
                Cancel
              </button>
            </>
          ) : (
            <>
              <button className="btn btn-soft btn-block" onClick={() => setSure(true)}>
                Sign out
              </button>
              <button className="btn btn-ghost btn-block" onClick={() => setOpen(false)}>
                Close
              </button>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
