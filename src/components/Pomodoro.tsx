import { useEffect, useMemo, useRef, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Timer,
  Play,
  Pause,
  RotateCcw,
  SkipForward,
  Settings2,
  Volume2,
  VolumeX,
  Vibrate,
} from "lucide-react";

type Mode = "focus" | "short" | "long";

interface Settings {
  focusMin: number;
  shortMin: number;
  longMin: number;
  longEvery: number; // long break after N focus sessions
  sound: boolean;
  vibration: boolean;
  autoStart: boolean;
}

const DEFAULTS: Settings = {
  focusMin: 25,
  shortMin: 5,
  longMin: 15,
  longEvery: 4,
  sound: true,
  vibration: false,
  autoStart: false,
};

const LABELS: Record<Mode, string> = {
  focus: "Focus",
  short: "Short break",
  long: "Long break",
};

interface Task {
  id: string;
  title: string;
  completed: boolean;
  day_index: number;
}

interface Props {
  planId: string;
  tasks: Task[];
}

function clampInt(v: number, min: number, max: number) {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, Math.round(v)));
}

export function Pomodoro({ planId, tasks }: Props) {
  const storageKey = `pomo:${planId}`;
  const settingsKey = `pomo-settings:${planId}`;

  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const durations = useMemo<Record<Mode, number>>(
    () => ({
      focus: settings.focusMin * 60,
      short: settings.shortMin * 60,
      long: settings.longMin * 60,
    }),
    [settings.focusMin, settings.shortMin, settings.longMin],
  );

  const [mode, setMode] = useState<Mode>("focus");
  const [remaining, setRemaining] = useState<number>(DEFAULTS.focusMin * 60);
  const [running, setRunning] = useState(false);
  const [taskId, setTaskId] = useState<string>("");
  const [completedFocus, setCompletedFocus] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  // Track whether user has manually adjusted remaining so we don't stomp it.
  const initializedRef = useRef(false);

  // Load persisted state + settings
  useEffect(() => {
    try {
      const rawSettings = localStorage.getItem(settingsKey);
      if (rawSettings) {
        const parsed = JSON.parse(rawSettings) as Partial<Settings>;
        setSettings({ ...DEFAULTS, ...parsed });
      }
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const s = JSON.parse(raw) as { completedFocus?: number; taskId?: string };
        if (typeof s.completedFocus === "number") setCompletedFocus(s.completedFocus);
        if (typeof s.taskId === "string") setTaskId(s.taskId);
      }
    } catch {
      // ignore
    }
  }, [storageKey, settingsKey]);

  // Sync remaining to current mode's duration when durations change or on mount,
  // but only if not currently running.
  useEffect(() => {
    if (!initializedRef.current) {
      setRemaining(durations[mode]);
      initializedRef.current = true;
      return;
    }
    if (!running) setRemaining(durations[mode]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [durations, mode]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ completedFocus, taskId }));
    } catch {
      // ignore
    }
  }, [storageKey, completedFocus, taskId]);

  useEffect(() => {
    try {
      localStorage.setItem(settingsKey, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settingsKey, settings]);

  useEffect(() => {
    if (!running) {
      if (intervalRef.current) clearInterval(intervalRef.current);
      intervalRef.current = null;
      return;
    }
    intervalRef.current = setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) {
          setRunning(false);
          onSessionEnd();
          return 0;
        }
        return r - 1;
      });
    }, 1000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  function playBeep() {
    if (!settings.sound) return;
    try {
      const AC =
        typeof window !== "undefined"
          ? window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
          : undefined;
      if (!AC) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AC();
      const ctx = audioCtxRef.current;
      const now = ctx.currentTime;
      // Two-tone chime
      [880, 1320].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0, now + i * 0.25);
        gain.gain.linearRampToValueAtTime(0.15, now + i * 0.25 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.25 + 0.35);
        osc.connect(gain).connect(ctx.destination);
        osc.start(now + i * 0.25);
        osc.stop(now + i * 0.25 + 0.4);
      });
    } catch {
      // ignore
    }
  }

  function vibrate() {
    if (!settings.vibration) return;
    try {
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate([200, 100, 200]);
      }
    } catch {
      // ignore
    }
  }

  function switchMode(next: Mode, autoStart = false) {
    setMode(next);
    setRemaining(durations[next]);
    setRunning(autoStart);
  }

  function onSessionEnd() {
    playBeep();
    vibrate();
    try {
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        new Notification(mode === "focus" ? "Focus session done!" : "Break over.", {
          body: mode === "focus" ? "Take a short break." : "Back to work.",
        });
      }
    } catch {
      // ignore
    }
    if (mode === "focus") {
      const next = completedFocus + 1;
      setCompletedFocus(next);
      const goLong = settings.longEvery > 0 && next % settings.longEvery === 0;
      switchMode(goLong ? "long" : "short", settings.autoStart);
    } else {
      switchMode("focus", settings.autoStart);
    }
  }

  function reset() {
    setRunning(false);
    setRemaining(durations[mode]);
  }

  function requestNotify() {
    try {
      if (typeof Notification !== "undefined" && Notification.permission === "default") {
        Notification.requestPermission();
      }
    } catch {
      // ignore
    }
  }

  const min = Math.floor(remaining / 60);
  const sec = remaining % 60;
  const pct = durations[mode] > 0 ? 100 - (remaining / durations[mode]) * 100 : 0;
  const activeTask = tasks.find((t) => t.id === taskId);

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Timer className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold">Pomodoro focus timer</h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-muted-foreground">
            {completedFocus} focus session{completedFocus === 1 ? "" : "s"} today
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2"
            onClick={() => setShowSettings((v) => !v)}
            aria-label="Timer settings"
          >
            <Settings2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {(Object.keys(durations) as Mode[]).map((k) => (
          <button
            key={k}
            onClick={() => switchMode(k)}
            className={`rounded-full px-3 py-1 text-xs transition ${
              mode === k
                ? "bg-primary text-primary-foreground"
                : "border border-border/60 text-muted-foreground hover:text-foreground"
            }`}
          >
            {LABELS[k]} · {Math.round(durations[k] / 60)}m
          </button>
        ))}
      </div>

      <div className="mt-5 flex flex-col items-center">
        <div className="text-6xl font-bold tabular-nums tracking-tight">
          {min.toString().padStart(2, "0")}:{sec.toString().padStart(2, "0")}
        </div>
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="mt-4">
        <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Working on
        </label>
        <select
          value={taskId}
          onChange={(e) => setTaskId(e.target.value)}
          className="mt-1 w-full rounded-md border border-input bg-background px-3 py-1.5 text-sm"
        >
          <option value="">— Pick a task from the plan —</option>
          {tasks
            .filter((t) => !t.completed)
            .map((t) => (
              <option key={t.id} value={t.id}>
                Day {t.day_index}: {t.title}
              </option>
            ))}
        </select>
        {activeTask && (
          <p className="mt-1 text-xs text-muted-foreground">
            Currently focusing on:{" "}
            <span className="font-medium text-foreground">{activeTask.title}</span>
          </p>
        )}
      </div>

      <div className="mt-4 flex gap-2">
        <Button
          className="flex-1"
          onClick={() => {
            requestNotify();
            // Resume audio context on user gesture (mobile browsers require this).
            try {
              audioCtxRef.current?.resume();
            } catch {
              // ignore
            }
            setRunning((r) => !r);
          }}
        >
          {running ? <Pause className="mr-2 h-4 w-4" /> : <Play className="mr-2 h-4 w-4" />}
          {running ? "Pause" : "Start"}
        </Button>
        <Button variant="outline" onClick={reset} aria-label="Reset timer">
          <RotateCcw className="h-4 w-4" />
        </Button>
        <Button variant="outline" onClick={onSessionEnd} aria-label="Skip session">
          <SkipForward className="h-4 w-4" />
        </Button>
      </div>

      {showSettings && (
        <div className="mt-5 rounded-lg border border-border/60 bg-muted/30 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Timer settings
            </h3>
            <button
              onClick={() => setSettings(DEFAULTS)}
              className="text-[11px] text-muted-foreground underline hover:text-foreground"
            >
              Reset defaults
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="grid gap-1">
              <Label htmlFor="focusMin" className="text-[11px]">
                Focus (min)
              </Label>
              <Input
                id="focusMin"
                type="number"
                min={1}
                max={180}
                value={settings.focusMin}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, focusMin: clampInt(Number(e.target.value), 1, 180) }))
                }
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="shortMin" className="text-[11px]">
                Short break
              </Label>
              <Input
                id="shortMin"
                type="number"
                min={1}
                max={60}
                value={settings.shortMin}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, shortMin: clampInt(Number(e.target.value), 1, 60) }))
                }
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="longMin" className="text-[11px]">
                Long break
              </Label>
              <Input
                id="longMin"
                type="number"
                min={1}
                max={120}
                value={settings.longMin}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, longMin: clampInt(Number(e.target.value), 1, 120) }))
                }
              />
            </div>
            <div className="grid gap-1">
              <Label htmlFor="longEvery" className="text-[11px]">
                Long every N
              </Label>
              <Input
                id="longEvery"
                type="number"
                min={2}
                max={12}
                value={settings.longEvery}
                onChange={(e) =>
                  setSettings((s) => ({
                    ...s,
                    longEvery: clampInt(Number(e.target.value), 2, 12),
                  }))
                }
              />
            </div>
          </div>

          <div className="mt-4 grid gap-2">
            <label className="flex items-center justify-between rounded-md border border-border/60 bg-background px-3 py-2">
              <span className="flex items-center gap-2 text-xs">
                {settings.sound ? (
                  <Volume2 className="h-3.5 w-3.5" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
                Chime when a session ends
              </span>
              <Switch
                checked={settings.sound}
                onCheckedChange={(v) => setSettings((s) => ({ ...s, sound: v }))}
              />
            </label>
            <label className="flex items-center justify-between rounded-md border border-border/60 bg-background px-3 py-2">
              <span className="flex items-center gap-2 text-xs">
                <Vibrate className="h-3.5 w-3.5" />
                Vibrate on mobile
              </span>
              <Switch
                checked={settings.vibration}
                onCheckedChange={(v) => setSettings((s) => ({ ...s, vibration: v }))}
              />
            </label>
            <label className="flex items-center justify-between rounded-md border border-border/60 bg-background px-3 py-2">
              <span className="text-xs">Auto-start next session</span>
              <Switch
                checked={settings.autoStart}
                onCheckedChange={(v) => setSettings((s) => ({ ...s, autoStart: v }))}
              />
            </label>
          </div>

          <p className="mt-3 text-[11px] text-muted-foreground">
            Settings save per plan. Changes apply on the next session start or reset.
          </p>
        </div>
      )}
    </Card>
  );
}
