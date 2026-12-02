/**
 * Quando os controles sobre o vídeo estão à vista.
 *
 * O pedido do fundador: *"entenda o design do youtube para os controles para
 * colocar lá com uma experiencia similar"* e, logo a seguir, **"precisa
 * funcionar em qualquer device, como o youtube"**.
 *
 * ⚠️ POR QUE UMA FUNÇÃO PURA: esta é a decisão que, errada, esconde o botão de
 * play de alguém. Numa função com DOM, temporizador e `useEffect` à volta, a
 * tabela abaixo só se testa a sério num navegador — e o que se pode testar sem
 * DOM, nesta base, testa-se sem DOM.
 *
 * ⚠️ E O PADRÃO NÃO É INVENTADO AQUI. `hearqa-tv/src/screens/PlayerScreen.tsx`
 * já resolveu isto para a TV, e as quatro guardas dele foram pagas com
 * defeitos reais:
 *
 *     if (!pausedRef.current && scrubRef.current == null
 *         && focusRef.current === null && !menuRef.current) setOsd(false);
 *
 * Pausado, a arrastar, com foco, ou com um menu aberto — nenhum desses
 * esconde. Aqui ficam as que se aplicam a este player.
 */

import type { InputMode } from '../lib/nav/inputMode';

/** Quanto tempo os controles ficam depois do último sinal de vida. */
export const ESCONDER_APOS_MS = 3000;

export interface EstadoDoVidro {
  /** `mouse` | `touch` | `keyboard` | `remote` — de `getInputMode()`. */
  modo: InputMode;
  /** A música está a tocar? */
  tocando: boolean;
  /** Está a carregar? O spinner vive DENTRO do botão de play. */
  carregando: boolean;
  /** Há faixa? Sem ela não há o que controlar — mas também não há o que esconder. */
  temFaixa: boolean;
  /** Há foco de teclado dentro dos controles? */
  temFoco: boolean;
  /** Quando foi o último sinal (rato mexeu, toque, tecla). `null` = nunca. */
  ultimoSinalEm: number | null;
  /** Agora, em ms. Injetado para o teste não depender do relógio. */
  agora: number;
  /**
   * A pessoa escondeu os controles DE PROPÓSITO (um toque no vídeo).
   *
   * ⚠️ ISTO EXISTE PORQUE O `hearqa-tv` PAGOU POR ELE: sem este contrato, o
   * ramo que força os controles para cima trá-los de volta no render seguinte
   * e **o toque parece não ter funcionado**.
   */
  dispensado: boolean;
}

/**
 * Os controles estão à vista?
 *
 * ⚠️ A INVARIANTE QUE ESTA FUNÇÃO PROTEGE: **nunca existe um estado em que os
 * controles sejam inalcançáveis**. Cada modo tem a sua forma de os chamar de
 * volta, e `pausado` ignora todas elas.
 */
export function vidroVisivel(estado: EstadoDoVidro): boolean {
  // ⚠️ SEM FAIXA NÃO SE ESCONDE NADA. O ecrã do player sem envelope já mostra
  // "a iniciar" ou "fila vazia"; esconder por cima disso só tira o contexto.
  if (!estado.temFaixa) return true;

  // ⚠️ A CARREGAR, SEMPRE À VISTA. O spinner `role="status"` do
  // `TransportControls` vive dentro do botão de play: escondê-lo esconde o
  // ÚNICO sinal de que algo está a acontecer, e o player parece travado.
  if (estado.carregando) return true;

  // ⚠️ PAUSADO, SEMPRE À VISTA — confirmado pelo fundador, e é o que o YouTube
  // faz. Um player pausado com os controles escondidos não tem forma visível
  // de voltar a tocar, e `player.toggle` é a acção mais importante do app.
  //
  // Nota que isto vem ANTES do `dispensado`: nem um esconder deliberado
  // sobrevive a uma pausa, porque o custo de errar aqui é o player parecer
  // morto.
  if (!estado.tocando) return true;

  // O TECLADO MANDA ENQUANTO ESTIVER LÁ DENTRO. Sem isto, o foco fica num
  // botão invisível — o utilizador carrega em Tab, não vê nada mudar, e o
  // Enter a seguir faz algo que ele não consegue antever.
  if (estado.temFoco) return true;

  // ⚠️ A TV NÃO TEM PONTEIRO NEM HOVER. Num comando não há "mexer o rato" para
  // os trazer de volta, e descobrir que é preciso carregar numa tecla ao calhar
  // para ver que existem controles é o mesmo que não os ter.
  //
  // ⚠️ E ISTO VEM ANTES DO `dispensado` — a ordem É o conserto. Com o
  // `dispensado` à frente, um toque de dispensa numa TV escondia os controles
  // **para sempre**: sem ponteiro, nada repõe `ultimoSinalEm`. Encontrado pela
  // varredura em `glassVisibility.test.ts`, não por leitura.
  if (estado.modo === 'remote') return true;

  // A pessoa escondeu de propósito: fica escondido até ela pedir outra vez.
  if (estado.dispensado) return false;

  // Nunca houve sinal nenhum: primeira aparição, à vista.
  if (estado.ultimoSinalEm === null) return true;

  return estado.agora - estado.ultimoSinalEm < ESCONDER_APOS_MS;
}
