"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  FocusEvent as ReactFocusEvent,
  ReactNode,
} from "react";
import {
  AnimatePresence,
  animate,
  motion,
  useIsPresent,
  useMotionValue,
  useReducedMotion,
} from "motion/react";
import type { Transition, Variants } from "motion/react";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { motionTokens } from "./date-range-picker-utils/motion-tokens";

export interface DatePickerProps {
  value?: Date | null;
  onChange?: (date: Date) => void;
  label?: string;
  placeholder?: string;
  minDate?: Date;
  maxDate?: Date;
  weekStartsOn?: 0 | 1;
  locale?: string;
  boundary?: () => HTMLElement | null;
  className?: string;
}

type Size = { w: number; h: number };
type Bezier = [number, number, number, number];

const DAY = 864e5;
const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate());
const monthStart = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), 1);
const addDays = (date: Date, amount: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
const addMonths = (date: Date, amount: number) =>
  new Date(date.getFullYear(), date.getMonth() + amount, 1);
const shiftMonths = (date: Date, amount: number) =>
  new Date(
    date.getFullYear(),
    date.getMonth() + amount,
    Math.min(
      date.getDate(),
      new Date(date.getFullYear(), date.getMonth() + amount + 1, 0).getDate(),
    ),
  );
const dayDiff = (a: Date, b: Date) =>
  Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / DAY);
const monthDiff = (a: Date, b: Date) =>
  (a.getFullYear() - b.getFullYear()) * 12 + a.getMonth() - b.getMonth();
const sameDay = (a?: Date | null, b?: Date | null) =>
  Boolean(a && b && dayDiff(a, b) === 0);
const keyOf = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const fromKey = (key: string) => {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
};
const clampDate = (date: Date, min?: Date, max?: Date) =>
  min && dayDiff(date, min) < 0
    ? startOfDay(min)
    : max && dayDiff(date, max) > 0
      ? startOfDay(max)
      : date;

const WEEKDAY_SHORT_ID = ["Mg", "Sn", "Sl", "Rb", "Km", "Jm", "Sb"];

const subscribeToday = (notify: () => void) => {
  let timer = 0;
  const schedule = () => {
    const now = new Date();
    timer = window.setTimeout(
      () => {
        notify();
        schedule();
      },
      addDays(now, 1).getTime() - now.getTime() + 1000,
    );
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") notify();
  };
  schedule();
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", onVisible);
  };
};
const readToday = () => keyOf(new Date());
const serverToday = () => "";

function useToday() {
  const key = useSyncExternalStore(subscribeToday, readToday, serverToday);
  return useMemo(() => (key ? fromKey(key) : undefined), [key]);
}

const noop = () => () => {};
function useReducedFlag() {
  const hydrated = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  return !!useReducedMotion() && hydrated;
}

const { blur } = motionTokens;
const enterEase = [...motionTokens.ease.enter] as Bezier;
const standardEase = [...motionTokens.ease.standard] as Bezier;
const physical = (visualDuration: number, bounce: number): Transition => {
  const root = (2 * Math.PI) / (visualDuration * 1.2);
  return {
    type: "spring",
    stiffness: root * root,
    damping: 2 * (1 - bounce) * root,
    mass: 1,
  };
};
const GROW = physical(0.42, 0.1),
  SHRINK = physical(0.32, 0),
  SLIDE = physical(0.36, 0.06);
const TRIGGER_RADIUS = 10,
  PANEL_RADIUS = 16,
  CELL_SIZE = 36,
  EDGE = 8;

const faceIn: Variants = {
  hidden: { opacity: 0, y: -4, filter: `blur(${blur.soft}px)` },
  shown: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { duration: 0.22, ease: enterEase, delay: 0.05 },
  },
  gone: {
    opacity: 0,
    y: -2,
    filter: `blur(${blur.soft}px)`,
    transition: { duration: 0.1, ease: standardEase },
  },
};
const faceFade: Variants = {
  hidden: { opacity: 0 },
  shown: { opacity: 1, transition: { duration: 0.12 } },
  gone: { opacity: 0, transition: { duration: 0.08 } },
};
const slide: Variants = {
  enter: (direction: number) => ({
    opacity: 0,
    x: direction * 40,
    filter: `blur(${blur.soft}px)`,
  }),
  center: {
    opacity: 1,
    x: 0,
    filter: "blur(0px)",
    transition: {
      x: SLIDE,
      opacity: { duration: 0.2, ease: enterEase },
      filter: { duration: 0.2, ease: enterEase },
    },
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction * -30,
    filter: `blur(${blur.soft}px)`,
    transition: {
      x: SLIDE,
      opacity: { duration: 0.12, ease: standardEase },
      filter: { duration: 0.12, ease: standardEase },
    },
  }),
};
const fade: Variants = {
  enter: { opacity: 0 },
  center: { opacity: 1, transition: { duration: 0.12 } },
  exit: { opacity: 0, transition: { duration: 0.08 } },
};

function MonthFrame({
  children,
  direction,
  reduced,
}: {
  children: ReactNode;
  direction: number;
  reduced: boolean;
}) {
  const present = useIsPresent();
  return (
    <motion.div
      data-current={present || undefined}
      inert={!present || undefined}
      custom={direction}
      variants={reduced ? fade : slide}
      initial="enter"
      animate="center"
      exit="exit"
    >
      {children}
    </motion.div>
  );
}

export function DatePicker({
  value = null,
  onChange,
  label = "Pilih tanggal",
  placeholder = "Pilih tanggal",
  minDate,
  maxDate,
  weekStartsOn = 1,
  locale = "id-ID",
  boundary,
  className,
}: DatePickerProps) {
  const reduced = useReducedFlag();
  const today = useToday();
  const uid = useId();

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<Date>(() =>
    monthStart(value ?? new Date(2026, 0, 1)),
  );
  const [direction, setDirection] = useState(1);
  const [focusKey, setFocusKey] = useState("");

  const formatters = useMemo(
    () => ({
      label: new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
      title: new Intl.DateTimeFormat(locale, {
        month: "long",
        year: "numeric",
      }),
      day: new Intl.DateTimeFormat(locale, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      }),
    }),
    [locale],
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<"trigger" | "day" | null>(null);

  const width = useMotionValue<number | string>("100%"),
    height = useMotionValue<number | string>("100%"),
    radius = useMotionValue(TRIGGER_RADIUS),
    x = useMotionValue(0);
  const sizes = useRef<{ trigger: Size; panel: Size | null }>({
    trigger: { w: 0, h: 0 },
    panel: null,
  });
  const live = useRef({ open: false, reduced: false, ready: false });
  const queued = useRef(false);
  const boundaryRef = useRef(boundary);
  useLayoutEffect(() => {
    boundaryRef.current = boundary;
  }, [boundary]);

  const bounds = useCallback(() => {
    const element = boundaryRef.current?.();
    const viewport = { left: 0, right: document.documentElement.clientWidth };
    if (!element) return viewport;
    const rect = element.getBoundingClientRect();
    return {
      left: Math.max(viewport.left, rect.left),
      right: Math.min(viewport.right, rect.right),
    };
  }, []);

  const update = useCallback(() => {
    queued.current = false;
    const { trigger, panel } = sizes.current,
      state = live.current;
    if (!trigger.w) return;
    const openPanel = state.open && panel ? panel : null;
    const target = openPanel ?? trigger;
    let offset = 0;
    if (openPanel && rootRef.current) {
      const rect = rootRef.current.getBoundingClientRect(),
        box = bounds();
      offset = Math.min(0, box.right - EDGE - (rect.left + openPanel.w));
      offset = Math.max(offset, box.left + EDGE - rect.left);
    }
    const r = openPanel ? PANEL_RADIUS : TRIGGER_RADIUS;
    if (!state.ready || state.reduced) {
      width.jump(target.w);
      height.jump(target.h);
      radius.jump(r);
      x.jump(offset);
      state.ready = true;
      return;
    }
    const spring = openPanel ? GROW : state.open ? GROW : SHRINK;
    animate(width, target.w, spring);
    animate(height, target.h, spring);
    animate(radius, r, spring);
    animate(x, offset, spring);
  }, [bounds, height, radius, width, x]);

  const schedule = useCallback(() => {
    if (queued.current) return;
    queued.current = true;
    queueMicrotask(update);
  }, [update]);

  useLayoutEffect(() => {
    live.current.open = open;
    live.current.reduced = reduced;
    if (!open) sizes.current.panel = null;
    schedule();
  }, [open, reduced, schedule]);

  useLayoutEffect(() => {
    const node = triggerRef.current;
    if (!node) return;
    const read = () => {
      sizes.current.trigger = { w: node.offsetWidth, h: node.offsetHeight };
      schedule();
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, [schedule]);

  useLayoutEffect(() => {
    const node = panelRef.current;
    if (!open || !node) return;
    const read = () => {
      sizes.current.panel = { w: node.offsetWidth, h: node.offsetHeight };
      schedule();
    };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open, schedule]);

  const openPanel = () => {
    if (!today) return;
    const base = value ?? today;
    setView(monthStart(base));
    setDirection(0);
    setFocusKey(keyOf(base));
    pendingFocus.current = "day";
    setOpen(true);
  };

  const close = useCallback((focus: boolean) => {
    if (focus) pendingFocus.current = "trigger";
    setDirection(0);
    setOpen(false);
  }, []);

  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    if (target === "trigger" && !open) {
      pendingFocus.current = null;
      triggerRef.current?.focus({ preventScroll: true });
      return;
    }
    if (target === "day" && open) {
      const node = panelRef.current?.querySelector<HTMLButtonElement>(
        `[data-current] [data-date="${focusKey}"]`,
      );
      if (node) {
        pendingFocus.current = null;
        node.focus({ preventScroll: true });
      }
    }
  }, [focusKey, open, view]);

  useEffect(() => {
    if (!open) return;
    const down = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [close, open]);

  const onRootKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  };
  const onRootBlur = (event: ReactFocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (open && next && !event.currentTarget.contains(next)) close(false);
  };

  const goTo = (next: Date) => {
    const delta = monthDiff(next, view);
    if (!delta) return;
    setDirection(Math.sign(delta));
    setView(next);
  };

  const pick = (date: Date) => {
    onChange?.(date);
    close(true);
  };

  const onDayKey = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    date: Date,
  ) => {
    const weekday = (date.getDay() - weekStartsOn + 7) % 7;
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => addDays(date, -1),
      ArrowRight: () => addDays(date, 1),
      ArrowUp: () => addDays(date, -7),
      ArrowDown: () => addDays(date, 7),
      Home: () => addDays(date, -weekday),
      End: () => addDays(date, 6 - weekday),
      PageUp: () => shiftMonths(date, event.shiftKey ? -12 : -1),
      PageDown: () => shiftMonths(date, event.shiftKey ? 12 : 1),
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    const next = clampDate(move(), minDate, maxDate);
    setFocusKey(keyOf(next));
    pendingFocus.current = "day";
    if (monthDiff(next, view) !== 0) goTo(monthStart(next));
  };

  const first = useMemo(
    () => addDays(view, -((view.getDay() - weekStartsOn + 7) % 7)),
    [view, weekStartsOn],
  );
  const rows = useMemo(
    () =>
      Array.from({ length: 6 }, (_, row) =>
        Array.from({ length: 7 }, (_, col) => addDays(first, row * 7 + col)),
      ),
    [first],
  );

  const tabbable = useMemo(() => {
    if (focusKey && monthDiff(fromKey(focusKey), view) === 0) return focusKey;
    if (value && monthDiff(value, view) === 0) return keyOf(value);
    return keyOf(view);
  }, [focusKey, value, view]);

  const formatSlashDate = (date: Date) =>
    `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
  const displayText = value ? formatSlashDate(value) : placeholder;
  const quiet = open
    ? reduced
      ? { opacity: 0 }
      : { opacity: 0, filter: `blur(${blur.subtle}px)` }
    : { opacity: 1, filter: "blur(0px)" };
  const quietTransition = open
    ? { duration: 0.12, ease: standardEase }
    : { duration: 0.2, ease: enterEase, delay: reduced ? 0 : 0.08 };

  return (
    <motion.div
      ref={rootRef}
      className={[
        "relative w-full",
        open ? "z-60" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      data-open={open || undefined}
      onKeyDown={onRootKey}
      onBlur={onRootBlur}
    >
      <button
        ref={triggerRef}
        type="button"
        className="relative z-10 flex w-full items-center justify-between gap-2 rounded-lg border border-[#E3E6F0] bg-white px-3.5 py-2.5 text-sm text-[#1F2333] transition-colors hover:border-[#3BA4E8] focus-visible:border-[#3BA4E8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3BA4E8]/15 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? `${uid}-panel` : undefined}
        aria-label={`${label}: ${displayText}`}
        disabled={!today}
        inert={open || undefined}
        onClick={openPanel}
      >
        <span className="flex items-center gap-2 min-w-0">
          <motion.span
            className="inline-flex shrink-0 items-center justify-center text-[#3BA4E8]"
            initial={false}
            animate={quiet}
            transition={quietTransition}
          >
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
          </motion.span>
          <motion.span
            className={`truncate ${value ? "font-medium text-[#1F2333]" : "text-[#A5ABBC]"}`}
            initial={false}
            animate={quiet}
            transition={quietTransition}
          >
            {displayText}
          </motion.span>
        </span>
        <motion.span
          className="inline-flex shrink-0 items-center justify-center text-[#6B7185]"
          initial={false}
          animate={quiet}
          transition={quietTransition}
        >
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </motion.span>
      </button>

      <motion.div
        className={`absolute top-0 left-0 overflow-hidden transition-opacity ${
          open
            ? "z-30 pointer-events-auto border border-[#E3E6F0] bg-white opacity-100 shadow-[0_18px_42px_rgba(15,23,42,0.16)]"
            : "z-1 pointer-events-none border border-transparent bg-transparent opacity-0 shadow-none"
        }`}
        style={{ width, height, borderRadius: radius, x }}
      >
        <AnimatePresence>
          {open && today && (
            <motion.div
              key="panel"
              ref={panelRef}
              id={`${uid}-panel`}
              className="w-max bg-white p-3.5 text-[#1F2333]"
              role="dialog"
              aria-label={label}
              exit={{ opacity: 1, transition: { duration: 0.12 } }}
            >
              <motion.div
                variants={reduced ? faceFade : faceIn}
                initial="hidden"
                animate="shown"
                exit="gone"
              >
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#E3E6F0] bg-white text-[#4B5163] transition-colors hover:border-[#BAE6FD] hover:bg-[#F0F9FF] hover:text-[#0284C7] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
                    aria-label="Bulan sebelumnya"
                    onClick={() => goTo(addMonths(view, -1))}
                    disabled={Boolean(minDate && monthDiff(view, minDate) <= 0)}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <p className="text-[13px] font-bold capitalize text-[#1F2333]">
                    {formatters.title.format(view)}
                  </p>
                  <button
                    type="button"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#E3E6F0] bg-white text-[#4B5163] transition-colors hover:border-[#BAE6FD] hover:bg-[#F0F9FF] hover:text-[#0284C7] disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
                    aria-label="Bulan berikutnya"
                    onClick={() => goTo(addMonths(view, 1))}
                    disabled={Boolean(maxDate && monthDiff(view, maxDate) >= 0)}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>

                <div className="overflow-hidden">
                  <AnimatePresence initial={false} mode="popLayout" custom={direction}>
                    <MonthFrame
                      key={keyOf(view)}
                      direction={direction}
                      reduced={reduced}
                    >
                      <div style={{ width: CELL_SIZE * 7 }}>
                        <div
                          role="row"
                          className="grid pb-1 text-center text-[11px] font-semibold text-[#8A90A2]"
                          style={{ gridTemplateColumns: `repeat(7, ${CELL_SIZE}px)` }}
                        >
                          {rows[0].map((date) => (
                            <span key={date.getDay()} role="columnheader">
                              {WEEKDAY_SHORT_ID[date.getDay()]}
                            </span>
                          ))}
                        </div>
                        <div className="flex flex-col">
                          {rows.map((row, rIdx) => (
                            <div
                              key={rIdx}
                              role="row"
                              className="grid"
                              style={{ gridTemplateColumns: `repeat(7, ${CELL_SIZE}px)` }}
                            >
                              {row.map((date) => {
                                if (monthDiff(date, view) !== 0) {
                                  return (
                                    <span
                                      key={keyOf(date)}
                                      style={{ width: CELL_SIZE, height: CELL_SIZE }}
                                    />
                                  );
                                }
                                const key = keyOf(date);
                                const disabled = Boolean(
                                  (minDate && dayDiff(date, minDate) < 0) ||
                                    (maxDate && dayDiff(date, maxDate) > 0),
                                );
                                const selected = sameDay(date, value);
                                const isToday = sameDay(date, today);
                                return (
                                  <span
                                    key={key}
                                    role="gridcell"
                                    className="inline-flex items-center justify-center"
                                    style={{ width: CELL_SIZE, height: CELL_SIZE }}
                                  >
                                    <button
                                      type="button"
                                      data-date={key}
                                      tabIndex={key === tabbable ? 0 : -1}
                                      disabled={disabled}
                                      aria-label={formatters.day.format(date)}
                                      onClick={() => pick(date)}
                                      onKeyDown={(e) => onDayKey(e, date)}
                                      className={`relative inline-flex items-center justify-center rounded-full text-[12.5px] transition-colors ${
                                        disabled
                                          ? "cursor-not-allowed text-[#CBD5E1]"
                                          : selected
                                            ? "cursor-pointer bg-[#0284C7] font-bold text-white shadow-[0_2px_8px_rgba(2,132,199,0.32)]"
                                            : "cursor-pointer font-medium text-[#1F2333] hover:bg-[#EAF5FD] hover:text-[#0284C7]"
                                      }`}
                                      style={{ width: CELL_SIZE - 4, height: CELL_SIZE - 4 }}
                                    >
                                      <span>{date.getDate()}</span>
                                      {isToday && !selected && (
                                        <span className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#0284C7]" />
                                      )}
                                    </button>
                                  </span>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    </MonthFrame>
                  </AnimatePresence>
                </div>

                <div className="mt-2.5 flex items-center justify-between border-t border-[#ECEEF5] pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      const target = clampDate(today, minDate, maxDate);
                      pick(target);
                    }}
                    className="text-[11px] font-semibold text-[#0284C7] hover:underline cursor-pointer"
                  >
                    Hari ini
                  </button>
                  <button
                    type="button"
                    onClick={() => close(true)}
                    className="rounded-lg border border-[#E3E6F0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#4B5163] hover:bg-[#F4F5FA] cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
  );
}

export default DatePicker;

