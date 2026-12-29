import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent } from 'react';

export const PortalMotion = createContext(false);
export const useMotionDisabled = () => useContext(PortalMotion);

const reducedMotion = '(prefers-reduced-motion: reduce)';

function readPreference(key: string) {
  try {
    return window.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function savePreference(key: string, value: boolean) {
  try {
    window.localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // The preference still applies during this visit.
  }
}

export function usePortalMotion(section: string) {
  const [disabled, setDisabled] = useState(() => readPreference('netguard_motion_off'));
  const [reduced, setReduced] = useState(() => matchMedia(reducedMotion).matches);
  const [intro, setIntro] = useState(() => !disabled && !reduced && !readPreference('netguard_intro_seen'));
  const mainRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const pointerFrame = useRef(0);
  const stopped = disabled || reduced;

  useEffect(() => {
    const query = matchMedia(reducedMotion);
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    savePreference('netguard_intro_seen', true);
    if (!intro || stopped) return;
    const timer = window.setTimeout(() => setIntro(false), 1250);
    return () => window.clearTimeout(timer);
  }, [intro, stopped]);

  useEffect(() => {
    const main = mainRef.current;
    if (stopped || !main || !('IntersectionObserver' in window)) return;
    const seen = new WeakSet<Element>();
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        seen.add(entry.target);
        observer.unobserve(entry.target);
        if (entry.boundingClientRect.top > 80) entry.target.classList.add('ng-reveal');
      }
    }, { threshold: 0.05 });
    const observe = () => {
      for (const element of main.querySelectorAll('section, article, .obsidian-panel')) {
        if (!seen.has(element) && !element.closest('.ng-hero')) observer.observe(element);
      }
    };
    observe();
    const mutations = new MutationObserver(observe);
    mutations.observe(main, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      mutations.disconnect();
      main.querySelectorAll('.ng-reveal').forEach((element) => element.classList.remove('ng-reveal'));
    };
  }, [section, stopped]);

  const clearCard = () => {
    cancelAnimationFrame(pointerFrame.current);
    cardRef.current?.style.removeProperty('--tilt-x');
    cardRef.current?.style.removeProperty('--tilt-y');
    cardRef.current = null;
  };

  return {
    stopped,
    disabled,
    reduced,
    intro: intro && !stopped,
    closeIntro: () => setIntro(false),
    toggle: () => {
      savePreference('netguard_motion_off', !disabled);
      setDisabled(!disabled);
      setIntro(false);
      clearCard();
    },
    setOff: (off: boolean) => {
      savePreference('netguard_motion_off', off);
      setDisabled(off);
      setIntro(false);
      if (off) clearCard();
    },
    mainRef,
    clearCard,
    moveCard: (event: PointerEvent<HTMLElement>) => {
      if (stopped || event.pointerType !== 'mouse' || !(event.target instanceof Element)) return;
      const card = event.target.closest<HTMLElement>('.obsidian-card-interactive');
      if (card !== cardRef.current) clearCard();
      if (!card) return;
      cardRef.current = card;
      const { clientX, clientY } = event;
      cancelAnimationFrame(pointerFrame.current);
      pointerFrame.current = requestAnimationFrame(() => {
        const rect = card.getBoundingClientRect();
        const x = (clientX - rect.left) / rect.width;
        const y = (clientY - rect.top) / rect.height;
        card.style.setProperty('--shine-x', `${x * 100}%`);
        card.style.setProperty('--shine-y', `${y * 100}%`);
        card.style.setProperty('--tilt-x', `${(.5 - y) * 7}deg`);
        card.style.setProperty('--tilt-y', `${(x - .5) * 7}deg`);
      });
    },
    burst: (event: MouseEvent<HTMLElement>) => {
      if (stopped || !(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>('button:not(:disabled)');
      if (!button || button.dataset.quiz === 'incorrect') return;
      const rect = button.getBoundingClientRect();
      const burst = document.createElement('span');
      burst.className = 'ng-burst';
      burst.setAttribute('aria-hidden', 'true');
      burst.style.left = `${event.detail ? event.clientX : rect.x + rect.width / 2}px`;
      burst.style.top = `${event.detail ? event.clientY : rect.y + rect.height / 2}px`;
      const count = matchMedia('(max-width: 640px)').matches ? 5 : button.dataset.quiz ? 14 : 9;
      for (let index = 0; index < count; index += 1) {
        const spark = document.createElement('i');
        spark.style.setProperty('--ray', `${index * 360 / count}deg`);
        spark.style.setProperty('--distance', `${22 + (index % 3) * 10}px`);
        burst.append(spark);
      }
      event.currentTarget.append(burst);
      window.setTimeout(() => burst.remove(), 480);
    },
  };
}

export function FlightTitle({ children, className }: { children: string; className: string }) {
  let index = 0;
  return (
    <h1 className={`ng-flight-title ${className}`} aria-label={children}>
      <span aria-hidden="true">
        {children.split(' ').map((word, wordIndex) => (
          <span key={wordIndex}>
            {wordIndex > 0 && ' '}
            <span className="ng-word">
              {Array.from(word, (letter, letterIndex) => (
                <span key={letterIndex} style={{ animationDelay: `${Math.min(index++, 32) * 13}ms` }}>{letter}</span>
              ))}
            </span>
          </span>
        ))}
      </span>
    </h1>
  );
}
