export const SAO_EVENTS = {
  USER_UPDATED: 'sao-user-updated',
  FINANCE_UPDATED: 'sao-finance-updated',
  TASKS_UPDATED: 'sao-tasks-updated',
  CALENDAR_UPDATED: 'sao-calendar-updated',
  MENU_UPDATED: 'sao-menu-updated',
  INVENTORY_UPDATED: 'sao-inventory-updated',
  SHOPPING_UPDATED: 'sao-shopping-updated',
  HEALTH_UPDATED: 'sao-health-updated',
  THEME_CHANGED: 'sao-theme-changed',
  FONT_SCALE_CHANGED: 'sao-font-scale-changed',
  WALLPAPER_CHANGED: 'sao-wallpaper-changed',
  LANGUAGE_CHANGED: 'sao-language-changed',
} as const;

export type SaoEventName = (typeof SAO_EVENTS)[keyof typeof SAO_EVENTS];

export function emitSaoEvent<T = unknown>(eventName: SaoEventName, detail?: T): void {
  if (typeof window === 'undefined') return;
  if (detail !== undefined) {
    window.dispatchEvent(new CustomEvent(eventName, { detail }));
  } else {
    window.dispatchEvent(new Event(eventName));
  }
}
