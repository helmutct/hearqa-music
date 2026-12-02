import { LOCALES, LOCALE_NAMES, getLocale, setLocale, type Locale } from '../lib/i18n';
import { useT } from '../lib/useT';
import { focusRing, radius, surface } from '../ui/tokens';

/**
 * Settings — the language, and that is all there is to set.
 *
 * ⚠️ TWO ROWS LEFT WITH THE ENGINE. The account row (sign in / sign out) went
 * because there is no account: the library lives on the device and the search
 * budget, not a login, is what protects the YouTube quota. The MARKET picker
 * went with it — its candidate list came from `fetchStations`, which answered
 * "which countries actually have shelves", and there are no shelves. A picker
 * whose options came from our own catalogue cannot outlive the catalogue.
 */
export function SettingsScreen() {
  const t = useT();

  return (
    <div className="space-y-6 px-4 pb-[var(--music-bottom-clearance)] pt-4">
      <h1 className="text-xl font-semibold text-zinc-100">{t('settings.title')}</h1>

      <section className={`${surface.raised} ${radius.card} px-4`}>
        <label className="flex items-center justify-between py-4">
          <span className="text-sm text-zinc-100">{t('settings.language')}</span>
          <select
            value={getLocale()}
            onChange={(e) => setLocale(e.target.value as Locale)}
            // ⚠️ `min-h-[44px]` — MEDIDO a 111x31. `py-1.5` dá 31px, e este é
            // o ÚNICO controlo desta tela: errá-lo não deixa alternativa
            // nenhuma. Um `<select>` nativo abre o selector do sistema, que é
            // a forma certa num telefone — o que faltava era o alvo.
            className={`min-h-[44px] rounded-lg bg-zinc-800 px-3 py-1.5 text-sm text-zinc-100 ${focusRing}`}
          >
            {LOCALES.map((loc) => (
              <option key={loc} value={loc}>
                {LOCALE_NAMES[loc]}
              </option>
            ))}
          </select>
        </label>
      </section>
    </div>
  );
}
