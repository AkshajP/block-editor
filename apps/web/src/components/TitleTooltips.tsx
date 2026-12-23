"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

/** How long the pointer rests before a tooltip shows, and how soon after
 * one hides the next shows at once. Shared with the Radix provider so
 * every tooltip in the app behaves alike. */
export const TOOLTIP_DELAY = 500;
export const TOOLTIP_SKIP = 300;

/** Where a hovered element's title waits while its tooltip shows (the
 * browser would show its own as well). Restored when the pointer leaves. */
const PARKED = "data-tooltip-title";

interface Shown {
  text: string;
  rect: DOMRect;
}

/** The text an element shows as a tooltip: its `data-tooltip`, or its
 * `title` (parked while shown). */
function tooltipText(el: Element): string | null {
  return el.getAttribute("data-tooltip") || el.getAttribute("title") || el.getAttribute(PARKED);
}

function tooltipHost(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const el = target.closest<HTMLElement>("[title], [data-tooltip], [" + PARKED + "]");
  // An iframe's title names it for screen readers; it isn't a tooltip.
  if (!el || el.tagName === "IFRAME" || el.closest("[data-native-title]")) return null;
  return tooltipText(el) ? el : null;
}

/**
 * Every tooltip in the app, one look: any element with a `title` (or a
 * `data-tooltip`) shows it in the same dark bubble as the shadcn
 * `TooltipContent`, instead of the browser's own. Write tooltips as plain
 * `title` attributes; mounted once, in the root layout.
 */
export function TitleTooltips() {
  const [shown, setShown] = useState<Shown | null>(null);
  const host = useRef<HTMLElement | null>(null);
  /** The host and its titled ancestors, whose titles are parked. */
  const parked = useRef<HTMLElement[]>([]);
  const timer = useRef<number | undefined>(undefined);
  const lastHidden = useRef(0);
  const observer = useRef<MutationObserver | null>(null);

  useEffect(() => {
    const park = (el: HTMLElement) => {
      const title = el.getAttribute("title");
      if (title === null) return;
      el.setAttribute(PARKED, title);
      el.removeAttribute("title");
    };
    const restore = (el: HTMLElement) => {
      const parked = el.getAttribute(PARKED);
      el.removeAttribute(PARKED);
      if (parked !== null && el.isConnected && !el.hasAttribute("title")) el.setAttribute("title", parked);
    };

    const hide = () => {
      window.clearTimeout(timer.current);
      observer.current?.disconnect();
      host.current = null;
      parked.current.forEach(restore);
      parked.current = [];
      setShown((s) => {
        if (s) lastHidden.current = Date.now();
        return null;
      });
    };

    /** Close the bubble but keep the title parked until the pointer leaves,
     * so the browser's own tooltip doesn't take over (after a click, a
     * scroll, Escape). */
    const dismiss = () => {
      window.clearTimeout(timer.current);
      setShown((s) => {
        if (s) lastHidden.current = Date.now();
        return null;
      });
    };

    const show = (el: HTMLElement, immediate: boolean) => {
      if (host.current === el) return;
      hide();
      host.current = el;
      // The browser would fall back to a titled ancestor's tooltip.
      for (let a: HTMLElement | null = el; a; a = a.parentElement) {
        if (a.hasAttribute("title")) {
          park(a);
          parked.current.push(a);
        }
      }
      if (!parked.current.includes(el)) parked.current.push(el);
      // A title set again while shown (a re-render) moves into the bubble.
      observer.current = new MutationObserver(() => {
        if (host.current !== el) return;
        park(el);
        const text = tooltipText(el);
        setShown((s) => (s && text ? { ...s, text } : s));
      });
      observer.current.observe(el, { attributes: true, attributeFilter: ["title", "data-tooltip"] });
      const reveal = () => {
        if (host.current !== el || !el.isConnected) return;
        const text = tooltipText(el);
        if (text) setShown({ text, rect: el.getBoundingClientRect() });
      };
      const soon = immediate || Date.now() - lastHidden.current < TOOLTIP_SKIP;
      if (soon) reveal();
      else timer.current = window.setTimeout(reveal, TOOLTIP_DELAY);
    };

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const el = tooltipHost(e.target);
      if (el) show(el, false);
      else if (host.current && !host.current.contains(e.target as Node)) hide();
    };
    const onOut = (e: PointerEvent) => {
      const el = host.current;
      if (el && !(e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) hide();
    };
    const onFocus = (e: FocusEvent) => {
      const el = tooltipHost(e.target);
      if (el && el.matches(":focus-visible")) show(el, true);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") dismiss();
    };
    const onBlur = (e: FocusEvent) => {
      if (e.target === host.current) hide();
    };

    const opts = { capture: true, passive: true } as const;
    document.addEventListener("pointerover", onOver, opts);
    document.addEventListener("pointerout", onOut, opts);
    document.addEventListener("pointerdown", dismiss, opts);
    document.addEventListener("focusin", onFocus, opts);
    document.addEventListener("focusout", onBlur, opts);
    document.addEventListener("keydown", onKey, opts);
    document.addEventListener("scroll", dismiss, opts);
    window.addEventListener("blur", hide);
    return () => {
      hide();
      document.removeEventListener("pointerover", onOver, opts);
      document.removeEventListener("pointerout", onOut, opts);
      document.removeEventListener("pointerdown", dismiss, opts);
      document.removeEventListener("focusin", onFocus, opts);
      document.removeEventListener("focusout", onBlur, opts);
      document.removeEventListener("keydown", onKey, opts);
      document.removeEventListener("scroll", dismiss, opts);
      window.removeEventListener("blur", hide);
    };
  }, []);

  return shown ? createPortal(<Bubble shown={shown} />, document.body) : null;
}

const GAP = 6;
const MARGIN = 8;

/** The bubble, above the element (below when there's no room), kept on
 * screen. Same look as `TooltipContent`. */
function Bubble({ shown }: { shown: Shown }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; side: "top" | "bottom"; arrow: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { rect } = shown;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const side = rect.top - h - GAP < MARGIN ? "bottom" : "top";
    const center = rect.left + rect.width / 2;
    const left = Math.max(MARGIN, Math.min(window.innerWidth - w - MARGIN, center - w / 2));
    const top = side === "top" ? rect.top - h - GAP : rect.bottom + GAP;
    setPlace({ left, top, side, arrow: Math.max(8, Math.min(w - 8, center - left)) });
  }, [shown]);

  return (
    <div
      ref={ref}
      role="tooltip"
      data-slot="tooltip-content"
      data-side={place?.side}
      className={cn(
        "bg-foreground text-background pointer-events-none fixed z-[100] w-fit max-w-xs rounded-md px-3 py-1.5 text-xs whitespace-pre-line text-balance",
        place ? "animate-in fade-in-0 zoom-in-95" : "invisible"
      )}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0 }}
    >
      {shown.text}
      <span
        aria-hidden
        className="bg-foreground absolute size-2.5 -translate-x-1/2 rotate-45 rounded-[2px]"
        style={{ left: place?.arrow ?? 0, ...(place?.side === "bottom" ? { top: -4 } : { bottom: -4 }) }}
      />
    </div>
  );
}
