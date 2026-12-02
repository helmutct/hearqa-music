/**
 * React binding for the i18n singleton — re-renders subscribers when the
 * locale changes, without a Context provider.
 */

import { useSyncExternalStore } from 'react';
import { getLocale, subscribeLocale, t } from './i18n';

export function useT(): typeof t {
  useSyncExternalStore(subscribeLocale, getLocale, getLocale);
  return t;
}
