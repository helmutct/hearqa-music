/**
 * i18n for music.hearqa.com — en, pt, es. One module, no library.
 *
 * Structure mirrors `hearqa-tv/src/lib/i18n.ts` because `scripts/check-i18n.mjs`
 * is a LINE-BASED parser: each locale block must be exactly
 * `const XX: Dict = {`, uppercase, in the order below, terminated by
 * `const STRINGS`. That check runs FIRST in every build, so a locale can never
 * silently fall back to English in production.
 *
 * The old app had no i18n at all: every string was a hardcoded Portuguese
 * literal in JSX, while the settings screen offered an 8-language picker that
 * only changed the speech-recognition locale. The picker lied.
 *
 * GENERATED from a single key→values table. Edit by adding a complete row — a
 * partial row cannot pass the parity check.
 *
 * ⚠️ WAS 8 LOCALES AND 268 KEYS. The founder asked for three languages, and
 * the engine's removal took 150 keys with it — `station.*` alone was 111, a
 * genre shelf taxonomy looked up from engine data, plus `group.*`, `home.*`,
 * `artist.*` and `auth.*` from screens that no longer exist.
 *
 * ⚠️ AND A KEY REACHES `t()` MORE WAYS THAN AS A BARE LITERAL. A first pass here
 * swept only that shape and deleted `nav.library`, `nav.settings` and the four
 * `voice.status.*` — which `TabBar`/`SideNav` hold as `labelKey` in a data
 * structure and `VoiceStatus` picks with a ternary. The build gate scans the
 * same narrow shape, so it passed; the TAB BAR RENDERED "nav.library" AS TEXT.
 * Opening the app caught it. Anything still spelled in the source stays.
 */

export const LOCALES = ['en', 'pt', 'es'] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  pt: 'Português',
  es: 'Español',
};

type Dict = Record<string, string>;

const EN: Dict = {
  'app.name': 'HearQA Music',
  'nav.search': 'Search',
  'nav.library': 'Library',
  'nav.nowPlaying': 'Now playing',
  'nav.settings': 'Settings',
  'voice.wakeHint': "Turn on voice",
  'voice.listening': "Listening",
  'voice.capturing': "Go ahead",
  'voice.tapToCancel': "Tap to cancel",
  'voice.overlayTitle': "Voice command",
  'voice.tapAnywhereToCancel': "Tap anywhere to cancel",
  'voice.stopListening': "Stop listening",
  'voice.startListening': "Speak",
  'voice.error.sign_in_required': "Sign in to use voice",
  'voice.error.mic_failed': "Couldn’t reach the microphone",
  'voice.error.search_failed': "Search failed — try again",
  'voice.error.not_sure': "I couldn't tell which song you meant — try the name again",
  'voice.error.liked': 'Saved to your library',
  'voice.error.unliked': 'Removed from your library',
  'voice.error.nothing_playing': 'Nothing is playing',
  'voice.error.mic_denied': "Microphone blocked. Allow it in Settings, then tap again.",
  'voice.error.mic_missing': "No microphone found. Connect one and tap again.",
  'voice.error.mic_busy': "Another app is using the microphone. Close it and tap again.",
  'voice.error.mic_unsupported': "This device can't use voice.",
  'voice.error.no_audio': "I can't hear anything — check the mic isn't muted.",
  'voice.error.model_failed': "Voice couldn't load. Check your connection and tap again.",
  'voice.error.connection_lost': "Lost the connection. Tap to start again.",
  'voice.error.asr_error': "Voice stopped responding. Tap to start again.",
  'voice.error.voice_busy': "That's a lot of requests — voice will be back shortly.",
  'voice.error.not_heard': "I didn't catch that — tap and try again",
  'voice.error.plan_limit': "Your plan doesn't include this yet.",
  'voice.error.unknown': "Voice didn't start. Tap to try again.",
  'voice.status.starting': "Getting ready…",
  'voice.status.listening': "Listening…",
  'voice.status.capturing': "Listening to you…",
  'voice.status.thinking': "Thinking…",
  'voice.status.done': "Playing",
  'search.placeholder': 'Search songs, artists…',
  'search.empty': 'Nothing matched that. Try another spelling.',
  'search.outOfBudget': "Today's searches are used up. Music you already have still plays — try again tomorrow.",
  'search.notSure': "I'm not sure I got that. Did you mean one of these?",
  'home.recent': 'Recently played',
  'player.play': 'Play',
  'player.pause': 'Pause',
  'player.next': 'Next',
  'player.previous': 'Previous',
  'player.shuffle': 'Shuffle',
  'player.repeat': 'Repeat',
  'player.repeatOne': 'Repeat one',
  'player.queue': 'Queue',
  'player.controls': 'Playback controls',
  'player.queueEmpty': 'Nothing queued yet.',
  'player.queueLoadingMore': 'Finding more to play…',
  'player.playAll': 'Play all',
  'player.moveUp': 'Move up',
  'player.reorder': 'Drag to reorder',
  'player.moveDown': 'Move down',
  'player.clearQueueConfirm': 'Clear the whole queue?',
  'player.shuffleAll': 'Shuffle',
  'voice.openApp': 'Open {app}',
  'player.starting': 'Starting {name}…',
  'player.stationOf': 'Station · {name}',
  'error.autoplayBlocked': 'Tap play to keep listening — your browser paused playback.',
  'player.addToQueue': 'Add to queue',
  'player.playNext': 'Play next',
  'player.removeFromQueue': 'Remove',
  'player.clearQueue': 'Clear queue',
  'player.lyrics': 'Lyrics',
  'player.expand': 'Expand video',
  'player.lyricsEmpty': 'No lyrics for this one yet.',
  // ⚠️ NÃO é o mesmo que a de cima: esta diz que a BUSCA falhou, não que a
  // música não tem letra. Ver `decisoes-medidas §4.70`.
  'player.lyricsUnavailable': "Couldn't load the lyrics. Try again in a moment.",
  'tier.backgroundCapable': 'Keeps playing in the background',
  'library.title': 'Your library',
  'library.liked': 'Liked songs',
  'library.playlists': 'Playlists',
  'playlist.addTo': 'Add to playlist',
  'playlist.new': 'New playlist',
  'playlist.name': 'Playlist name',
  'playlist.create': 'Create',
  'playlist.added': 'Added',
  'playlist.failed': "Couldn't save that. Try again.",
  'playlist.delete': 'Delete playlist',
  'playlist.deleteConfirm': "Delete this playlist? This can't be undone.",
  'playlist.empty': 'No songs in here yet.',
  'playlist.saveQueue': 'Save queue as playlist',
  'playlist.trackCount': '{n} songs',
  'playlist.rename': 'Rename playlist',
  'playlist.removeTrack': 'Remove from playlist',
  'track.more': 'More',
  'library.empty': 'Nothing saved yet. Tap the heart on a song.',
  'search.showMore': 'Show more',
  'search.allResults': "That's everything for this search — open the artist for their full catalogue.",
  'library.like': 'Like',
  'library.unlike': 'Remove like',
  'auth.signIn': 'Sign in',
  'settings.title': 'Settings',
  'settings.marketsSearch': "Search countries",
  'settings.marketsNone': "No countries match",
  'settings.language': 'Language',
  'error.offline': 'Couldn\'t reach HearQA. Check your connection.',
  'error.playback.unavailable': "This track isn't available any more — trying another version.",
  'error.playback.embedBlocked': "This one can't be played here — trying another version.",
  'error.playback.network': 'Lost the connection. Check your network and try again.',
  'error.playback.decode': "This track wouldn't play on this device — trying another version.",
  'error.playback.gone': "That song is no longer in the queue.",
  'error.playback.unknown': "That didn't play. Trying another version.",
  'error.playback.unknownNext': "That didn't play. Trying the next track.",
  'error.playback.stalled': "That track wouldn't load. Trying the next one.",
  // ⚠️ NÃO É A REDE. Estes dois substituem um `error.playback.network` que
  // mandava conferir a conexão com a conexão boa (ver `playbackError.ts`).
  'error.playback.outOfBudget': "Today's searches are used up. Music you already have still plays — try again tomorrow.",
  'error.playback.nothingFound': 'Nothing matched that. Try another spelling.',
  'error.station.empty': "Couldn't start that station — try another.",
  'station.pickOne': 'Not sure which one you meant — pick one:',
  'error.station.refillFailed': 'Lost the connection, so the station stopped. Tap play to pick it back up.',
  'error.station.exhausted': "That's everything on this station for now — try another.",
  'queue.finished': "That's the end of the list.",
  'error.api.unknown': 'Something went wrong. Please try again.',
  'error.restart': 'Restart the app',
  'error.api.signInRequired': 'Sign in to listen.',
  'error.api.forbidden': "Your plan doesn't include this.",
  'error.api.offline': "Couldn't reach HearQA. Check your connection.",
  'a11y.seek': 'Seek',
  'common.loading': 'Loading…',
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.back': 'Back',
  'common.artist': 'Artist',
};

const PT: Dict = {
  'app.name': 'HearQA Music',
  'nav.search': 'Buscar',
  'nav.library': 'Biblioteca',
  'nav.nowPlaying': 'Tocando agora',
  'nav.settings': 'Configurações',
  'voice.wakeHint': "Ativar voz",
  'voice.listening': "Ouvindo",
  'voice.capturing': "Pode falar",
  'voice.tapToCancel': "Toque para cancelar",
  'voice.overlayTitle': "Comando de voz",
  'voice.tapAnywhereToCancel': "Toque em qualquer lugar para cancelar",
  'voice.stopListening': "Parar de ouvir",
  'voice.startListening': "Falar",
  'voice.error.sign_in_required': "Entre para usar a voz",
  'voice.error.mic_failed': "Não foi possível acessar o microfone",
  'voice.error.search_failed': "A busca falhou — tente de novo",
  'voice.error.not_sure': "Não entendi qual música você quis — diga o nome de novo",
  'voice.error.liked': 'Salvo na sua biblioteca',
  'voice.error.unliked': 'Removido da sua biblioteca',
  'voice.error.nothing_playing': 'Nada tocando',
  'voice.error.mic_denied': "Microfone bloqueado. Permita nas Configurações e toque de novo.",
  'voice.error.mic_missing': "Nenhum microfone encontrado. Conecte um e toque de novo.",
  'voice.error.mic_busy': "Outro app está usando o microfone. Feche-o e toque de novo.",
  'voice.error.mic_unsupported': "Este aparelho não suporta voz.",
  'voice.error.no_audio': "Não estou ouvindo nada — veja se o microfone não está mudo.",
  'voice.error.model_failed': "A voz não carregou. Verifique a conexão e toque de novo.",
  'voice.error.connection_lost': "Conexão perdida. Toque para recomeçar.",
  'voice.error.asr_error': "A voz parou de responder. Toque para recomeçar.",
  'voice.error.voice_busy': "Muitos pedidos seguidos — a voz volta em instantes.",
  'voice.error.not_heard': "Não entendi — toque e tente de novo",
  'voice.error.plan_limit': "Seu plano ainda não inclui isso.",
  'voice.error.unknown': "A voz não iniciou. Toque para tentar de novo.",
  'voice.status.starting': "Preparando…",
  'voice.status.listening': "Ouvindo…",
  'voice.status.capturing': "Ouvindo você…",
  'voice.status.thinking': "Pensando…",
  'voice.status.done': "Tocando",
  'search.placeholder': 'Buscar músicas, artistas…',
  'search.empty': 'Nada encontrado. Tente escrever de outro jeito.',
  'search.outOfBudget': 'As buscas de hoje acabaram. O que já está na fila continua tocando — tente de novo amanhã.',
  'search.notSure': 'Acho que não entendi. Você quis dizer uma destas?',
  'home.recent': 'Tocadas recentemente',
  'player.play': 'Tocar',
  'player.pause': 'Pausar',
  'player.next': 'Próxima',
  'player.previous': 'Anterior',
  'player.shuffle': 'Aleatório',
  'player.repeat': 'Repetir',
  'player.repeatOne': 'Repetir uma',
  'player.queue': 'Fila',
  'player.controls': 'Controles de reprodução',
  'player.queueEmpty': 'Nada na fila ainda.',
  'player.queueLoadingMore': 'Procurando mais para tocar…',
  'player.playAll': 'Tocar tudo',
  'player.moveUp': 'Mover para cima',
  'player.reorder': 'Arraste para reordenar',
  'player.moveDown': 'Mover para baixo',
  'player.clearQueueConfirm': 'Limpar toda a fila?',
  'player.shuffleAll': 'Aleatório',
  'voice.openApp': 'Abrir {app}',
  'player.starting': 'Iniciando {name}…',
  'player.stationOf': 'Estação · {name}',
  'error.autoplayBlocked': 'Toque em play para continuar — seu navegador pausou a reprodução.',
  'player.addToQueue': 'Adicionar à fila',
  'player.playNext': 'Tocar em seguida',
  'player.removeFromQueue': 'Remover',
  'player.clearQueue': 'Limpar fila',
  'player.lyrics': 'Letra',
  'player.expand': 'Expandir vídeo',
  'player.lyricsEmpty': 'Ainda não temos a letra desta.',
  'player.lyricsUnavailable': 'Não deu para buscar a letra agora. Tente de novo.',
  'tier.backgroundCapable': 'Continua tocando em segundo plano',
  'library.title': 'Sua biblioteca',
  'library.liked': 'Músicas curtidas',
  'library.playlists': 'Playlists',
  'playlist.addTo': 'Adicionar à playlist',
  'playlist.new': 'Nova playlist',
  'playlist.name': 'Nome da playlist',
  'playlist.create': 'Criar',
  'playlist.added': 'Adicionada',
  'playlist.failed': 'Não deu para salvar. Tente de novo.',
  'playlist.delete': 'Excluir playlist',
  'playlist.deleteConfirm': 'Excluir esta playlist? Não dá para desfazer.',
  'playlist.empty': 'Nenhuma música aqui ainda.',
  'playlist.saveQueue': 'Salvar fila como playlist',
  'playlist.trackCount': '{n} músicas',
  'playlist.rename': 'Renomear playlist',
  'playlist.removeTrack': 'Remover da playlist',
  'track.more': 'Mais',
  'library.empty': 'Nada salvo ainda. Toque no coração de uma música.',
  'search.showMore': 'Mostrar mais',
  'search.allResults': 'Isso é tudo para esta busca — abra o artista para ver o catálogo completo.',
  'library.like': 'Curtir',
  'library.unlike': 'Descurtir',
  'auth.signIn': 'Entrar',
  'settings.title': 'Configurações',
  'settings.marketsSearch': "Buscar países",
  'settings.marketsNone': "Nenhum país encontrado",
  'settings.language': 'Idioma',
  'error.offline': 'Não foi possível conectar ao HearQA. Verifique sua conexão.',
  'error.playback.unavailable': 'Esta faixa não está mais disponível — tentando outra versão.',
  'error.playback.embedBlocked': 'Esta não pode ser tocada aqui — tentando outra versão.',
  'error.playback.network': 'Conexão perdida. Verifique sua rede e tente de novo.',
  'error.playback.decode': 'Esta faixa não tocou neste aparelho — tentando outra versão.',
  'error.playback.gone': "Essa música não está mais na fila.",
  'error.playback.unknown': 'Não tocou. Tentando outra versão.',
  'error.playback.unknownNext': 'Não tocou. Tentando a próxima faixa.',
  'error.playback.stalled': 'Essa faixa não carregou. Tentando a próxima.',
  'error.playback.outOfBudget': 'As buscas de hoje acabaram. O que já está salvo continua tocando — tente de novo amanhã.',
  'error.playback.nothingFound': 'Nada encontrado. Tente escrever de outro jeito.',
  'error.station.empty': 'Não deu para começar essa estação — tente outra.',
  'station.pickOne': 'Não sei bem qual você quis — escolha uma:',
  'error.station.refillFailed': 'A conexão caiu e a estação parou. Toque em play para retomar.',
  'error.station.exhausted': 'Isso é tudo desta estação por enquanto — tente outra.',
  'queue.finished': 'Chegou ao fim da lista.',
  'error.api.unknown': 'Algo deu errado. Tente novamente.',
  'error.restart': 'Reiniciar o app',
  'error.api.signInRequired': 'Entre para ouvir.',
  'error.api.forbidden': 'Seu plano não inclui isso.',
  'error.api.offline': 'Não foi possível conectar ao HearQA. Verifique sua conexão.',
  'a11y.seek': 'Avançar',
  'common.loading': 'Carregando…',
  'common.cancel': 'Cancelar',
  'common.close': 'Fechar',
  'common.back': 'Voltar',
  'common.artist': 'Artista',
};

const ES: Dict = {
  'app.name': 'HearQA Music',
  'nav.search': 'Buscar',
  'nav.library': 'Biblioteca',
  'nav.nowPlaying': 'Reproduciendo',
  'nav.settings': 'Ajustes',
  'voice.wakeHint': "Activar voz",
  'voice.listening': "Escuchando",
  'voice.capturing': "Adelante",
  'voice.tapToCancel': "Toca para cancelar",
  'voice.overlayTitle': "Comando de voz",
  'voice.tapAnywhereToCancel': "Toca en cualquier lugar para cancelar",
  'voice.stopListening': "Dejar de escuchar",
  'voice.startListening': "Hablar",
  'voice.error.sign_in_required': "Inicia sesión para usar la voz",
  'voice.error.mic_failed': "No se pudo acceder al micrófono",
  'voice.error.search_failed': "La búsqueda falló — inténtalo de nuevo",
  'voice.error.not_sure': "No supe qué canción era — di el nombre otra vez",
  'voice.error.liked': 'Guardado en tu biblioteca',
  'voice.error.unliked': 'Quitado de tu biblioteca',
  'voice.error.nothing_playing': 'No hay nada sonando',
  'voice.error.mic_denied': "Micrófono bloqueado. Permítelo en Ajustes y toca de nuevo.",
  'voice.error.mic_missing': "No se encontró micrófono. Conecta uno y toca de nuevo.",
  'voice.error.mic_busy': "Otra app está usando el micrófono. Ciérrala y toca de nuevo.",
  'voice.error.mic_unsupported': "Este dispositivo no admite voz.",
  'voice.error.no_audio': "No oigo nada — comprueba que el micrófono no esté silenciado.",
  'voice.error.model_failed': "La voz no se cargó. Revisa tu conexión y toca de nuevo.",
  'voice.error.connection_lost': "Se perdió la conexión. Toca para empezar de nuevo.",
  'voice.error.asr_error': "La voz dejó de responder. Toca para empezar de nuevo.",
  'voice.error.voice_busy': "Demasiadas peticiones — la voz volverá en un momento.",
  'voice.error.not_heard': "No te entendí — toca e inténtalo de nuevo",
  'voice.error.plan_limit': "Tu plan aún no incluye esto.",
  'voice.error.unknown': "La voz no se inició. Toca para intentarlo otra vez.",
  'voice.status.starting': "Preparando…",
  'voice.status.listening': "Escuchando…",
  'voice.status.capturing': "Escuchándote…",
  'voice.status.thinking': "Pensando…",
  'voice.status.done': "Reproduciendo",
  'search.placeholder': 'Buscar canciones, artistas…',
  'search.empty': 'No encontramos nada. Prueba otra ortografía.',
  'search.outOfBudget': 'Las búsquedas de hoy se agotaron. Lo que ya está en la cola sigue sonando — inténtalo mañana.',
  'search.notSure': 'Creo que no entendí. ¿Querías decir una de estas?',
  'home.recent': 'Reproducidas hace poco',
  'player.play': 'Reproducir',
  'player.pause': 'Pausar',
  'player.next': 'Siguiente',
  'player.previous': 'Anterior',
  'player.shuffle': 'Aleatorio',
  'player.repeat': 'Repetir',
  'player.repeatOne': 'Repetir una',
  'player.queue': 'Cola',
  'player.controls': 'Controles de reproducción',
  'player.queueEmpty': 'Nada en la cola todavía.',
  'player.queueLoadingMore': 'Buscando más para reproducir…',
  'player.playAll': 'Reproducir todo',
  'player.moveUp': 'Subir',
  'player.reorder': 'Arrastra para reordenar',
  'player.moveDown': 'Bajar',
  'player.clearQueueConfirm': '¿Vaciar toda la cola?',
  'player.shuffleAll': 'Aleatorio',
  'voice.openApp': 'Abrir {app}',
  'player.starting': 'Iniciando {name}…',
  'player.stationOf': 'Estación · {name}',
  'error.autoplayBlocked': 'Toca reproducir para seguir — tu navegador pausó la reproducción.',
  'player.addToQueue': 'Añadir a la cola',
  'player.playNext': 'Reproducir a continuación',
  'player.removeFromQueue': 'Quitar',
  'player.clearQueue': 'Vaciar la cola',
  'player.lyrics': 'Letra',
  'player.expand': 'Ampliar vídeo',
  'player.lyricsEmpty': 'Aún no tenemos la letra de esta.',
  'player.lyricsUnavailable': 'No se pudo cargar la letra. Inténtalo de nuevo.',
  'tier.backgroundCapable': 'Sigue sonando en segundo plano',
  'library.title': 'Tu biblioteca',
  'library.liked': 'Canciones que te gustan',
  'library.playlists': 'Listas',
  'playlist.addTo': 'Añadir a la playlist',
  'playlist.new': 'Nueva playlist',
  'playlist.name': 'Nombre de la playlist',
  'playlist.create': 'Crear',
  'playlist.added': 'Añadida',
  'playlist.failed': 'No se pudo guardar. Inténtalo de nuevo.',
  'playlist.delete': 'Eliminar playlist',
  'playlist.deleteConfirm': '¿Eliminar esta playlist? No se puede deshacer.',
  'playlist.empty': 'Aún no hay canciones aquí.',
  'playlist.saveQueue': 'Guardar cola como playlist',
  'playlist.trackCount': '{n} canciones',
  'playlist.rename': 'Renombrar playlist',
  'playlist.removeTrack': 'Quitar de la playlist',
  'track.more': 'Más',
  'library.empty': 'Nada guardado aún. Toca el corazón de una canción.',
  'search.showMore': 'Mostrar más',
  'search.allResults': 'Esto es todo para esta búsqueda — abre el artista para ver su catálogo completo.',
  'library.like': 'Me gusta',
  'library.unlike': 'Quitar me gusta',
  'auth.signIn': 'Iniciar sesión',
  'settings.title': 'Ajustes',
  'settings.marketsSearch': "Buscar países",
  'settings.marketsNone': "Ningún país coincide",
  'settings.language': 'Idioma',
  'error.offline': 'No se pudo conectar con HearQA. Revisa tu conexión.',
  'error.playback.unavailable': 'Esta canción ya no está disponible — probando otra versión.',
  'error.playback.embedBlocked': 'Esta no se puede reproducir aquí — probando otra versión.',
  'error.playback.network': 'Se perdió la conexión. Revisa tu red e inténtalo de nuevo.',
  'error.playback.decode': 'Esta canción no se reprodujo en este dispositivo — probando otra versión.',
  'error.playback.gone': "Esa canción ya no está en la cola.",
  'error.playback.unknown': 'No se reprodujo. Probando otra versión.',
  'error.playback.unknownNext': 'No se reprodujo. Probando la siguiente.',
  'error.playback.stalled': 'Esa pista no cargó. Probando la siguiente.',
  'error.playback.outOfBudget': 'Las búsquedas de hoy se agotaron. Lo que ya está guardado sigue sonando — inténtalo mañana.',
  'error.playback.nothingFound': 'No encontramos nada. Prueba otra ortografía.',
  'error.station.empty': 'No se pudo iniciar esa estación — prueba otra.',
  'station.pickOne': 'No sé cuál querías — elige una:',
  'error.station.refillFailed': 'Se perdió la conexión y la estación se detuvo. Pulsa play para retomarla.',
  'error.station.exhausted': 'Eso es todo en esta estación por ahora — prueba otra.',
  'queue.finished': 'Ese es el final de la lista.',
  'error.api.unknown': 'Algo salió mal. Inténtalo de nuevo.',
  'error.restart': 'Reiniciar la app',
  'error.api.signInRequired': 'Inicia sesión para escuchar.',
  'error.api.forbidden': 'Tu plan no incluye esto.',
  'error.api.offline': 'No se pudo conectar con HearQA. Comprueba tu conexión.',
  'a11y.seek': 'Buscar',
  'common.loading': 'Cargando…',
  'common.cancel': 'Cancelar',
  'common.close': 'Cerrar',
  'common.back': 'Atrás',
  'common.artist': 'Artista',
};

const STRINGS: Record<Locale, Dict> = {
  en: EN, pt: PT, es: ES,
};

const OVERRIDE_KEY = 'hearqa-music-locale';

function detect(): Locale {
  try {
    const stored = window.localStorage.getItem(OVERRIDE_KEY);
    if (stored && (LOCALES as readonly string[]).includes(stored)) return stored as Locale;
  } catch {
    /* private mode */
  }
  const nav = typeof navigator !== 'undefined' ? navigator.language.slice(0, 2) : 'en';
  return (LOCALES as readonly string[]).includes(nav) ? (nav as Locale) : 'en';
}

let current: Locale = detect();
const listeners = new Set<() => void>();

export function getLocale(): Locale {
  return current;
}

export function setLocale(locale: Locale): void {
  current = locale;
  try {
    window.localStorage.setItem(OVERRIDE_KEY, locale);
  } catch {
    /* private mode */
  }
  document.documentElement.lang = locale;
  for (const fn of listeners) fn();
}

export function subscribeLocale(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Translate. Falls back to English, then to the key itself, so a missing
 *  string is visible in development rather than rendering as blank. */
export function t(key: string, vars?: Record<string, string>): string {
  let out = STRINGS[current][key] ?? EN[key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      out = out.replace(new RegExp('\\{' + name + '\\}', 'g'), value);
    }
  }
  return out;
}
