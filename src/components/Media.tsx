"use client";

import type { MediaType } from "@/lib/types";

export function youtubeId(url: string): string | null {
  const match = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{11})/);
  return match ? match[1] : null;
}

/** Shows a question's media on the big screen with its own controls. */
export function MediaView({
  type,
  url,
  className = "",
  autoPlay = false,
}: {
  type: MediaType;
  url: string;
  className?: string;
  autoPlay?: boolean;
}) {
  if (type === "none" || !url) return null;
  if (type === "image") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt="" className={`max-h-full max-w-full rounded-2xl object-contain shadow-2xl ${className}`} />
    );
  }
  if (type === "audio") {
    return (
      <div className={`glass flex flex-col items-center gap-4 rounded-3xl px-10 py-8 ${className}`}>
        <div className="flex items-end gap-1.5" aria-hidden>
          {[0.5, 0.9, 0.6, 1, 0.7, 0.4, 0.85].map((h, i) => (
            <span
              key={i}
              className="w-2 animate-pulse rounded-full bg-gold"
              style={{ height: `${h * 48}px`, animationDelay: `${i * 0.15}s` }}
            />
          ))}
        </div>
        <audio src={url} controls autoPlay={autoPlay} className="w-[28rem] max-w-full" />
      </div>
    );
  }
  if (type === "video") {
    return (
      <video src={url} controls autoPlay={autoPlay} playsInline className={`max-h-full max-w-full rounded-2xl shadow-2xl ${className}`} />
    );
  }
  const id = youtubeId(url);
  if (!id) return <p className="text-berry-2">Ongeldige YouTube-link</p>;
  return (
    <iframe
      className={`aspect-video h-full max-h-full max-w-full rounded-2xl shadow-2xl ${className}`}
      src={`https://www.youtube-nocookie.com/embed/${id}?rel=0${autoPlay ? "&autoplay=1" : ""}`}
      title="Videofragment"
      allow="autoplay; encrypted-media; picture-in-picture"
      allowFullScreen
    />
  );
}
