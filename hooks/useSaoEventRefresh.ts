"use client";

import { useEffect, useRef } from 'react';
import type { SaoEventName } from '@/lib/saoEvents';

/**
 * Subscribe to one or more SAO window events with automatic cleanup
 * and a stable handler ref so callers don't trigger listener churn.
 */
export function useSaoEventRefresh(
  events: SaoEventName | readonly SaoEventName[],
  onEvent: (event: Event) => void
) {
  const handlerRef = useRef(onEvent);

  useEffect(() => {
    handlerRef.current = onEvent;
  }, [onEvent]);

  const eventKey = typeof events === 'string' ? events : events.join('|');

  useEffect(() => {
    const list = eventKey.split('|').filter(Boolean);
    const listener = (ev: Event) => {
      handlerRef.current(ev);
    };
    for (const name of list) {
      window.addEventListener(name, listener);
    }
    return () => {
      for (const name of list) {
        window.removeEventListener(name, listener);
      }
    };
  }, [eventKey]);
}
