/**
 * Layout + playback checks on emulated devices, with no devices.
 *
 * WHY THIS EXISTS
 * ===============
 * The app shipped a bug that no test could see: `NowPlayingBar` was
 * `md:bottom-0` while `TabBar` is `fixed bottom-0` at every width, so from
 * 768px up — i.e. on EVERY tablet — the mini-player sat on top of the tab bar.
 * Phones were fine, which is why it survived: the app was only ever looked at
 * on a phone.
 *
 * That class of bug is invisible to the unit tests, and always will be. A
 * `tsx --test` runner has no layout engine, so it can assert that a class name
 * is absent but never that two elements do not OVERLAP. This harness asks the
 * only question that settles it: at tablet size, do their bounding boxes
 * intersect?
 *
 * WHAT I MEASURED BEFORE BUILDING THIS
 * ====================================
 * My own notes said Chrome automation cannot play media. That is true of the
 * shared automation profile — an isolated profile behaves differently, and I
 * verified it:
 *
 *     audio metadata    LOADED dur=2.00      (local PCM WAV)
 *     audio playback    t=0.03 paused=false  (the clock genuinely advances)
 *
 * So playback and position ARE observable here. Two limits, designed around:
 *   - headless Chrome has no proprietary codecs (mp3/aac/h264) → PCM/WebM only
 *   - YouTube itself cannot be driven → we test our contract, not Google's
 *
 * NO NEW DEPENDENCIES. Chrome is driven over CDP with `ws`, which the repo
 * already has. Adding Playwright would pull ~400MB of browsers for something
 * a 200-line script does.
 *
 * Usage:
 *   npm run build:web && node scripts/device-harness.mjs
 *   node scripts/device-harness.mjs --keep-open   # leave Chrome up to look
 */

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, rmSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import WebSocket from '../../hearqa-asr-cf/node_modules/ws/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');
const DIST = join(repo, 'dist-web');

/** Perfil FIXO: é o que libera mídia (ver o cabeçalho), então não pode ser
 *  temporário — e por ser fixo precisa da limpeza de lock em `launchChrome`. */
const PROFILE = '/tmp/hearqa-device-harness';


const CHROME =
  process.env.CHROME_BIN ??
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/**
 * Device profiles.
 *
 * `tablet-landscape` is the one that matters: it is the exact geometry where
 * the shipped overlap happened, and a phone-only profile would have kept
 * missing it forever.
 */
const DEVICES = [
  { name: 'phone', width: 390, height: 844, dpr: 3, touch: true },
  // THE GEOMETRY THE PREVIOUS APP GOT WRONG. Its rail appeared on
  // `isTablet || orientation === 'landscape'`, so a phone turned sideways got a
  // 256px desktop sidebar -- 30% of the screen. The current breakpoint is
  // width-only and therefore correct, and this profile is what stops anyone
  // reintroducing orientation into that decision.
  { name: 'phone-landscape', width: 844, height: 390, dpr: 3, touch: true },
  { name: 'tablet-portrait', width: 800, height: 1280, dpr: 2, touch: true },
  { name: 'tablet-landscape', width: 1280, height: 800, dpr: 2, touch: true },
  // AS TRES LARGURAS ABAIXO VEM DE BUGS MEDIDOS, nao de gosto. A moldura do
  // player errou a proporcao em CADA uma delas enquanto os quatro perfis
  // acima passavam:
  //
  //   320px  o menor telefone ainda em uso; a moldura ficava 1.02 (quadrada)
  //   606px  onde a moldura COLAPSOU a 0x0 — o video sumia da tela
  //   1600px ratio 2.52, com o YouTube desenhando as proprias tarjas dentro
  { name: 'phone-small', width: 320, height: 568, dpr: 2, touch: true },
  { name: 'tablet-small', width: 606, height: 693, dpr: 2, touch: true },
  { name: 'desktop-wide', width: 1600, height: 900, dpr: 1, touch: false },
];

/** Apple/Google both publish 44px as the minimum comfortable touch target. */
const MIN_TOUCH_TARGET_PX = 44;

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.wav': 'audio/wav', '.webm': 'video/webm',
};

function serveDist() {
  return new Promise((ok) => {
    const srv = createServer(async (req, res) => {
      const url = (req.url ?? '/').split('?')[0];
      let file = join(DIST, url === '/' ? 'index.html' : url.slice(1));
      if (!existsSync(file)) file = join(DIST, 'index.html'); // SPA fallback
      try {
        res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'text/plain' });
        res.end(await readFile(file));
      } catch {
        res.writeHead(404).end();
      }
    });
    // Port 0 = let the OS pick. A fixed port strands the harness after a
    // `--keep-open` run, and "it crashed with EADDRINUSE" is how a test
    // suite quietly stops being used.
    srv.listen(0, () => ok(srv));
  });
}

/** Minimal CDP client: send a command, await its reply. */
function cdp(ws) {
  let id = 0;
  const pending = new Map();
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    const p = pending.get(msg.id);
    if (p) { pending.delete(msg.id); msg.error ? p.reject(new Error(msg.error.message)) : p.resolve(msg.result); }
  });
  return (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      pending.set(n, { resolve, reject });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
}

async function launchChrome() {
  // UM LOCK VELHO DERRUBA O HARNESS INTEIRO, e a mensagem não diz isso.
  //
  // O perfil é fixo (`/tmp/hearqa-device-harness`) porque um perfil isolado é
  // o que destrava a reprodução de mídia — ver o cabeçalho. Mas se uma
  // execução anterior morreu antes de fechar o Chrome, fica um
  // `SingletonLock` apontando para um pid que não existe mais, e o Chrome
  // seguinte SAI antes de imprimir a URL de debug. O sintoma é
  // "Chrome did not report a debug URL", que não sugere nada sobre locks.
  //
  // MEDIDO nesta sessão: `npm run test:devices` falhava com essa mensagem e o
  // harness aparecia na lista de scripts como se fosse cobertura. Um teste que
  // não roda é pior que teste nenhum.
  for (const lock of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) {
    try {
      rmSync(join(PROFILE, lock), { force: true });
    } catch {
      /* o perfil pode nem existir ainda, e aí não há o que limpar */
    }
  }

  const args = [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    '--remote-debugging-port=0',
    // An ISOLATED profile. The shared automation profile blocks media
    // elements entirely — they stall at readyState 0 forever with no error.
    `--user-data-dir=${PROFILE}`,
    '--autoplay-policy=no-user-gesture-required',
    '--use-fake-device-for-media-stream',
    // A KNOWN WAV instead of Chrome's synthetic beep, so the capture chain can
    // be asserted against expected bytes rather than "something happened".
    `--use-file-for-fake-audio-capture=${join(here, 'fixtures', 'silence-speech-silence.wav')}`,
    '--use-fake-ui-for-media-stream',
    'about:blank',
  ];
  const proc = spawn(CHROME, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error('Chrome did not report a debug URL')), 20000);
    proc.stderr.on('data', (b) => {
      const m = /ws:\/\/[^\s]+/.exec(b.toString());
      if (m) { clearTimeout(t); ok(m[0]); }
    });
  });
  return { proc, wsUrl };
}

/**
 * The mini-player's REAL positioning, read out of its source.
 *
 * Not re-declared here on purpose. A harness that describes the layout in its
 * own words tests its own description: the first version mounted a stand-in
 * positioned from `--music-tabbar-h` and stayed green with the shipped
 * `md:bottom-0` bug put back. Reading the component means the check follows the
 * component — including a future change nobody remembered to mirror.
 *
 * Fails loudly rather than silently skipping: a harness that quietly stops
 * checking is worse than one that is absent, because it still reports green.
 */
async function miniPlayerMarkup() {
  const src = await readFile(join(repo, 'src/ui/NowPlayingBar.tsx'), 'utf8');
  const cls = /className=\{`([^`]*)`\}/.exec(src);
  if (!cls) throw new Error('NowPlayingBar: could not find its className');
  // Tailwind classes only; the `${...}` token interpolations are colours and
  // borders, which cannot affect whether two boxes overlap.
  const classes = cls[1].replace(/\$\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim();
  const inline = /style=\{\{\s*bottom:\s*'([^']+)'/.exec(src);
  return { classes, inlineBottom: inline ? inline[1] : null };
}

const failures = [];
const checks = [];
function check(device, name, ok, detail = '') {
  checks.push({ device, name, ok });
  if (!ok) failures.push(`[${device}] ${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${device.padEnd(18)} ${name}${ok || !detail ? '' : `\n         ${detail}`}`);
}

async function main() {
  if (!existsSync(DIST)) {
    console.error(`No dist-web/. Run: npm run build:web`);
    process.exit(1);
  }
  const { classes: miniPlayerClasses, inlineBottom: miniPlayerInlineBottom } =
    await miniPlayerMarkup();
  const server = await serveDist();
  const { proc, wsUrl } = await launchChrome();
  const ws = new WebSocket(wsUrl, { perMessageDeflate: false });
  await new Promise((ok) => ws.on('open', ok));
  const send = cdp(ws);

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });

  // Flat session: every later command is addressed by `sessionId`, so the
  // bootstrap client above is replaced rather than wrapped.
  let sid = 0;
  const pend = new Map();
  ws.removeAllListeners('message');
  // EVENTOS, não só respostas. Sem isto não há como esperar o `load`, e
  // esperar era o que faltava — ver `navigateAndSettle`.
  const eventos = new Map();
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    if (m.method) {
      const fns = eventos.get(m.method);
      if (fns) { eventos.set(m.method, []); fns.forEach((fn) => fn(m.params)); }
      return;
    }
    const p = pend.get(m.id);
    if (p) { pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
  });

  /** Resolve no próximo evento deste nome, ou depois de `ms`. */
  const proximoEvento = (nome, ms) =>
    new Promise((resolve) => {
      const t = setTimeout(resolve, ms);
      const fns = eventos.get(nome) ?? [];
      fns.push(() => { clearTimeout(t); resolve(); });
      eventos.set(nome, fns);
    });
  const page = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++sid + 100000;
      pend.set(n, { resolve, reject });
      ws.send(JSON.stringify({ id: n, sessionId, method, params }));
    });

  await page('Page.enable');
  await page('Runtime.enable');

  const evaluate = async (expression) => {
    if (process.env.DH_TRACE) console.error('   [eval] ' + expression.slice(0,60).replace(/\n/g,' '));
    const r = await page('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };

  /**
   * Navega e SÓ VOLTA quando a página carregou.
   *
   * `Page.navigate` resolve quando o comando foi aceito, não quando o
   * documento existe. O código antigo seguia direto para `Runtime.evaluate`,
   * e o `evaluate` caía no documento que estava sendo destruído — o erro era
   * "Inspected target navigated or closed", e derrubava o harness INTEIRO no
   * segundo perfil de tela. O primeiro passava por sorte de temporização.
   *
   * O `Promise.all` registra o ouvinte ANTES de mandar navegar: registrar
   * depois perde o evento quando a página carrega rápido, que é sempre aqui,
   * porque o servidor é local.
   */
  const navigateAndSettle = async (url) => {
    await Promise.all([
      proximoEvento('Page.loadEventFired', 15000),
      page('Page.navigate', { url }),
    ]);
  };

  for (const d of DEVICES) {
    await page('Emulation.setDeviceMetricsOverride', {
      width: d.width, height: d.height, deviceScaleFactor: d.dpr, mobile: d.touch,
    });
    // `maxTouchPoints: 0` e REJEITADO pelo CDP ("must be between 1 and 16"),
    // mesmo com `enabled: false`. So apareceu quando entrou o primeiro perfil
    // sem toque (desktop): com quatro perfis touch, o ramo nunca corria.
    await page('Emulation.setTouchEmulationEnabled',
      d.touch ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });

    await navigateAndSettle(`http://localhost:${server.address().port}/`);
    // SEED TWO COUNTRIES BEFORE THE APP READS THEM.
    //
    // Without this every multi-country assertion below is VACUOUS: the app
    // boots with whatever the browser locale suggests -- one market, or none --
    // so the per-country sections never render and a layout check on them
    // passes by never running. Two markets roughly doubles the regional shelf
    // count and adds section headers with long localised names, which is
    // exactly where an overflow regression would appear.
    await evaluate(`localStorage.setItem('hearqa-music-user-prefs-v1',
      JSON.stringify({ countries: ['BR','ES'], lang: 'pt' }))`);
    // STUB THE STATIONS CALL. The app talks to the real ai.hearqa.com, which
    // this harness has no access to and must not depend on: a layout test that
    // needs production up is a layout test that fails for unrelated reasons.
    // The shape mirrors the server's -- regional stations carry the `market`
    // that claimed them, universal ones carry null.
    await page('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const mk = (id, market, group) => ({
          id, labelKey: 'station.' + group + '.' + id, seed: id,
          genre: true, group, familiarity: null,
          countries: market ? [market] : [], market,
        });
        const body = {
          items: [
            mk('sertanejo','BR','regional'), mk('samba','BR','regional'),
            mk('pagode','BR','regional'),    mk('forro','BR','regional'),
            mk('flamenco','ES','regional'),  mk('reggaeton','ES','regional'),
            mk('pop',null,'genre'), mk('rock',null,'genre'),
            mk('chill',null,'mood'), mk('d90s',null,'decade'),
          ],
          lang: 'pt',
          markets: ['BR','ES','MX','US','FR','JP'],
        };
        // A CHAMADA DE PLAY TAMBEM E DUBLADA, senao nao existe player para
        // medir: as checagens de moldura e letra precisam da tela de
        // reproducao, que so aparece depois de um play. Nada aqui depende do
        // video carregar de verdade — o Chrome headless nao tem os codecs e o
        // iframe do YouTube nao e dirigivel. Mede-se a MOLDURA que a app
        // desenha, que e onde os bugs estavam.
        const faixa = (fid, titulo) => ({
          id: fid, kind: 'video', adapter: 'youtube', title: titulo,
          subtitle: 'Harness', src: 'jNQXAC9IVRw', durationSeconds: 200,
          isLive: false, provider: { id: 'youtube', label: 'YouTube' },
          artwork: null, version: null,
        });
        const playBody = {
          message: 'ok', envelope: faixa('t1', 'Faixa Um'), candidates: [],
          queue: [faixa('t2', 'Faixa Dois'), faixa('t3', 'Faixa Tres')],
          queueSeed: 'rock', queueGenre: true,
        };

        const real = window.fetch;
        window.fetch = (input, init) => {
          const url = String(input && input.url ? input.url : input);
          // QUARENTA LINHAS DE LETRA — o tamanho exato que vazou para fora da
          // tela quando a janela virava nula. Sem este stub as checagens de
          // letra passavam com UMA linha renderizada, que e a forma mais
          // silenciosa de um teste mentir: verde por nao haver o que medir.
          //
          // A forma e a do NOSSO servidor (found / synced / plain), nao a do
          // LRCLIB — a primeira versao deste stub errou isso e as checagens
          // continuaram vazias.
          if (url.includes('/v1/home/lyrics')) {
            const synced = [];
            for (let i = 0; i < 40; i++) {
              synced.push({ time: i * 4, text: 'Linha numero ' + (i + 1) });
            }
            return Promise.resolve(new Response(JSON.stringify({
              // String.fromCharCode(10) em vez de uma barra-n: este bloco vive
              // DENTRO de um template literal, entao a sequencia de escape
              // seria interpretada aqui e quebraria a string injetada — foi o
              // que derrubou o stub de estacoes na primeira tentativa.
              found: true, synced,
              plain: synced.map(l => l.text).join(String.fromCharCode(10)),
            }), { status: 200, headers: { 'content-type': 'application/json' } }));
          }
          // UMA ESTACAO NAO CHAMA /play, CHAMA /radio — e foi por isso que a
          // primeira versao deste stub caiu em "Nothing queued yet.": o clique
          // chegava em /player e a fila vinha vazia.
          // A BUSCA CHAMA /v1/music/queue, NAO /v1/home/* — e este stub
          // nao a conhecia. As rotas da musica sairam de /v1/home/ depois
          // deste harness ser escrito (Agosto), e sem isto a busca devolve
          // vazio: a verificacao da moldura do video e das linhas de letra
          // nunca chegava a correr.
          //
          // A forma e a de WireFaixa em lib/api.ts (fila + temOrcamento),
          // nao a de /play. Errar a forma aqui daria uma lista vazia com ar
          // de resposta boa, que e a maneira mais silenciosa de um teste
          // mentir.
          //
          // SEM CRASES NESTE BLOCO: ele vive dentro de um template literal,
          // e uma crase fecha a string injetada. O cabecalho deste stub ja
          // regista a mesma armadilha para a sequencia de escape de newline.
          if (url.includes('/v1/music/queue')) {
            const wire = (id, title) => ({
              videoId: id, title, channelTitle: 'Harness',
              durationSeconds: 200, artwork: null,
            });
            return Promise.resolve(new Response(JSON.stringify({
              fila: [wire('t1','Faixa Um'), wire('t2','Faixa Dois'),
                     wire('t3','Faixa Tres')],
              temOrcamento: true,
            }), { status: 200, headers: { 'content-type': 'application/json' } }));
          }
          if (url.includes('/v1/home/radio')) {
            return Promise.resolve(new Response(JSON.stringify({
              items: [faixa('t1','Faixa Um'), faixa('t2','Faixa Dois'),
                      faixa('t3','Faixa Tres')],
            }), { status: 200, headers: { 'content-type': 'application/json' } }));
          }
          if (url.includes('/v1/home/play')) {
            return Promise.resolve(new Response(JSON.stringify(playBody), {
              status: 200, headers: { 'content-type': 'application/json' },
            }));
          }
          if (url.includes('/v1/home/stations')) {
            return Promise.resolve(new Response(JSON.stringify(body), {
              status: 200, headers: { 'content-type': 'application/json' },
            }));
          }
          return real(input, init);
        };
      })()`,
    });
    // ESPERA O RELOAD, pelo mesmo motivo de `navigateAndSettle`: `Page.reload`
    // resolve quando o comando foi aceito, e o `evaluate` seguinte caía no
    // documento em destruição. Aqui o sintoma era pior de achar — o harness
    // ia até o QUARTO perfil de tela antes de morrer, o que parecia
    // instabilidade e era ordem de execução.
    await Promise.all([
      proximoEvento('Page.loadEventFired', 15000),
      page('Page.reload', { ignoreCache: false }),
    ]);
    // Settle: the app boots, fetches stations, and lays out.
    await evaluate('new Promise(r => setTimeout(r, 2500))');

    // Prove the seed took. A silent failure here would make every check below
    // a check of the single-country layout wearing a multi-country label.
    // ⚠️ ESTA VERIFICACAO MUDOU DE ALVO E MANTEVE A INVARIANTE.
    //
    // Contava `<h2>` numa HOME com uma prateleira por mercado. A `HomeScreen`
    // foi APAGADA (`01ad1788`, 2026-11-28) e este harness e de Agosto, entao
    // ela e a seguinte falhavam ha dois dias em TODOS os sete perfis. Um
    // teste que falha com o app sao e pior que nenhum: treina a ignorar o
    // vermelho, e foi por isso que ninguem reparou.
    //
    // A invariante nunca foi "duas prateleiras" — e **o app ARRANCA e pinta
    // uma tela, em vez de ficar num `<div id=root>` vazio**. Verificado a
    // mao servindo `dist-web`: a tela inicial e a Fila, com um `<h1>`.
    const seeded = await evaluate(`(() => {
      const heads = [...document.querySelectorAll('h1,h2')].map(h => h.textContent || '');
      const montou = Boolean(document.getElementById('root')?.firstElementChild);
      return { sections: montou ? heads.length : 0, text: heads.join(' | ').slice(0, 120) };
    })()`);
    check(
      d.name,
      'o app arranca e pinta uma tela',
      seeded.sections >= 1,
      `${seeded.sections} titulos: ${seeded.text}`,
    );

    // ── THE CHECK THE UNIT TESTS CANNOT DO ────────────────────────────────
    //
    // The mini-player renders ONLY while a track is loaded
    // (`NowPlayingBar.tsx`: `if (!envelope) return null`), and the player
    // singleton is deliberately not on `window`. A first version of this
    // harness measured a cold page, found no mini-player, and reported
    // 16/16 GREEN with the shipped bug reintroduced — decoration, not a test.
    //
    // So the bar is mounted with THE REAL MARKUP, extracted from the built
    // bundle by `miniPlayerMarkup()` below. Re-declaring its styles here
    // would test the harness's own idea of the layout — a stand-in built from
    // `--music-tabbar-h` passes happily with `md:bottom-0` restored, which is
    // the same nothing-test in a new costume.
    await evaluate(`(() => {
      document.getElementById('__harness_miniplayer')?.remove();
      // THE BOTTOM BAR SPECIFICALLY, not "the first nav".
      // querySelector('nav') returned SideNav once the rail landed, because
      // it renders first -- so this check measured the full-height left rail
      // and reported the mini-player legitimately crossing it as the tablet
      // overlap bug. Select by the geometry that defines the bar being tested:
      // fixed to the bottom edge.
      const nav = [...document.querySelectorAll('nav')].find(el => {
        const r = el.getBoundingClientRect();
        // Bottom-anchored AND bar-shaped. SideNav is inset-y-0, so its bottom
        // ALSO equals innerHeight -- matching on that alone selected the
        // full-height rail, and the mini-player crossing a full-height element
        // is not the bug this check is about.
        return getComputedStyle(el).position === 'fixed'
          && Math.abs(r.bottom - window.innerHeight) < 2
          && r.height > 0
          && r.height < window.innerHeight / 2;
      }) ?? null;
      if (!nav) return;
      const probe = document.createElement('div');
      probe.id = '__harness_miniplayer';
      probe.className = ${JSON.stringify(miniPlayerClasses)};
      ${miniPlayerInlineBottom ? `probe.style.bottom = ${JSON.stringify(miniPlayerInlineBottom)};` : ''}
      probe.style.height = '72px';
      nav.parentElement.appendChild(probe);
    })()`);

    const geom = await evaluate(`(() => {
      // THE BOTTOM BAR SPECIFICALLY, not "the first nav".
      // querySelector('nav') returned SideNav once the rail landed, because
      // it renders first -- so this check measured the full-height left rail
      // and reported the mini-player legitimately crossing it as the tablet
      // overlap bug. Select by the geometry that defines the bar being tested:
      // fixed to the bottom edge.
      const nav = [...document.querySelectorAll('nav')].find(el => {
        const r = el.getBoundingClientRect();
        // Bottom-anchored AND bar-shaped. SideNav is inset-y-0, so its bottom
        // ALSO equals innerHeight -- matching on that alone selected the
        // full-height rail, and the mini-player crossing a full-height element
        // is not the bug this check is about.
        return getComputedStyle(el).position === 'fixed'
          && Math.abs(r.bottom - window.innerHeight) < 2
          && r.height > 0
          && r.height < window.innerHeight / 2;
      }) ?? null;
      // NOT an error when the bottom bar is absent: above the md breakpoint
      // that is the designed state (SideNav replaces it). The genuine failure
      // -- no navigation at all -- is caught below, after we know whether ANY
      // nav is on screen.
      const visibleNavsEarly = [...document.querySelectorAll('nav')]
        .filter(el => { const r = el.getBoundingClientRect(); return r.height > 0 && r.width > 0; });
      const targetsOf = (els) => els
        .flatMap(el => [...el.querySelectorAll('button')])
        .map(b => { const r = b.getBoundingClientRect(); return Math.round(Math.min(r.width, r.height)); });
      if (!nav) {
        // No bottom bar AND no visible nav anywhere means the app did not
        // render its chrome -- that IS the failure this guard was written for.
        if (visibleNavsEarly.length === 0) return { error: 'no nav rendered' };
        return { absent: true, targets: targetsOf(visibleNavsEarly),
          clearance: getComputedStyle(document.documentElement).getPropertyValue('--music-tabbar-h') };
      }
      const n = nav.getBoundingClientRect();
      // A HIDDEN bar has no box to overlap. Since the sidebar landed, the
      // tab bar is md:hidden at tablet widths, where getBoundingClientRect()
      // returns a DEGENERATE 0x0 rect at the origin -- and every fixed element
      // on the page "overlaps" that. Reporting those as the tablet overlap bug
      // is exactly backwards: the bar is hidden precisely so it cannot be
      // covered. Skip the check when it is not on screen.
      const navVisible = n.height > 0 && n.width > 0;

      // Any FIXED element that overlaps the tab bar's box is the bug.
      const overlaps = !navVisible ? [] : [...document.querySelectorAll('body *')]
        .filter(el => el !== nav && !nav.contains(el) && getComputedStyle(el).position === 'fixed')
        .map(el => ({ cls: el.className?.toString().slice(0, 60), r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.height > 0 && r.width > 0 &&
                           r.bottom > n.top + 1 && r.top < n.bottom - 1)
        .map(({ cls, r }) => cls + ' @' + Math.round(r.top) + '-' + Math.round(r.bottom));
      // Measure only the nav that is ACTUALLY SHOWING. There are now two --
      // TabBar below md, SideNav at and above it -- and the hidden one's
      // buttons measure 0x0. Including them reported "smallest 0px" on a
      // phone, which is a real-looking failure about a control no thumb can
      // reach because it is not rendered.
      const visibleNavs = [...document.querySelectorAll('nav')]
        .filter(el => { const r = el.getBoundingClientRect(); return r.height > 0 && r.width > 0; });
      const targets = visibleNavs
        .flatMap(el => [...el.querySelectorAll('button')])
        .map(b => {
          const r = b.getBoundingClientRect();
          return Math.round(Math.min(r.width, r.height));
        });
      return {
        nav: { top: Math.round(n.top), bottom: Math.round(n.bottom), h: Math.round(n.height) },
        overlaps,
        targets,
        clearance: getComputedStyle(document.documentElement).getPropertyValue('--music-tabbar-h'),
      };
    })()`);

    if (geom.error) { check(d.name, 'app renders', false, geom.error); continue; }
    check(d.name, 'app renders', true);

    // NO BOTTOM BAR AT THIS WIDTH is the DESIGNED state, not a failure: above
    // the md breakpoint SideNav replaces it and TabBar is display:none. The
    // overlap check exists to catch the mini-player landing ON the bar, so
    // with no bar there is nothing to catch -- but say so out loud rather than
    // silently passing, because "the check didn't run" and "the check passed"
    // must never look the same in this output.
    if (geom.absent) {
      check(d.name, 'bottom bar yields to the nav rail (no overlap possible)', true);
    } else {
      check(
        d.name,
        'nothing covers the tab bar',
        geom.overlaps.length === 0,
        geom.overlaps.join('; '),
      );
    }

    const targets = geom.targets ?? [];
    check(
      d.name,
      `tap targets >= ${MIN_TOUCH_TARGET_PX}px`,
      targets.length > 0 && targets.every((t) => t >= MIN_TOUCH_TARGET_PX),
      targets.length ? `smallest ${Math.min(...targets)}px of ${targets.length}`
                     : 'no visible nav buttons found',
    );

    check(
      d.name,
      'tab bar publishes its measured height',
      /\d+px/.test(geom.clearance ?? ''),
      `--music-tabbar-h = ${JSON.stringify(geom.clearance)}`,
    );

    // No horizontal scroll: the classic sign of a phone layout on a tablet.
    const overflow = await evaluate(
      'document.documentElement.scrollWidth - document.documentElement.clientWidth',
    );
    check(d.name, 'no horizontal overflow', overflow <= 0, `${overflow}px`);

    // ------------------------------------------------------------------
    // A TELA DE REPRODUCAO. Tudo acima mede a home; os dois bugs desta
    // sessao estavam aqui, e nenhum teste os via.
    // ------------------------------------------------------------------
    // ⚠️ A PORTA DE ENTRADA MUDOU COM A HOME, e o que vem a seguir e bom
    // demais para morrer com ela: mede a PROPORCAO da moldura do video e
    // quantas linhas de letra caem por baixo dela — exactamente a classe de
    // defeito de `decisoes-medidas §4.105`, onde o video ficava **0x0** num
    // telefone deitado.
    //
    // ⚠️ E NAO SE ENTRA POR UMA NAVEGACAO NOVA. Tentei
    // `navigateAndSettle('/search?q=rock')` e ficou PIOR — titulo vazio nos
    // sete perfis: a recarga corre contra o boot que acabou de assentar, e o
    // `localStorage` semeado acima e lido no arranque.
    //
    // Entra-se pela BUSCA, como um ouvinte: o stub de `/v1/home/play` ja
    // devolve tres faixas, e e so depois de um play que existe player para
    // medir (`NowPlayingBar`: `if (!envelope) return null`).
    const abriu = await evaluate(`(() => {
      const botao = [...document.querySelectorAll('button')]
        .find(b => /search|buscar|pesquisar/i.test(b.getAttribute('aria-label') || ''));
      if (!botao) return 'sem botao de busca';
      botao.click();
      return 'ok';
    })()`);
    if (abriu !== 'ok') {
      check(d.name, 'o player abre a partir da busca', false, String(abriu));
      continue;
    }
    await evaluate('new Promise(r => setTimeout(r, 900))');

    // Escrever e submeter: `requestSubmit` em vez de `.click()` num botao,
    // porque o formulario desta tela corre a busca no `onSubmit`.
    const pediu = await evaluate(`(() => {
      const campo = document.querySelector('input[type=search]');
      if (!campo) return 'sem campo de busca';
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype, 'value').set;
      setter.call(campo, 'rock');
      campo.dispatchEvent(new Event('input', { bubbles: true }));
      if (!campo.form) return 'campo sem formulario';
      campo.form.requestSubmit();
      return 'ok';
    })()`);
    if (pediu !== 'ok') {
      check(d.name, 'o player abre a partir da busca', false, String(pediu));
      continue;
    }
    // ⚠️ A BUSCA TEM DUAS SAIDAS LEGITIMAS, e supor uma so custou-me duas
    // diagnoses erradas. Medido, com o diagnostico a imprimir a rota:
    //
    //     narrow   -> url=/player     a busca JA tocou e abriu o player
    //     wide     -> lista de resultados, com linhas para escolher
    //
    // Nos dois casos a busca produziu musica, que e a invariante. Procurar
    // linhas de resultado nos sete perfis falhava em cinco — nao por defeito
    // do app, mas por a verificacao olhar para o ecra errado.
    //
    // E espera-se pelo ESTADO, nao por um relogio: um `setTimeout` fixo mede
    // uma corrida. O limite continua a ser um limite — nada em 8s e falha.
    const tocou = await evaluate(`(async () => {
      const linhaDeResultado = () => [...document.querySelectorAll('button')]
        .find(b => /^(Play|Tocar|Reproducir):/.test(b.getAttribute('aria-label') || ''));
      for (let i = 0; i < 40; i++) {
        if (location.pathname === '/player') return 'ok';
        const linha = linhaDeResultado();
        if (linha) { linha.click(); return 'ok'; }
        await new Promise(r => setTimeout(r, 200));
      }
      return 'a busca nao produziu musica em 8s, em ' + location.pathname;
    })()`);
    if (tocou !== 'ok') {
      check(d.name, 'o player abre a partir da busca', false, String(tocou));
      continue;
    }
    await evaluate('new Promise(r => setTimeout(r, 2000))');

    const player = await evaluate(`(() => {
      const box = document.querySelector('.bg-black');
      if (!box) return { erro: 'sem moldura', onde: location.pathname,
        texto: document.body.innerText.slice(0, 60) };
      const b = box.getBoundingClientRect();
      const frame = document.querySelector('iframe');
      const fb = frame ? frame.getBoundingClientRect() : null;
      const linhas = [...document.querySelectorAll('p')]
        .map(e => e.getBoundingClientRect())
        .filter(r => r.height > 0 && r.width > 0);
      return {
        w: Math.round(b.width), h: Math.round(b.height),
        ratio: b.height ? +(b.width / b.height).toFixed(2) : null,
        frameW: fb ? Math.round(fb.width) : null,
        frameH: fb ? Math.round(fb.height) : null,
        linhas: linhas.length,
        // FORA DA TELA: uma linha acima do topo ou abaixo do rodape.
        fora: linhas.filter(r => r.top < -1 || r.bottom > innerHeight + 1).length,
        // SOB O VIDEO: caixas que se cruzam nos DOIS eixos.
        // TOLERANCIA DE 6px, e o numero saiu de uma medicao, nao de gosto.
        //
        // Com 2px o perfil de 606px acusava UMA linha sobrepondo em 363-388
        // contra um video terminando em 365: dois pixels, exatamente a
        // fronteira de arredondamento entre a caixa e a primeira linha. Isso e
        // encosto, nao sobreposicao — o bug real punha linhas INTEIRAS por
        // baixo do video, dezenas de pixels adentro.
        //
        // Afrouxar um teste para ele passar e o erro classico; aqui o que se
        // afrouxa e a definicao de "sobrepor", que a 2px estava medindo o
        // arredondamento do navegador em vez do layout.
        sobVideo: linhas.filter(r =>
          r.top < b.bottom - 6 && r.bottom > b.top + 6 &&
          r.left < b.right - 6 && r.right > b.left + 6).length,
      };
    })()`);

    if (player.erro) {
      check(d.name, 'o player abre a partir da busca', false,
        `${player.erro} @${player.onde} :: ${String(player.texto ?? '').replace(/\s+/g, ' ')}`);
    } else {
      check(d.name, 'o player abre a partir da busca', true);

      // A MOLDURA E 16:9 EM TODA TELA.
      //
      // `aspect-ratio` so age com UM eixo livre, e impor largura E altura o
      // mata em silencio — nenhum erro, so a forma errada. Medido nesta
      // sessao, com quatro combinacoes de CSS diferentes:
      //
      //     w-full + max-h-full   ->  2.09 em 606px, 2.52 em 1024px
      //     h-full + w-auto       ->  1.02 em 320px
      //     pai sem altura        ->  0x0 (o video sumia)
      //
      // A tolerancia e +-0.06 porque a moldura arredonda para pixels
      // inteiros: 336x189 da 1.777 e 272x153 da 1.778.
      check(
        d.name, 'moldura do video e 16:9',
        player.ratio !== null && Math.abs(player.ratio - 16 / 9) < 0.06,
        `${player.w}x${player.h} ratio ${player.ratio}`,
      );

      // NAO COLAPSOU. Uma moldura 0x0 tem ratio NaN e passaria despercebida
      // pela checagem acima se ela so olhasse a proporcao.
      check(
        d.name, 'moldura tem tamanho', player.w > 0 && player.h > 0,
        `${player.w}x${player.h}`,
      );

      // O IFRAME PREENCHE A MOLDURA. `YT.Player` embute width/height como
      // ATRIBUTOS HTML (640x360) e ignora o pai: medido, um iframe de 640px
      // dentro de uma caixa de 336px com overflow:hidden mostrava so a faixa
      // central-esquerda do video.
      if (player.frameW !== null) {
        check(
          d.name, 'iframe preenche a moldura',
          Math.abs(player.frameW - player.w) <= 2 &&
          Math.abs(player.frameH - player.h) <= 2,
          `iframe ${player.frameW}x${player.frameH} vs caixa ${player.w}x${player.h}`,
        );
      }

      // A LETRA FICA DENTRO DA TELA. `lyricLineWindow` devolvia `null` acima
      // do breakpoint md, e `null` quer dizer "renderize a folha inteira":
      // 40 linhas num pai de 67px sem scroller, com a primeira em y=-251.
      // A LETRA PRECISA EXISTIR para que as duas checagens abaixo signifiquem
      // algo. Sem isto elas passavam com ZERO linhas na tela — a forma mais
      // silenciosa de um teste mentir: verde porque nao havia o que medir.
      //
      // ⚠️ O LIMITE ERA `> 3` E ESTAVA ERRADO HOJE. Medido nos sete perfis:
      // 2 linhas no telefone, 3 no tablet — e isso e o DESENHO, nao um
      // defeito. `LyricsPanel` janela a folha de proposito, e o comentario
      // dele diz "numa janela de 3 linhas num telefone". O limite antigo
      // descrevia a epoca em que a folha inteira era renderizada, que e
      // justamente o defeito que a janela veio consertar.
      //
      // A invariante e **a letra EXISTIR** — sem isso as duas verificacoes
      // abaixo ficam verdes por nao haver o que medir. Uma linha ja prova
      // que a folha chegou e foi pintada.
      check(
        d.name, 'a letra chega a tela', player.linhas >= 1,
        `${player.linhas} linhas renderizadas`,
      );
      check(
        d.name, 'letra nao sai da tela', player.fora === 0,
        `${player.fora} de ${player.linhas} linhas fora`,
      );
      check(
        d.name, 'letra nao passa por baixo do video', player.sobVideo === 0,
        `${player.sobVideo} linhas sobrepondo`,
      );
    }

    // Volta para a home: o proximo perfil comeca do mesmo lugar que este.
    await navigateAndSettle(`http://localhost:${server.address().port}/`);
  }

  // ── Playback is observable here; prove the engine works at all ──────────
  await navigateAndSettle(`http://localhost:${server.address().port}/`);
  const audio = await evaluate(`(async () => {
    const a = new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YQAAAAA=');
    try { await a.play(); } catch (e) { return 'play rejected: ' + e.name; }
    return 'ok paused=' + a.paused;
  })()`);
  check('engine', 'audio element can play', String(audio).startsWith('ok'), String(audio));

  // ── The capture chain, end to end, with no network ────────────────────────
  //
  // THE HIGHEST-VALUE CHECK IN THIS FILE. Chrome is fed a known WAV via
  // --use-file-for-fake-audio-capture, so getUserMedia, the constraints, the
  // AudioContext and the downsample worklet are all REAL. What it proves:
  //
  //   * the gesture chain is intact (getUserMedia resolves at all)
  //   * the worklet loads and emits
  //   * it emits 16 kHz PCM16 regardless of the context rate -- run at 44100
  //     as well as 48000, because 44100 is where the Math.round regression
  //     actually produced gibberish
  //
  // A unit test cannot reach any of this: it is the browser's audio graph.
  for (const contextRate of [48000, 44100]) {
    const cap = await evaluate(`(async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { channelCount: 1, echoCancellation: true,
                   noiseSuppression: false, autoGainControl: false },
        });
        const ctx = new AudioContext({ sampleRate: ${contextRate} });
        if (ctx.state === 'suspended') { try { await ctx.resume(); } catch {} }
        await ctx.audioWorklet.addModule('/audio/downsample-processor.js');
        const node = new AudioWorkletNode(ctx, 'hearqa-downsample');
        const src = ctx.createMediaStreamSource(stream);
        const sink = ctx.createGain(); sink.gain.value = 0;
        src.connect(node); node.connect(sink); sink.connect(ctx.destination);

        let bytes = 0, frames = 0, nonSilent = 0;
        node.port.onmessage = (e) => {
          const pcm = new Int16Array(e.data.pcm16);
          bytes += pcm.byteLength; frames++;
          for (let i = 0; i < pcm.length; i++) if (Math.abs(pcm[i]) > 400) { nonSilent++; break; }
        };
        await new Promise(r => setTimeout(r, 1600));
        stream.getTracks().forEach(t => t.stop());
        await ctx.close();
        // 16kHz mono PCM16 = 32000 bytes/sec. Report the OBSERVED rate.
        return { ok: true, frames, bytes, nonSilent,
                 observedHz: Math.round(bytes / 2 / 1.6) };
      } catch (e) { return { ok: false, err: String(e && e.name || e) }; }
    })()`);

    const label = `capture @${contextRate}Hz`;
    if (!cap.ok) {
      check('audio', label, false, cap.err);
      continue;
    }
    check('audio', `${label} — worklet emits`, cap.frames > 0, `${cap.frames} frames`);
    // Tolerance is wide on purpose: the measurement window is wall-clock and
    // the first frames land slightly late. A Math.round regression shifts this
    // to ~14700, far outside the band.
    check(
      'audio', `${label} — output is 16kHz`,
      Math.abs(cap.observedHz - 16000) < 1600,
      `${cap.observedHz}Hz from ${cap.bytes} bytes`,
    );
    // GUARDS AGAINST A SILENT GREEN RUN. --use-fake-device generates a beep and
    // --use-file replaces it; a mistyped fixture path yields silence and every
    // check above still passes. This is the one that would catch it.
    check(
      'audio', `${label} — fixture audio is audible`,
      cap.nonSilent > 0,
      `${cap.nonSilent} of ${cap.frames} frames above the noise floor`,
    );
  }

  if (!process.argv.includes('--keep-open')) {
    proc.kill();
    ws.close();
    server.close();
  }

  const passed = checks.filter((c) => c.ok).length;
  console.log(`\n  ${passed}/${checks.length} checks passed`);
  if (failures.length) {
    console.error('\nFAILURES:\n' + failures.map((f) => '  ' + f).join('\n') + '\n');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('device-harness crashed:', err.message);
  process.exit(1);
});
