/**
 * Minimizar não pode PARAR a música.
 *
 * ⚠️ ESTE ARQUIVO JÁ AFIRMOU O CONTRÁRIO, e a correção anterior estava pela
 * metade. O histórico importa porque as duas metades se parecem:
 *
 *   ANTES: "Dreams" em 0:38, chevron, a barra voltava ao ZERO. Diagnóstico:
 *   soltar o palco reancora o mount no `body`, e MOVER UM IFRAME O RECARREGA.
 *   O efeito passou a não devolver limpeza nenhuma.
 *
 *   DEPOIS: a música parava de vez. MEDIDO no aparelho do fundador com
 *   `dumpsys audio`, tocando "Greedy": `state:started` -> `state:stopped`, sem
 *   voltar. E a fila PULAVA para a faixa seguinte.
 *
 * O que o primeiro diagnóstico não viu: o `mount` do YouTube fica DENTRO do
 * `<div>` que o React renderiza. Sem soltar, fechar a tela não move o iframe —
 * o React REMOVE o `<div>` e leva o iframe junto. Sair do documento não
 * recarrega: destrói o browsing context, o que para o som permanentemente.
 *
 * Então soltar é obrigatório, e o custo (um recarregamento) é estritamente
 * menor que a destruição. `positionSeconds` guarda onde a música estava.
 *
 * A SEGUNDA METADE está em `../player/minimizeDoesNotSkip.test.ts`: um iframe
 * que recarrega emite ENDED, e o adapter tratava isso como fim de faixa.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { stripComments } from '../lib/testSource';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');

test('o componente SOLTA o palco na limpeza do efeito', () => {
  const src = read('./VideoOrArtwork.tsx');
  // O EFEITO TEM DE DEVOLVER A LIBERAÇÃO. Sem ela o React desmonta o `<div>`
  // com o iframe dentro, e um iframe removido do documento perde o browsing
  // context — a música para e não volta.
  const fim = src.indexOf('}, [showVideo');
  const i = src.lastIndexOf('\n', src.indexOf('claimVideoStage(el)'));
  assert.ok(i > 0 && fim > i, 'o efeito do palco sumiu — reveja este teste');
  // ⚠️ SEM OS COMENTÁRIOS. Uma mutação que apenas COMENTA o `return soltar;`
  // sobrevivia a este teste: o texto continuava lá, dentro de um comentário.
  const corpo = stripComments(src.slice(i, fim));
  assert.match(corpo, /return\s+soltar;/,
    'o efeito precisa devolver a liberação do palco: sem ela o iframe é '
    + 'DESTRUÍDO junto com o <div> do React e a musica para de vez');
  assert.match(corpo, /const\s+soltar\s*=\s*claimVideoStage\(el\)/,
    'a liberação tem de vir do proprio claimVideoStage');
});

test('um palco cujo elemento saiu do DOM vira null', () => {
  // O custo de não soltar: o `slot` fica apontando para um `<div>` que já não
  // está na página. Quem pergunta "onde é o palco?" precisa da verdade AGORA.
  const src = read('../player/videoStage.ts');
  assert.match(src, /document\.contains\(slot\.el\)/,
    'sem isto o mount fica preso a um nó órfão depois que a tela fecha');
  assert.match(src, /typeof document !== 'undefined'/,
    'os testes rodam em node --test, sem DOM — a checagem derrubaria a suíte');
});
