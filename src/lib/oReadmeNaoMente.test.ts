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
      .filter((c) => !c.startsWith('http') && !c.includes('(') && !c.includes('*'))
      // ⚠️ DIRETÓRIO DE BUILD NÃO EXISTE NUM CLONE LIMPO, e citá-lo no README
      // é correto — é para lá que o build escreve. Achado quando o repo foi
      // separado e testado isolado: `dist-web/` reprovava um texto certo.
      .filter((c) => !/^(dist|dist-web|build|out|\.next|node_modules)\//.test(c))
      // ⚠️ ROTA DE URL NÃO É CAMINHO DE ARQUIVO. O README cita `/{locale}/portal/`
      // para explicar o redirecionamento; começa com `/` e tem barra, mas não
      // existe em disco — e reprová-lo seria o teste exigindo que a
      // documentação mentisse sobre as rotas.
      .filter((c) => !c.startsWith('/') && !c.includes('{')),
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

test('NENHUMA DEPENDÊNCIA FLUTUA', () => {
  // ⚠️ TODA dependência direta é fixada em versão EXATA, sem `^` nem `~`.
  //
  // O lockfile já torna o `npm ci` determinístico, então o range não muda a
  // instalação do dia a dia. O que ele muda é o DIA EM QUE ALGUÉM RESOLVE DE
  // NOVO: aí o npm sobe dentro do range e pode trazer uma versão recente
  // demais para o espelho offline — desfazendo em silêncio uma escolha que
  // foi medida.
  //
  // Caso concreto: `fake-indexeddb` estava em `^6.2.8`, versão com 25 dias.
  // Hoje está em `6.2.6`, com 48. Sem o pin, o circunflexo desfaria isso na
  // próxima vez que alguém instalasse qualquer outro pacote.
  const pkg = JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8'));
  const flutuando = [];
  for (const sec of ['dependencies', 'devDependencies']) {
    for (const [nome, faixa] of Object.entries(pkg[sec] ?? {})) {
      if (typeof faixa === 'string' && /^[\^~]/.test(faixa)) {
        flutuando.push(`${nome}: ${faixa}`);
      }
    }
  }
  assert.deepEqual(
    flutuando,
    [],
    'estas dependências podem subir sozinhas num resolve — fixe a versão exata',
  );
});
