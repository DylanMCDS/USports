"use client";

import clsx from "clsx";
import { useState } from "react";
import { TrackingOverlay, type TrackingOverlayProps } from "./TrackingOverlay";

export type TrackedVideoProps = Omit<TrackingOverlayProps, "video" | "fit" | "className"> & {
  /** One or more sources (first playable wins), e.g. webm then mp4. */
  sources: { src: string; type: string }[];
  /** Muted autoplay in a loop (demo / preview). */
  loop?: boolean;
  autoPlay?: boolean;
  poster?: string;
  /** Accessible description of the clip. */
  label?: string;
  className?: string;
};

/** A `<video>` with the TrackingOverlay on top, same box. Reused by the live console, the demo preview and the summary. */
export function TrackedVideo({ sources, loop, autoPlay, poster, label, className, ...overlay }: TrackedVideoProps) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  return (
    <div className={clsx("relative aspect-video w-full overflow-hidden bg-black", className)}>
      <video
        ref={setVideo}
        data-testid="tracked-video"
        className="absolute inset-0 h-full w-full object-contain"
        playsInline
        muted
        controls
        loop={loop}
        autoPlay={autoPlay}
        poster={poster}
        preload="auto"
        aria-label={label}
      >
        {sources.map((s) => <source key={s.src} src={s.src} type={s.type} />)}
      </video>
      <TrackingOverlay video={video} fit="contain" {...overlay} />
    </div>
  );
}
