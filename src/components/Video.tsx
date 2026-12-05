import { useEffect, useRef } from 'react';

export function Video({ stream, muted, className }: { stream?: MediaStream; muted?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (v && stream && v.srcObject !== stream) {
      v.srcObject = stream;
      v.play().catch(() => {});
    }
  }, [stream]);
  return <video ref={ref} className={className} autoPlay playsInline muted={muted} />;
}

/** Plays the remote audio on voice calls, where there is no video element. */
export function RemoteAudio({ stream }: { stream?: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const a = ref.current;
    if (a && stream && a.srcObject !== stream) {
      a.srcObject = stream;
      a.play().catch(() => {});
    }
  }, [stream]);
  return <audio ref={ref} autoPlay />;
}
