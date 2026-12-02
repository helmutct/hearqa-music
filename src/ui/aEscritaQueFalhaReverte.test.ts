/**
 * Uma escrita que falha DESFAZ-SE na tela, e diz que falhou.
 *
 * ⚠️ ESTE DEFEITO FOI MEU, e o comentário que o acompanhava afirmava algo
 * falso. As seis escritas da playlist eram optimistas — mudavam a tela antes
 * de gravar — e o `catch` dizia:
 *
 *     catch { /* a Biblioteca relê do store abaixo e mostra o que ficou gravado *\/ }
 *
 * **O "refresco abaixo" é `refreshPlaylists()`, que tem o SEU PRÓPRIO catch
 * mudo** (`sessionStore.ts`: *"keep what we have — a failed refresh must not
 * empty the list"*). Com a escrita a falhar e o refresco também — mesmo
 * backend, falhas correlacionadas — nada era revelado. A tela ficava a dizer
 * o nome novo enquanto o store guardava o velho, e duas telas do mesmo app
 * discordavam.
 *
 * Pior nos dois que NAVEGAM: `PlaylistScreen.remove` chamava `onClose()` e
 * `PlaylistMenu.apagar` chamava `onDeleted?.()` incondicionalmente — uma
 * falha levava a pessoa de volta à Biblioteca como se a lista tivesse ido, e
 * ela reaparecia no refresco seguinte.
 *
 * ⚠️ O PADRÃO CERTO ESTAVA A CINCO LINHAS DO ERRO, no mesmo `sessionStore`:
 * `toggleLike` é optimista e **reverte no catch**. É o que estes seis fazem
 * agora.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../lib/testSource';

const ler = (rel: string) =>
  stripComments(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'));

const TELA = ler('../screens/PlaylistScreen.tsx');
const MENU = ler('./PlaylistMenu.tsx');

test('⚠️ NENHUM `catch` DA PLAYLIST FICA VAZIO', () => {
  // ⚠️ A FORMA DO DEFEITO ERA UM `catch` SÓ COM COMENTÁRIO — e `stripComments`
  // deixa-o literalmente vazio, que é o que esta asserção apanha. Um catch
  // vazio numa escrita optimista é a definição de "a tela mente".
  for (const [nome, src] of [['PlaylistScreen', TELA], ['PlaylistMenu', MENU]] as const) {
    const vazios = [...src.matchAll(/catch\s*\{\s*\}/g)].length;
    assert.equal(
      vazios,
      0,
      `${nome} tem ${vazios} \`catch\` vazio(s) — uma escrita optimista que `
        + 'engole a falha deixa a tela a afirmar o que o store não guardou',
    );
  }
});

test('⚠️ RENOMEAR REVERTE O NOME', () => {
  assert.match(
    TELA,
    /catch \{\s*setName\(anterior\);/,
    'renomear deixou de repor o nome antigo — a tela fica a mostrar um nome '
      + 'que não foi gravado, e a Biblioteca mostra outro',
  );
});

test('⚠️ REMOVER E REORDENAR REPÕEM A LISTA', () => {
  const reposicoes = [...TELA.matchAll(/catch \{\s*setItems\(anterior\);/g)].length;
  assert.ok(
    reposicoes >= 2,
    `só ${reposicoes} das duas escritas de lista repõem o estado — remover e `
      + 'reordenar são ambas optimistas, e ambas têm de se desfazer',
  );
});

test('⚠️ APAGAR SÓ NAVEGA SE REALMENTE APAGOU', () => {
  // ⚠️ CALCULAR NÃO É USAR: reverter o estado não chega se o ecrã se fecha na
  // mesma. Estes dois `return` são o que impede a navegação depois da falha.
  assert.match(
    TELA,
    /catch \{\s*setConfirmDelete\(false\);\s*setFalhou\(true\);\s*return;/,
    'apagar voltou a fechar o ecrã mesmo quando falhou — a pessoa volta à '
      + 'Biblioteca e a lista continua lá',
  );
  assert.match(
    MENU,
    /catch \{\s*setOcupado\(false\);\s*setFalhou\(true\);\s*return;/,
    'a folha voltou a chamar `onDeleted` depois de uma falha',
  );
});

test('⚠️ E A FALHA APARECE — reverter em silêncio é meio conserto', () => {
  // Sem isto a pessoa vê o nome saltar de volta sozinho e não sabe porquê;
  // tenta outra vez, e outra. `role="alert"` porque a mensagem surge sem ela
  // ter feito nada a seguir — a gravação falhou em segundo plano.
  for (const [nome, src] of [['PlaylistScreen', TELA], ['PlaylistMenu', MENU]] as const) {
    assert.match(
      src,
      /role="alert"/,
      `${nome} reverte sem dizer nada — a mudança desfaz-se sozinha no ecrã e `
        + 'nada explica porquê',
    );
    assert.match(src, /playlist\.failed/, `${nome} perdeu a mensagem de falha`);
  }
});
