/**
 * Um Escape fecha UMA camada — a de cima.
 *
 * ⚠️ O DEFEITO MEDIDO, com a fila aberta dentro do player e a folha de
 * playlist aberta sobre ela: **um Escape fechava as três**. Lido no navegador,
 * `[role=dialog]` ia de 2 para 0 e a URL voltava de `/player` para `/search`
 * no mesmo toque.
 *
 * A CAUSA: quatro superfícies (`AddToPlaylistSheet`, `QueueSheet`, `TrackMenu`,
 * `VoiceOverlay`) registram `keydown` em `window`, mais o
 * atalho global de `shortcuts.ts` que trata Escape como "dismiss". Nenhum para
 * a propagação, então todos disparam no mesmo evento — e isso é correto
 * enquanto só uma camada existe por vez.
 *
 * Empilhar passou a ser possível quando a fila ganhou o menu de faixa, então
 * o conflito é novo mesmo com os ouvintes sendo antigos.
 *
 * ⚠️ POR QUE `capture` E NÃO UM `onKeyDown` NO NÓ: os outros ouvintes já estão
 * em `window`, na fase de bubbling. Um handler no elemento nunca os precede.
 * A fase de captura corre ANTES, de fora para dentro, e é a única posição de
 * onde a camada de cima pode consumir o evento antes dos demais.
 */

import { useEffect, useRef } from 'react';

/**
 * Quem está por cima agora. Um número cresce; a pilha é implícita.
 *
 * ⚠️ UM CONTADOR, E NÃO UM ARRAY — a escolha, com o que ela custa:
 *
 *     array     uma pilha de verdade: `pop` de qualquer posição, remoção fora
 *               de ordem exata, e a profundidade legível para depurar
 *     contador   duas linhas, nenhuma alocação, e UMA limitação: uma camada
 *               que desmonta fora de ordem não devolve a posição (ver o
 *               `if (meu === topo)` abaixo)
 *
 * O contador vence AQUI porque a limitação não é alcançável: as camadas deste
 * app são aninhadas por construção — a folha de playlist é filha do painel de
 * fila, o menu de faixa é filho da linha. Medido no navegador: fechar a fila
 * pelo X desmonta a folha junto. Fechar a de baixo primeiro exigiria uma
 * camada portalada que sobrevivesse à que a abriu, e não existe nenhuma.
 *
 * Se uma aparecer, o decremento condicional degrada para "a de cima para de
 * responder" — visível e corrigível — em vez de fechar a camada errada.
 */
let topo = 0;

/**
 * O `onClose` de cada camada, por posição.
 *
 * ⚠️ O CONTADOR SOZINHO NÃO CHEGA PARA O BACK. Ele deixa uma camada
 * RECONHECER-SE (`meu === topo`), que é tudo o que o Escape precisa, porque
 * cada camada tem o seu próprio ouvinte. O Back chega a um sítio só e tem de
 * **invocar** o fecho de quem está por cima — e para isso é preciso uma
 * referência, não um número.
 *
 * Um `Map` e não um array: preserva a degradação documentada do contador (uma
 * chave velha deixa simplesmente de ser lida quando `topo` passa à frente) e
 * sobrevive ao decremento condicional sem mudar uma linha dele.
 */
const camadas = new Map<number, { current: () => void }>();

/**
 * Fecha esta camada no Escape, e só esta.
 *
 * ⚠️ `onClose` NÃO PRECISA SER ESTÁVEL, e isso é deliberado: TODOS os quatro
 * chamadores passam uma arrow inline (`onClose={() => setX(false)}`), que é
 * uma função nova a cada render. Com `[onClose]` nas dependências o efeito
 * re-registraria e `++topo` correria a cada render — a pilha viraria um
 * contador crescente e nenhuma camada se reconheceria como a de cima.
 *
 * Então a posição na pilha é tirada UMA VEZ, na montagem, e a função mais
 * recente é lida de um ref no momento do evento. É o padrão de callback
 * estável, e aqui ele não é zelo: sem ele o hook não funciona com nenhum dos
 * seus chamadores reais.
 */
/**
 * Há alguma folha portalada aberta agora?
 *
 * ⚠️ O BACK PRECISA DE SABER, E NÃO TEM EVENTO PARA PROPAGAR. O Escape
 * resolve-se sozinho — cada camada tem o seu ouvinte e a de cima consome o
 * evento com `stopImmediatePropagation`. O botão "voltar" chega a UM sítio
 * (um `popstate`, ou o listener do Capacitor) e tem de PERGUNTAR.
 *
 * ⚠️ ACRESCENTADO AO LADO, sem tocar no contador nem nas linhas que o
 * `escapeTopmost.test.ts` prende por texto exacto. Refactorizar o corpo
 * poria esse teste vermelho numa mudança correcta — e um teste que fica
 * vermelho com o código são é desligado por quem lhe bate.
 */
export function haCamadaAberta(): boolean {
  return topo > 0;
}

/**
 * Fecha a camada de cima. Devolve `false` quando não há nenhuma.
 *
 * É o que o Back chama antes de olhar para as rotas — ver `backLadder.ts`.
 */
export function fecharCamadaDoTopo(): boolean {
  const fecha = camadas.get(topo);
  if (!fecha) return false;
  fecha.current();
  return true;
}

export function useEscapeTopmost(onClose: () => void): void {
  const fechaRef = useRef(onClose);
  fechaRef.current = onClose;

  useEffect(() => {
    const meu = ++topo;
    camadas.set(meu, fechaRef);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Só a camada mais recente responde. As de baixo ignoram.
      if (meu !== topo) return;
      // ⚠️ `stopImmediatePropagation`, NÃO `stopPropagation` — e a diferença
      // decide o conserto. Os outros ouvintes estão em `window`, o MESMO alvo
      // deste: `stopPropagation` só impede a subida para alvos seguintes, e
      // não há nenhum acima de `window`. Medido no navegador com a versão
      // anterior: um Escape ainda fechava as três camadas.
      //
      // `stopImmediatePropagation` é o único que cala os ouvintes IRMÃOS no
      // mesmo alvo — que é exatamente o caso aqui.
      e.stopImmediatePropagation();
      fechaRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      camadas.delete(meu);
      // Devolve o topo a quem estava antes. Decrementar só quando ESTA era a
      // de cima evita que uma camada fechada fora de ordem roube a posição.
      if (meu === topo) topo -= 1;
    };
    // Montagem apenas — ver o aviso acima sobre `onClose` instável.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
