/**
 * O README é a primeira coisa que alguém lê — e já foi a que mais mentiu.
 *
 * POR QUE ESTE TESTE EXISTE
 * =========================
 * No projeto irmão (`hearqa-ai`), o `pyproject.toml` dizia em comentário:
 *
 *     "Every dependency is pinned at the latest stable PyPI release (...)
 *      we do not lag the ecosystem."
 *
 * Era verdade quando havia build com internet. Depois virou **instrução para
 * quebrar o projeto**: quem obedecesse pegaria a versão mais nova, que é
 * exatamente a que falta no espelho offline — e a instalação inteira falharia.
 *
 * Aqui o defeito era mais simples e igualmente caro: NÃO HAVIA README. Quem
 * abrisse o projeto — pessoa ou modelo — tinha o `package.json` como única
 * orientação visível, e ele não fala de restrição nenhuma.
 *
 * A lição não é "escreva melhor". É que **documentação que orienta precisa
 * ser verificável**, senão envelhece apontando para o lado errado.
 */

import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const README = readFileSync(join(RAIZ, 'README.md'), 'utf8');

test('o README existe e diz alguma coisa', () => {
  assert.ok(README.length > 500, 'um README vazio é o mesmo que nenhum');
});

test('TODO CAMINHO CITADO EXISTE', () => {
  // ⚠️ A PRIMEIRA PALAVRA de cada crase, não a crase inteira: o README
  // escreve `node scripts/check-i18n.mjs`, e exigir ausência de espaço
  // faria o teste PULAR justamente as linhas de comando.
  const brutos = [...README.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);
  const candidatos = new Set(
    brutos
      .flatMap((b) => b.split(/\s+/))
      .filter((c) => c.includes('/') || /\.(ts|tsx|mjs|json|md)$/.test(c))
      .filter((c) => !c.startsWith('http') && !c.includes('(') && !c.includes('*')),
  );
  assert.ok(candidatos.size > 3, `precondition: li caminhos (${candidatos.size})`);

  const faltando = [...candidatos].sort().filter((c) => {
    if (existsSync(join(RAIZ, c))) return false;
    // `contratos/motor.json` é publicado pelo MOTOR: aceita a cópia local
    // ou a do irmão, que é exatamente o que os gates fazem.
    return !existsSync(join(RAIZ, '..', 'hearqa-ai', c));
  });
  assert.deepEqual(faltando, [], `o README aponta para o que não existe: ${faltando}`);
});

test('a regra de dependência está escrita, com número e ferramenta', () => {
  // Sem o número, "versão antiga" não decide nada. Sem a ferramenta, a regra
  // depende de alguém lembrar de conferir à mão.
  assert.match(README, /mais nova/);
  assert.match(README, /45 dias/, 'o limiar precisa ser um número');
  assert.match(README, /check-offline-deps\.mjs/, 'a regra vem com a ferramenta');
});

test('O GATE DE DEPENDÊNCIA ESTÁ LIGADO AO test:unit', () => {
  // A parte que o README promete tem de ser verdade no package.json — foi
  // medido que uma guarda OPCIONAL não pega nada: quem acrescenta um pacote
  // roda a suíte, vê verde, e segue.
  const pkg = JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8'));
  assert.match(
    pkg.scripts['test:unit'],
    /check-offline-deps\.mjs --check/,
    'o conferidor precisa rodar ANTES dos testes, senão ninguém o chama',
  );
});

test('a versão escolhida à mão não volta a flutuar', () => {
  // ⚠️ `fake-indexeddb` está fixo em 6.2.6 SEM `^`, e isso é uma escolha
  // medida: a 6.2.8 tinha 25 dias (sem folga) e a 6.2.6 tem 48.
  //
  // O circunflexo é o que desfaz a escolha EM SILÊNCIO: basta alguém rodar
  // `npm install <outro-pacote>` para o npm resolver de novo dentro do range
  // e subir para a mais nova. O pin não é preciosismo — é o que faz a decisão
  // durar mais que a sessão em que foi tomada.
  const pkg = JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8'));
  const v = pkg.devDependencies['fake-indexeddb'];
  assert.ok(v, 'precondition: a dependência ainda existe');
  assert.ok(
    !v.startsWith('^') && !v.startsWith('~'),
    `fake-indexeddb voltou a flutuar (${v}) — o npm pode subir para uma ` +
      'versão recente demais para o espelho offline',
  );
});
