/**
 * O que o botão "voltar" fecha — uma camada de cada vez.
 *
 * ⚠️ O DEFEITO, MEDIDO NO NAVEGADOR e não só no APK: com a folha da fila
 * aberta sobre o player, um Back fazia
 *
 *     /player  (folha aberta)  ->  /search  (folha fechada)
 *
 * ou seja, **fechava as duas de uma vez**. É exactamente o defeito que o
 * `escapeTopmost.ts` existe para matar na tecla Escape — e o Back não passava
 * por lá, porque nenhuma das cinco folhas empurra histórico: elas são estado,
 * não rota.
 *
 * ⚠️ E NÃO É UM PROBLEMA DO ANDROID. O Back do browser dispara `popstate`, e
 * `App.tsx` corre `fromPath` e fecha player/playlist/busca directamente. A
 * folha por cima nunca é consultada. Portanto a escada vale nas DUAS
 * plataformas; só o último degrau (minimizar o app) é nativo.
 *
 * PURO, como `shortcuts.ts` e `cliqueNoVideo.ts`: a tabela inteira é testável
 * sem DOM, sem React e sem Capacitor. `test:unit` varre `src/**\/*.test.ts` e
 * **não vê `.tsx`** — lógica dentro de um componente ficaria por testar, e
 * esta é a que não pode regredir em silêncio.
 */

export type DegrauDoBack =
  /** Uma folha portalada está por cima: fecha-a, e só a ela. */
  | { kind: 'camada' }
  /** O vídeo está expandido sobre o player. */
  | { kind: 'video' }
  /** O player maximizado. */
  | { kind: 'player' }
  /** Um ecrã empilhado sobre um separador (busca, playlist). */
  | { kind: 'ecra' }
  /** Um separador que não é o inicial. */
  | { kind: 'separador' }
  /** Nada por cima: o app sai de cena (e, no telemóvel, continua a tocar). */
  | { kind: 'sair' };

export interface EstadoDoBack {
  /** Há uma folha portalada aberta (`escapeTopmost` sabe). */
  temCamada: boolean;
  videoExpandido: boolean;
  playerAberto: boolean;
  /** A busca ou uma playlist estão empilhadas sobre o separador. */
  ecraEmpilhado: boolean;
  /** O separador actual não é o inicial. */
  foraDoSeparadorInicial: boolean;
}

/**
 * A escada, do topo para a base.
 *
 * ⚠️ A ORDEM É A MESMA DO ESCAPE, de propósito. `App.tsx` já decide
 * `vídeo expandido -> player` no `onDismiss`, e as duas teclas têm de
 * concordar: um utilizador que aprenda uma aprende a outra. A camada entra em
 * primeiro porque uma folha portalada está, literalmente, por cima de tudo.
 */
export function degrauDoBack(e: EstadoDoBack): DegrauDoBack {
  if (e.temCamada) return { kind: 'camada' };
  if (e.videoExpandido) return { kind: 'video' };
  if (e.playerAberto) return { kind: 'player' };
  if (e.ecraEmpilhado) return { kind: 'ecra' };
  if (e.foraDoSeparadorInicial) return { kind: 'separador' };
  // ⚠️ SAIR É O `default`, NUNCA UMA CONDIÇÃO — e a razão é um risco real:
  // hoje a saída é de graça (o SO fecha a Activity), e a partir do momento em
  // que a app a possui, um estado não previsto deixaria alguém **preso**.
  // Cair para "sair" é o modo de falha seguro.
  return { kind: 'sair' };
}
