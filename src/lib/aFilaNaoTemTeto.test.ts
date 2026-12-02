/**
 * A fila é do tamanho da playlist, não de um número que sobrou.
 *
 * O FUNDADOR PERGUNTOU, e a pergunta estava certa: *"tinhamos um limite de 21
 * ou 20 musicas (…) existia o limite, porque a engine antiga era dificil de
 * achar musica que correspondesse a pesquisa"*.
 *
 * Exatamente isso. O 20 era META DE ESFORÇO — *"precisa procurar e achar até
 * fechar as 20"* — porque achar música que correspondesse ao pedido era
 * difícil. Medido antes dessa perseguição existir: Queen 8, The Cranberries 8,
 * John Lennon 9.
 *
 * Uma playlist humana não tem esse problema. Medido contra a rota nova:
 *
 *     anos 80  95 · classic rock 92 · enka 75 · fado 65 · sertanejo 49
 *
 * Cortar em 20 jogava fora 75 faixas de "anos 80" — já buscadas, já filtradas
 * por duração, já distintas, e já PAGAS (a busca custou o mesmo).
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from './testSource';

const SRC = stripComments(
  readFileSync(fileURLToPath(new URL('./api.ts', import.meta.url)), 'utf8'),
);

test('NÃO HÁ TETO POR PADRÃO', () => {
  // A âncora é o alvo antigo: enquanto ele não existir como constante, não há
  // número de faixas cravado para o cliente perseguir ou cortar.
  assert.ok(
    !/RADIO_TARGET/.test(SRC),
    'o alvo de 20 voltou — ele era meta de esforço de um motor que não existe '
      + 'mais, e como teto joga fora faixas já buscadas e já pagas',
  );
});

test('e nenhum número de faixas ficou cravado no corte', () => {
  // `slice(0, 20)` ou qualquer irmão dele: o tamanho vem da playlist.
  const corte = SRC.match(/\.slice\(0,\s*(\d+)\)/);
  assert.equal(
    corte, null,
    `a fila voltou a ser cortada em ${corte?.[1]} faixas por um número fixo`,
  );
});

test('mas um `limit` PEDIDO continua valendo', () => {
  // ⚠️ A outra metade: tirar o teto padrão não é tirar a capacidade de pedir
  // menos. Um chamador que precise de 5 faixas deve conseguir.
  assert.match(
    SRC, /opts\.limit\s*\?\s*bruto\.slice\(0,\s*opts\.limit\)/,
    'o `limit` explícito deixou de ser respeitado',
  );
});
