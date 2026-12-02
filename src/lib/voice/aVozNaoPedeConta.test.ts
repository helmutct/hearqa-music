/**
 * Falar não exige conta — nem no cliente, nem no servidor.
 *
 * O DEFEITO, relatado pelo fundador com o app aberto no Mac dele: *"o
 * microfone foi ativado assim que cliquei no icone inicial do microfone (…)
 * mas nao funcionou"*, mostrando **"Sign in to use voice"**.
 *
 * Eram DUAS portas, e eu só tinha consertado uma:
 *
 *   servidor   `voice/router.py` exigia `Depends(get_user_sub)` -> 401
 *              (consertado em §4.54 com `get_user_sub_or_anon`)
 *   cliente    `useAmbient` pedia `getAccessTokenOrNull()` e, SEM TOKEN,
 *              falhava ANTES de falar com o servidor — o microfone abria,
 *              a pessoa via a mensagem, e nada mais acontecia
 *
 * O comentário que estava lá dizia que a "Fase 5" emitiria um token de
 * aparelho para um eletrodoméstico deslogado usar voz. Essa fase nunca chegou
 * — e agora não precisa chegar.
 *
 * ⚠️ E O TETO DE GASTO NÃO SUMIU: ele vive no servidor
 * (`cached_budget_precheck`) e roda sempre que houver `Authorization`, que é
 * exatamente quando há uma conta a quem cobrar.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { stripComments } from '../testSource';

const le = (rel: string) =>
  stripComments(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'));

test('O CLIENTE NÃO PEDE TOKEN ANTES DE FALAR', () => {
  const src = le('./useAmbient.ts');
  assert.ok(
    !/getAccessTokenOrNull/.test(src),
    'o porteiro de conta voltou a `useAmbient` — o microfone abre e a voz '
      + 'falha antes de chegar ao servidor, com "Sign in to use voice"',
  );
});

test('e não há mais botão de login pendurado no microfone', () => {
  const src = le('../../ui/AmbientMicButton.tsx');
  assert.ok(
    !/onSignIn/.test(src),
    'o botão de entrar voltou ao microfone, e não há tela de login para abrir',
  );
});

test('o SERVIDOR também não exige conta', () => {
  // A outra metade da mesma porta — lida do CONTRATO PUBLICADO pelo motor,
  // para que as duas não possam divergir em silêncio.
  //
  // ⚠️ ISTO LIA O `router.py` DO IRMÃO pelo disco. Funcionava por acidente de
  // layout, e some quando os repositórios se separam. O motor agora publica
  // `exigeConta` em `contratos/motor.json` — derivado do router SEM os
  // comentários, porque o comentário que explica o conserto CITA
  // `Depends(get_user_sub)` ao dizer como era antes, e ler o arquivo cru
  // acusava o código certo (o `CLAUDE.md` do motor registra a mesma
  // armadilha: *"o nome aparece no comentário antes de aparecer no código"*).
  const contrato = (() => {
    for (const rel of [
      '../../../contratos/motor.json',
      '../../../../hearqa-ai/contratos/motor.json',
    ]) {
      try {
        return JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
      } catch {
        /* próximo candidato */
      }
    }
    throw new Error(
      'contrato do motor não encontrado. Rode, no hearqa-ai:\n' +
        '  uv run python scripts/gera_contrato.py',
    );
  })();

  assert.equal(
    contrato.voz.exigeConta, false,
    'uma rota de voz voltou a exigir conta — `get_user_sub` levanta 401, e a '
      + 'palavra "Adi" para de funcionar inclusive dentro do APK',
  );
  assert.ok(
    contrato.voz.rotas.includes('/understand'),
    'a rota de voz sumiu do contrato',
  );
});
