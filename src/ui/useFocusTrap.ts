'use client';

/**
 * Prende o foco dentro de uma folha, e devolve-o ao fechar.
 *
 * ⚠️ AS CINCO FOLHAS DIZIAM `aria-modal="true"` E NENHUMA O CUMPRIA. Medido:
 *
 *     prende o foco       0 de 5
 *     foca ao abrir       2 de 5   (e as duas só num ramo do estado)
 *     devolve ao fechar   0 de 5   (zero `activeElement` em todo o `src/`)
 *
 * `aria-modal="true"` é uma AFIRMAÇÃO ao leitor de ecrã: *"o resto da página
 * está inerte"*. Não estava. O Tab saía da folha para os controlos atrás do
 * véu — que continuam visíveis para o rato e invisíveis para quem navega por
 * teclado, porque o scrim os cobre.
 *
 * E ao fechar, o elemento focado era destruído com o portal, então o foco caía
 * no `<body>`: abrir o menu da 40ª linha da fila e fechá-lo devolvia a pessoa
 * ao TOPO da página.
 *
 * ⚠️ É O MESMO SÍTIO DO `useEscapeTopmost`, de propósito. As duas perguntas
 * são da mesma família — "esta folha está por cima?" e "o foco é dela?" — e
 * uma folha que registe uma e esqueça a outra é a assimetria que volta a
 * produzir este defeito. Ver `osDialogosPrendemOFoco.test.ts`, que exige as
 * duas juntas.
 *
 * ⚠️ O QUE ISTO NÃO FAZ: não torna o resto da página `inert`. Seria mais
 * correcto (`inert` tira do tab order E do leitor de ecrã), mas exige marcar
 * a árvore irmã, e estas folhas são portais em `document.body` sem referência
 * ao que ficou para trás. Prender o Tab é o que resolve o defeito medido; o
 * `inert` fica por fazer e está escrito aqui para não se perder.
 */

import { useCallback, useEffect, useRef } from 'react';

/** O que o browser considera focável, na ordem em que o Tab os visita. */
const FOCAVEIS =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),' +
  'textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Quem abriu a folha, ao nível do MÓDULO — e isto é o conserto inteiro.
 *
 * ⚠️ MEDIDO COM UM `.focus()` INSTRUMENTADO, depois de três hipóteses minhas
 * erradas. A única chamada a `focus()` em todo o ciclo era A MINHA, e vinha
 * de dentro do `safelyCallDestroy` do React:
 *
 *     alvo:  "Queue"
 *     pilha: at useFocusTrap.ts:42 | at safelyCallDestroy (react-dom)
 *
 * Ou seja: em `StrictMode` o React monta, **limpa**, e remonta. A limpeza do
 * ensaio corria a restauração e devolvia o foco ao botão — e como ela corre
 * DEPOIS do foco para dentro, ganhava sempre. O trap focava e desfocava no
 * mesmo instante, e o ecrã mostrava o botão focado como se nada tivesse
 * acontecido.
 *
 * Guardar em `useRef` não resolve: o ref é novo a cada remontagem. Ao nível
 * do módulo sobrevive ao ensaio, e por isso dá para distinguir "o React está
 * a ensaiar" de "a folha fechou mesmo".
 */
let quemAbriuAFolha: HTMLElement | null = null;
let folhasAbertas = 0;

export function useFocusTrap<T extends HTMLElement>(): (no: T | null) => void {
  const caixa = useRef<T | null>(null);
  const jaFocou = useRef(false);

  // ⚠️ UM REF-CALLBACK, E NÃO UM `useRef` + `useEffect` — e as quatro
  // tentativas falhadas estão aqui porque a forma do erro não se adivinha.
  //
  // MEDIDO com `.focus()` instrumentado: a ÚNICA chamada a focar em todo o
  // ciclo era a minha restauração, de dentro do `safelyCallDestroy` do React.
  // O foco para DENTRO nunca corria.
  //
  // A razão: um `useEffect(..., [])` corre UMA vez, e o ref dele só está
  // preenchido se o nó já existir nesse instante. As cinco folhas fazem
  // `useEffect(() => setHost(document.body), [])` e devolvem `null` até
  // `host` existir — logo o portal monta no SEGUNDO render, e o efeito do
  // primeiro já correu com o ref a `null`. Nada que seja agendado
  // (`requestAnimationFrame`, sondagem) sobrevive: a limpeza do ensaio do
  // StrictMode cancela-o antes de correr.
  //
  // Um ref-callback não tem esse problema: o React chama-o EXACTAMENTE
  // quando o nó entra no DOM, seja em que render for.
  const ligar = useCallback((no: T | null) => {
    caixa.current = no;
    if (!no || jaFocou.current) return;
    jaFocou.current = true;

    if (folhasAbertas === 0) {
      quemAbriuAFolha = document.activeElement as HTMLElement | null;
    }
    folhasAbertas += 1;

    const focaveis = [...no.querySelectorAll<T>(FOCAVEIS)].filter(
      (el) => el.offsetParent !== null,
    );
    // O primeiro controlo, ou a própria folha quando não tem nenhum (o
    // `TrackMenu` sem acções é um caso real).
    if (focaveis.length) focaveis[0].focus();
    else no.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return;
      const raiz = caixa.current;
      if (!raiz) return;
      const focaveis = [...raiz.querySelectorAll<HTMLElement>(FOCAVEIS)].filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (!focaveis.length) {
        // Nada focável: o Tab não tem para onde ir, e sair seria pior.
        e.preventDefault();
        return;
      }
      const inicio = focaveis[0];
      const fim = focaveis[focaveis.length - 1];
      const activo = document.activeElement;
      // O CICLO: do fim para o início, e do início para o fim com Shift.
      if (!e.shiftKey && activo === fim) {
        e.preventDefault();
        inicio.focus();
      } else if (e.shiftKey && activo === inicio) {
        e.preventDefault();
        fim.focus();
      } else if (!raiz.contains(activo)) {
        // O foco já estava fora (um clique no scrim, por exemplo).
        e.preventDefault();
        inicio.focus();
      }
    };

    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (!jaFocou.current) return;
      folhasAbertas -= 1;
      // ⚠️ SÓ RESTAURA QUANDO A ÚLTIMA FOLHA FECHA. Sem isto, a limpeza do
      // ensaio do StrictMode devolvia o foco ao botão no mesmo instante em
      // que o trap o tinha movido — foi o que o `.focus()` instrumentado
      // apanhou, e é a razão de todas as versões anteriores "não fazerem
      // nada".
      if (folhasAbertas > 0) return;
      const abriu = quemAbriuAFolha;
      quemAbriuAFolha = null;
      // `isConnected` porque o botão que abriu pode ter desaparecido com a
      // folha (apagar uma playlist tira a linha do ⋮).
      if (abriu?.isConnected) abriu.focus();
    };
  }, []);

  return ligar;
}
