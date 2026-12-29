import React, { useEffect, useRef, useState } from 'react';
import { DanmakuItem } from '../../shared/types';

interface ActiveBullet {
  key: string;
  text: string;
  color: string;
  track: number;
  durationSec: number;
}

interface DanmakuLayerProps {
  items: DanmakuItem[];
  currentTime: number;
  isPlaying: boolean;
  enabled: boolean;
  liveQueue: Array<{ id: string; text: string; color: string }>;
}

const TRACK_COUNT = 8;

export const DanmakuLayer: React.FC<DanmakuLayerProps> = ({
  items,
  currentTime,
  isPlaying,
  enabled,
  liveQueue,
}) => {
  const [bullets, setBullets] = useState<ActiveBullet[]>([]);
  const firedIdsRef = useRef<Set<string>>(new Set());
  const lastTimeRef = useRef<number>(0);
  const trackCursorRef = useRef<number>(0);

  // Reset fired tracking when seeking backwards or switching episode
  useEffect(() => {
    if (Math.abs(currentTime - lastTimeRef.current) > 3.5) {
      firedIdsRef.current.clear();
    }
    lastTimeRef.current = currentTime;
  }, [currentTime]);

  useEffect(() => {
    firedIdsRef.current.clear();
    setBullets([]);
  }, [items]);

  // Trigger scheduled danmaku around current playback timestamp
  useEffect(() => {
    if (!enabled || !isPlaying) return;

    const due = items.filter(
      (d) =>
        !firedIdsRef.current.has(d.id) &&
        d.timeSec >= currentTime - 0.8 &&
        d.timeSec <= currentTime + 0.6
    );

    if (due.length === 0) return;

    const spawned: ActiveBullet[] = due.map((d) => {
      firedIdsRef.current.add(d.id);
      const track = trackCursorRef.current % TRACK_COUNT;
      trackCursorRef.current += 1;
      return {
        key: `${d.id}-${Date.now()}`,
        text: d.text,
        color: d.color || '#ffffff',
        track,
        durationSec: 8.5 + (d.text.length > 15 ? -1 : 0.8),
      };
    });

    setBullets((prev) => [...prev.slice(-45), ...spawned]);
  }, [currentTime, enabled, isPlaying, items]);

  // Trigger instant live danmaku (just sent by user or Watch-Together friend)
  useEffect(() => {
    if (!enabled || liveQueue.length === 0) return;
    const latest = liveQueue[liveQueue.length - 1];
    if (firedIdsRef.current.has(latest.id)) return;
    firedIdsRef.current.add(latest.id);

    const track = trackCursorRef.current % TRACK_COUNT;
    trackCursorRef.current += 1;

    setBullets((prev) => [
      ...prev.slice(-45),
      {
        key: `live-${latest.id}`,
        text: latest.text,
        color: latest.color || '#38bdf8',
        track,
        durationSec: 8.5,
      },
    ]);
  }, [liveQueue, enabled]);

  if (!enabled) return null;

  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none select-none z-10">
      {bullets.map((b) => (
        <div
          key={b.key}
          className="danmaku-bullet text-sm md:text-base"
          style={{
            top: `${8 + b.track * 9}%`,
            color: b.color,
            animationDuration: `${b.durationSec}s`,
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
          onAnimationEnd={() => {
            setBullets((prev) => prev.filter((x) => x.key !== b.key));
          }}
        >
          {b.text}
        </div>
      ))}
    </div>
  );
};
