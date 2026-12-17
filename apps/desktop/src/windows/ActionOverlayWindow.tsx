import React, { useEffect, useRef, useState } from "react";
import type { ActionOverlayEvent } from "@mingor/shared";
import { listenActionOverlay, subscribeAsync } from "../bridge";

interface ActiveOverlayItem {
  event: ActionOverlayEvent;
  expiresAt: number;
}

function splitKeycaps(label: string): string[] {
  return label
    .split("+")
    .map((s) => s.trim())
    .filter(Boolean);
}

function scrollGlyph(dx?: number, dy?: number): string {
  if ((dy ?? 0) < 0) return "↓";
  if ((dy ?? 0) > 0) return "↑";
  if ((dx ?? 0) < 0) return "←";
  return "→";
}

export function ActionOverlayWindow(): React.ReactElement {
  const [points, setPoints] = useState<ActiveOverlayItem[]>([]);
  const [banner, setBanner] = useState<ActiveOverlayItem | null>(null);
  const [edgeGlowUntil, setEdgeGlowUntil] = useState<number>(0);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const prune = () => {
      const t = Date.now();
      setNowMs(t);
      setPoints((prev) => prev.filter((item) => item.expiresAt > t));
      setBanner((prev) => (prev && prev.expiresAt > t ? prev : null));
    };

    const unlisten = subscribeAsync(() =>
      listenActionOverlay((evt) => {
        if (evt.kind === "clear") {
          setPoints([]);
          setBanner(null);
          setEdgeGlowUntil(0);
          return;
        }

        const duration = Math.max(400, Math.min(4800, evt.durationMs || 1400));
        const expiresAt = Date.now() + duration;
        setNowMs(Date.now());
        // Only glow screen edges for active physical input actions (click/scroll/hotkey/type),
        // not passive read-only scans (`inspect` / `focus`), to avoid distracting translucent flashes.
        if (evt.kind !== "inspect" && evt.kind !== "focus") {
          setEdgeGlowUntil((prev) => Math.max(prev, expiresAt));
        }

        if (
          (evt.kind === "click" || evt.kind === "scroll") &&
          typeof evt.nx === "number" &&
          typeof evt.ny === "number"
        ) {
          setPoints((prev) => [...prev.slice(-4), { event: evt, expiresAt }]);
        } else {
          setBanner({ event: evt, expiresAt });
        }

        const tid = window.setTimeout(prune, duration + 60);
        timersRef.current.push(tid);
      }),
    );

    const interval = window.setInterval(prune, 250);
    return () => {
      unlisten();
      window.clearInterval(interval);
      for (const tid of timersRef.current) {
        window.clearTimeout(tid);
      }
      timersRef.current = [];
    };
  }, []);

  const edgeActive = edgeGlowUntil > nowMs;

  return (
    <div className="action-overlay-stage" aria-hidden="true">
      <div className={`overlay-screen-glow ${edgeActive ? "active" : ""}`} />

      {points.map(({ event }) => {
        const leftPct = `${Math.max(1, Math.min(99, (event.nx ?? 0.5) * 100))}%`;
        const topPct = `${Math.max(1, Math.min(99, (event.ny ?? 0.5) * 100))}%`;
        const isScroll = event.kind === "scroll";
        const isRight = event.button === "right";
        const isMulti = (event.count ?? 1) > 1;
        const duration = Math.max(400, Math.min(4800, event.durationMs || 1400));

        return (
          <div
            key={event.id}
            className={`overlay-target-anchor ${isScroll ? "scroll" : "click"} ${isRight ? "right-btn" : ""}`}
            style={{
              left: leftPct,
              top: topPct,
              animationDuration: `${duration}ms`,
            }}
          >
            {isScroll ? (
              <div className="overlay-scroll-pulse">
                <span className="overlay-scroll-arrow">
                  {scrollGlyph(event.deltaX, event.deltaY)}
                </span>
              </div>
            ) : (
              <>
                <span className="overlay-ripple outer" />
                <span
                  className={`overlay-ripple inner ${isMulti ? "double" : ""}`}
                />
                <span className="overlay-reticle-box" />
                <span className="overlay-core-dot" />
              </>
            )}

            <div className="overlay-point-tag">
              <span className="overlay-tag-dot" />
              <span>{event.label}</span>
              {event.detail && (
                <span className="overlay-tag-sub">{event.detail}</span>
              )}
            </div>
          </div>
        );
      })}

      {banner && (
        <div
          key={banner.event.id}
          className={`overlay-hud-banner ${banner.event.kind}`}
        >
          <span className="overlay-banner-beacon" />
          {banner.event.kind === "hotkey" ? (
            <div className="overlay-keycap-row">
              {splitKeycaps(banner.event.label).map((cap, i) => (
                <React.Fragment key={`${cap}-${i}`}>
                  {i > 0 && <span className="overlay-keycap-plus">+</span>}
                  <kbd className="overlay-keycap">{cap}</kbd>
                </React.Fragment>
              ))}
              {banner.event.detail && (
                <span className="overlay-banner-detail">
                  {banner.event.detail}
                </span>
              )}
            </div>
          ) : (
            <div className="overlay-banner-copy">
              <span className="overlay-banner-kind">
                {banner.event.kind === "inspect"
                  ? "UI SCAN"
                  : banner.event.kind === "focus"
                    ? "FOCUS"
                    : banner.event.kind === "scroll"
                      ? "SCROLL"
                      : "INPUT"}
              </span>
              <span className="overlay-banner-label">{banner.event.label}</span>
              {banner.event.detail && (
                <span className="overlay-banner-detail">
                  {banner.event.detail}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
