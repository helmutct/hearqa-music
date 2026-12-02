/**
 * O "voltar" fecha UMA camada de cada vez.
 *
 * ⚠️ O DEFEITO, MEDIDO NO NAVEGADOR — e não é do Android, é de hoje, na web.
 * Com a folha da fila aberta sobre o player:
 *
 *     antes:  /player  folha=true
 *     Back
 *     depois: /search  folha=false     <- as DUAS fecharam
 *
 * O Back do browser dispara `popstate`, e `App.tsx` corria `fromPath` e
 * fechava player/playlist/busca directamente. A folha por cima nunca era
 * consultada, porque **nenhuma das cinco empurra histórico**: elas são
 * estado, não rota.
 *
 * Depois do conserto, medido no mesmo sítio:
 *
 *     antes:  /player  folha=true
 *     Back
 *     depois: /player  folha=false     <- só a folha
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { degrauDoBack, type EstadoDoBack } from './backLadder';

const RAIZ: EstadoDoBack = {
  temCamada: false,
  videoExpandido: false,
  playerAberto: false,
  ecraEmpilhado: false,
  foraDoSeparadorInicial: false,
};
const com = (p: Partial<EstadoDoBack>): EstadoDoBack => ({ ...RAIZ, ...p });

test('⚠️ UMA CAMADA ABERTA CONSOME O BACK — o defeito medido', () => {
  // Mesmo com o player aberto por baixo: a folha está por cima, e é só ela
  // que fecha. Era aqui que as duas desapareciam juntas.
  assert.deepEqual(
    degrauDoBack(com({ temCamada: true, playerAberto: true })),
    { kind: 'camada' },
    'o Back voltou a saltar a folha — ela e o ecrã por baixo fecham no mesmo '
      + 'toque, que é o defeito que o `escapeTopmost` mata no Escape',
  );
});

test('a escada desce um degrau de cada vez', () => {
  const escada: [Partial<EstadoDoBack>, string][] = [
    [{ temCamada: true, videoExpandido: true, playerAberto: true }, 'camada'],
    [{ videoExpandido: true, playerAberto: true }, 'video'],
    [{ playerAberto: true }, 'player'],
    [{ ecraEmpilhado: true }, 'ecra'],
    [{ foraDoSeparadorInicial: true }, 'separador'],
    [{}, 'sair'],
  ];
  for (const [estado, esperado] of escada) {
    assert.equal(
      degrauDoBack(com(estado)).kind,
      esperado,
      `o degrau mudou para ${JSON.stringify(estado)}`,
    );
  }
});

test('⚠️ A ORDEM É A MESMA DO ESCAPE', () => {
  // As duas têm de concordar: quem aprende uma aprende a outra. `App.tsx` já
  // decide `vídeo expandido -> player` no `onDismiss` do Escape.
  assert.equal(
    degrauDoBack(com({ videoExpandido: true, playerAberto: true })).kind,
    'video',
    'o Back passou a fechar o player antes do vídeo expandido — o Escape faz '
      + 'o contrário, e as duas teclas deixam de concordar',
  );
});

test('⚠️ SAIR É O `default`, NUNCA UMA CONDIÇÃO', () => {
  // ⚠️ O RISCO QUE ISTO COBRE: hoje a saída é de graça (o SO fecha a
  // Activity). A partir do momento em que a app a possui, um estado não
  // previsto deixaria alguém PRESO — pior que o defeito original. Cair para
  // "sair" é o modo de falha seguro.
  const fonte = readFileSync(
    fileURLToPath(new URL('./backLadder.ts', import.meta.url)), 'utf8');
  const corpo = fonte.slice(fonte.indexOf('export function degrauDoBack'));
  assert.match(
    corpo,
    /return \{ kind: 'sair' \};\s*\}/,
    '`sair` deixou de ser a última linha da função — se passar a ser uma '
      + 'condição, um estado não previsto não tem degrau e o utilizador fica preso',
  );
});

test('⚠️ E A CAMADA É CONSULTADA ANTES DA ROTA, no `App.tsx`', () => {
  // ⚠️ CALCULAR NÃO É USAR: a escada pode estar certa e ninguém a consultar.
  // É no `popstate` que o defeito vivia.
  const app = readFileSync(
    fileURLToPath(new URL('../../App.tsx', import.meta.url)), 'utf8');
  const sub = app.slice(app.indexOf('navHistory.subscribe'));
  const iCamada = sub.indexOf('fecharCamadaDoTopo()');
  const iRota = sub.indexOf('fromPath(next)');
  assert.ok(iCamada >= 0, 'o `popstate` deixou de perguntar se há camada aberta');
  assert.ok(
    iCamada < iRota,
    'a rota passou a ser lida ANTES da camada — a folha volta a ser saltada, '
      + 'e um Back fecha duas coisas',
  );
});
