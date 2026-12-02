/**
 * A identidade visual de UM app da família HearQA.
 *
 * O PROBLEMA QUE ISTO RESOLVE, relatado pelo fundador: "os logos estão todos
 * iguais, causa confusão". Medido nos ícones versionados:
 *
 *     hearqa-tv/mipmap-xxxhdpi/ic_launcher.png   md5 c097e8c9
 *     hearqa-karaoke/…/ic_launcher.png           md5 c097e8c9   <- BYTE A BYTE IGUAL
 *     hearqa-music/…/ic_launcher.png             md5 07afbc91   <- só o fundo difere
 *
 * Na grade de uma TV, a 3 metros, os três são o mesmo quadrado azul. E não era
 * descuido: os `build-icons.mjs` dos três apps repetiam a cor e o glifo
 * embutidos em CINCO funções cada (`brandIconSvg`, `roundedIconSvg`,
 * `maskableIconSvg`, `tvBannerSvg`, `featureGraphicSvg`), então diferenciar
 * exigiria quinze edições coerentes. Ninguém faz isso quinze vezes.
 *
 * O BANNER JÁ ESTAVA CERTO — "HearQA TV" / "HearQA Music" / "HearQA Karaoke" —
 * o que prova que a intenção existia e só o ÍCONE ficou para trás.
 *
 * ── O SISTEMA ────────────────────────────────────────────────────────────────
 *
 * Forma compartilhada, cor E símbolo distintos — o padrão de famílias de apps
 * (Google Drive/Docs/Sheets, Adobe). A moldura, o gradiente diagonal, a luz no
 * canto superior esquerdo, a sombra e a métrica de traço são IDÊNTICOS nos três:
 * é isso que diz "mesma empresa". O que muda é matiz e glifo.
 *
 * ⚠️ AS CORES SÃO ESCOLHIDAS PELA SEPARAÇÃO DE MATIZ, não por gosto. A primeira
 * paleta que montei (azul / violeta / magenta) foi MEDIDA e rejeitada:
 *
 *     TV 217°  vs  violeta 258°  =  41° de separação
 *
 * Quarenta e um graus lê como "dois azulados" num ecrã visto de longe — teria
 * repetido o problema com passos extras. Três cores igualmente espaçadas num
 * círculo pedem 120°, e o azul é fixo (é a marca), então as outras duas caem
 * perto de 337° e 97°. O verde puro dessa conta (#76E830) é ácido demais para
 * uma marca, então ambas foram afinadas para tons Tailwind vizinhos:
 *
 *     TV      217°  azul     — a marca, intacta; é o app âncora
 *     Music   330°  rosa     — 113° do azul
 *     Karaoke 142°  verde    —  75° do azul, 172° do rosa
 *
 * Separação mínima 75°, contra os 41° da versão intuitiva.
 *
 * ⚠️ E O SÍMBOLO NÃO É REDUNDANTE COM A COR. Numa grade de TV a cor é o que o
 * olho pega primeiro, mas ~8% dos homens têm alguma deficiência de visão de
 * cores, e verde-vs-vermelho é justamente o eixo mais afetado. O glifo é o que
 * mantém os três distinguíveis sem cor nenhuma.
 */

/** O "H" da marca — comum aos três, e o que os identifica como família. */
const H_BARS = `
    <rect x="76" y="112" width="56" height="288" rx="28" fill="#ffffff"/>
    <rect x="212" y="112" width="56" height="288" rx="28" fill="#ffffff"/>
    <rect x="132" y="228" width="80" height="56" rx="28" fill="#ffffff"/>`;

/**
 * O símbolo à direita do "H", por app.
 *
 * Todos ocupam a MESMA caixa (x≈290-400, y≈150-360) e usam a mesma métrica de
 * traço (34 no elemento principal, 28 no secundário a 60% de opacidade), para
 * que os três tenham o mesmo peso visual lado a lado.
 */
const SYMBOLS = {
  // ONDAS SONORAS — a marca institucional, inalterada. O TV é o app âncora da
  // família, então ele fica com o símbolo original.
  tv: `
    <path d="M296 192a68 68 0 0 1 0 128" stroke="#ffffff" stroke-width="34" stroke-linecap="round" fill="none"/>
    <path d="M320 152a104 104 0 0 1 0 208" stroke="#ffffff" stroke-width="28" stroke-linecap="round" fill="none" opacity="0.6"/>`,

  // NOTA MUSICAL — colcheia: cabeça oval inclinada, haste e bandeira.
  //
  // ⚠️ CENTRADA NA MESMA FAIXA VERTICAL DO "H" (112→400). Uma primeira versão
  // pendurava a cabeça em y=356, quase encostando na base, e o conjunto lia
  // como duas figuras soltas em vez de uma palavra. A haste agora fecha em 340
  // e a cabeça senta sobre ela.
  //
  // A bandeira ficou OPACA (era 0.6): a 192px ela sumia, e uma colcheia sem
  // bandeira é só um traço com uma bola. O contraste da família vem da terceira
  // forma, que é o que a versão anterior apagava.
  music: `
    <ellipse cx="312" cy="338" rx="44" ry="34" transform="rotate(-20 312 338)" fill="#ffffff"/>
    <rect x="342" y="132" width="26" height="206" rx="13" fill="#ffffff"/>
    <path d="M355 146c40 16 62 42 62 78" stroke="#ffffff" stroke-width="30" stroke-linecap="round" fill="none"/>`,

  // MICROFONE — cápsula, arco do suporte e base. É o objeto que nomeia o
  // karaokê em qualquer cultura, o que importa para um produto em 8 idiomas.
  //
  // ⚠️ O ARCO É OPACO E MAIS GROSSO. A 0.6 de opacidade ele desaparecia num
  // ecrã de TV e o microfone lia mais leve que os outros dois símbolos — o peso
  // visual precisa bater, senão a família parece desalinhada mesmo com a mesma
  // moldura. Aqui a hierarquia vem da forma (cápsula sólida > arco), não da
  // transparência.
  karaoke: `
    <rect x="312" y="132" width="72" height="140" rx="36" fill="#ffffff"/>
    <path d="M282 250a66 66 0 0 0 132 0" stroke="#ffffff" stroke-width="30" stroke-linecap="round" fill="none"/>
    <rect x="335" y="316" width="26" height="46" rx="13" fill="#ffffff"/>
    <rect x="300" y="348" width="96" height="28" rx="14" fill="#ffffff"/>`,
};

/** Os três pontos do gradiente diagonal, por app. */
const RAMPS = {
  tv: ['#60A5FA', '#3B82F6', '#1D4ED8'],       // blue-400 / 500 / 700
  music: ['#F472B6', '#EC4899', '#9D174D'],    // pink-400 / 500 / 800
  karaoke: ['#4ADE80', '#22C55E', '#15803D'],  // green-400 / 500 / 700
};

/** A cor sólida usada onde não cabe gradiente (tema do PWA, fundo adaptativo). */
const SOLID = { tv: '#3B82F6', music: '#EC4899', karaoke: '#22C55E' };

/** O subtítulo do banner. Vazio no TV: ali o nome é só "HearQA". */
const SUBTITLES = { tv: '', music: 'Music', karaoke: 'Karaoke' };

/**
 * A identidade de um app.
 *
 * Falha ALTO num nome desconhecido em vez de devolver um padrão: um ícone
 * silenciosamente azul é exatamente o defeito que este módulo existe para
 * impedir, e ele reapareceria no dia em que alguém acrescentasse um quarto app.
 */
export function identity(app) {
  if (!SYMBOLS[app]) {
    throw new Error(
      `identidade desconhecida: ${app}. Conhecidas: ${Object.keys(SYMBOLS).join(', ')}. ` +
      `Acrescente uma cor E um símbolo — um app novo sem identidade própria ` +
      `recria a confusão que este módulo resolve.`,
    );
  }
  return {
    app,
    ramp: RAMPS[app],
    solid: SOLID[app],
    subtitle: SUBTITLES[app],
    /** O glifo inteiro (H + símbolo), pronto para entrar num <g>. */
    glyph: H_BARS + SYMBOLS[app],
  };
}

/** As paradas do gradiente, para colar dentro de um <linearGradient>. */
export function gradientStops(app) {
  const [a, b, c] = identity(app).ramp;
  return `<stop offset="0" stop-color="${a}"/><stop offset="0.5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/>`;
}

export const KNOWN_APPS = Object.keys(SYMBOLS);
