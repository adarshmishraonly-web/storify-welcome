import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import logo from "@/assets/storify-logo.png";

interface Guest {
  id: string;
  name: string;
  created_at: string;
}

const REVEAL_DELAY_MS = 60_000; // 60 seconds
const VISIBLE_DURATION_MS = 10_000; // 10 seconds
const BATCH_SIZE = 5;
const ROTATE_MS = 3500;

const Display = () => {
  const [guests, setGuests] = useState<Guest[]>([]);
  const [now, setNow] = useState(Date.now());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cursorVisible, setCursorVisible] = useState(true);
  const cursorTimer = useRef<number | null>(null);
  const shownIdsRef = useRef<Set<string>>(new Set());
  const [activeIds, setActiveIds] = useState<Map<string, number>>(new Map()); // id -> shownAt
  const [batchIndex, setBatchIndex] = useState(0);

  // Title
  useEffect(() => {
    document.title = "STORIFY — Live Display";
  }, []);

  // Tick every second
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Initial load + realtime
  useEffect(() => {
    const load = async () => {
      const { data } = await supabase
        .from("guests")
        .select("id, name, created_at")
        .order("created_at", { ascending: true });
      if (data) setGuests(data);
    };
    load();

    const channel = supabase
      .channel("guests-display")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "guests" },
        (payload) => {
          const g = payload.new as Guest;
          setGuests((prev) =>
            prev.some((p) => p.id === g.id) ? prev : [...prev, g]
          );
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Eligible guests: passed the 120s gate AND not yet shown
  const eligibleQueue = useMemo(() => {
    return guests.filter((g) => {
      if (shownIdsRef.current.has(g.id)) return false;
      const created = new Date(g.created_at).getTime();
      return now - created >= REVEAL_DELAY_MS;
    });
  }, [guests, now]);

  // Promote eligible guests into the active display (up to BATCH_SIZE at a time)
  useEffect(() => {
    setActiveIds((prev) => {
      const next = new Map(prev);
      // remove expired
      for (const [id, shownAt] of next) {
        if (now - shownAt >= VISIBLE_DURATION_MS) {
          next.delete(id);
        }
      }
      // add new ones if room
      const room = BATCH_SIZE - next.size;
      if (room > 0) {
        const toAdd = eligibleQueue
          .filter((g) => !next.has(g.id))
          .slice(0, room);
        toAdd.forEach((g) => {
          next.set(g.id, now);
          shownIdsRef.current.add(g.id);
        });
      }
      return next;
    });
  }, [now, eligibleQueue]);

  // Rotate "batch" feel — actually we just trigger a re-render highlight by tracking index
  useEffect(() => {
    const t = setInterval(() => setBatchIndex((i) => i + 1), ROTATE_MS);
    return () => clearInterval(t);
  }, []);

  const activeGuests = useMemo(() => {
    return guests.filter((g) => activeIds.has(g.id));
  }, [guests, activeIds]);

  // Fullscreen handling
  useEffect(() => {
    const onChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const enterFullscreen = async () => {
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      // ignored
    }
  };

  // Cursor auto-hide
  useEffect(() => {
    const reset = () => {
      setCursorVisible(true);
      if (cursorTimer.current) window.clearTimeout(cursorTimer.current);
      cursorTimer.current = window.setTimeout(() => setCursorVisible(false), 3000);
    };
    reset();
    window.addEventListener("mousemove", reset);
    return () => {
      window.removeEventListener("mousemove", reset);
      if (cursorTimer.current) window.clearTimeout(cursorTimer.current);
    };
  }, []);

  return (
    <main
      className={`min-h-screen bg-background relative overflow-hidden flex flex-col items-center ${
        cursorVisible ? "" : "cursor-hidden"
      }`}
    >
      {/* Background glows */}
      <div className="absolute inset-0 bg-radial-glow pointer-events-none" />
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[80vw] h-[40vh] bg-primary/15 blur-[120px] rounded-full pointer-events-none" />
      <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[60vw] h-[30vh] bg-primary/10 blur-[120px] rounded-full pointer-events-none" />

      {/* Fullscreen button */}
      {!isFullscreen && (
        <button
          onClick={enterFullscreen}
          className="absolute top-6 right-6 z-20 bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-semibold uppercase tracking-widest px-5 py-2.5 rounded-md shadow-[0_0_25px_hsl(var(--primary)/0.5)] transition"
        >
          Full Screen
        </button>
      )}

      {/* Logo */}
      <div className="relative z-10 pt-10 md:pt-14">
        <img
          src={logo}
          alt="STORIFY"
          className="h-28 md:h-40 lg:h-48 w-auto logo-glow select-none"
          draggable={false}
        />
      </div>

      {/* Live now */}
      <div className="relative z-10 mt-6 flex items-center gap-3">
        <span className="w-2.5 h-2.5 rounded-full bg-primary animate-pulse-dot shadow-[0_0_12px_hsl(var(--primary))]" />
        <span className="text-xs md:text-sm uppercase tracking-[0.5em] text-foreground/80">
          Live Now
        </span>
      </div>

      {/* Main heading */}
      <h1 className="relative z-10 mt-10 md:mt-14 text-center font-black tracking-tight text-foreground text-glow-soft text-5xl md:text-7xl lg:text-8xl xl:text-9xl leading-[0.95]">
        WELCOME TO <span className="text-primary text-glow-red">THE SHOW</span>
      </h1>

      {/* Welcome note */}
      <p className="relative z-10 mt-6 md:mt-8 text-center text-base md:text-2xl lg:text-3xl text-foreground/70 italic font-light max-w-4xl px-6">
        We are honored to have you here tonight
      </p>

      {/* Names */}
      <section className="relative z-10 mt-auto mb-16 md:mb-24 w-full px-6 min-h-[180px] flex flex-col items-center justify-end">
        {activeGuests.length > 0 && (
          <>
            <div className="text-xs md:text-sm uppercase tracking-[0.5em] text-primary/90 mb-6 text-glow-red">
              Welcome
            </div>
            <div
              key={activeGuests.map((g) => g.id).join("|")}
              className="flex flex-wrap items-center justify-center gap-x-6 md:gap-x-10 gap-y-3 max-w-6xl"
            >
              {activeGuests.map((g, i) => (
                <span
                  key={g.id}
                  className="animate-name-in text-2xl md:text-4xl lg:text-5xl font-bold text-foreground text-glow-soft"
                  style={{ animationDelay: `${i * 120}ms` }}
                >
                  {g.name}
                  {i < activeGuests.length - 1 && (
                    <span className="ml-6 md:ml-10 text-primary/70">|</span>
                  )}
                </span>
              ))}
            </div>
          </>
        )}
      </section>
    </main>
  );
};

export default Display;
