#!/usr/bin/env node
/**
 * Falha se alguma dependência for recente demais para um install OFFLINE.
 *
 * POR QUE ISTO EXISTE
 * ===================
 * Este projeto é instalado e testado em ambientes SEM INTERNET, que servem de
 * espelhos internos do npm. Esses espelhos costumam não ter versão publicada
 * há menos de ~2 semanas — e com lockfile UMA versão ausente derruba o
 * `npm ci` INTEIRO. Nada instala, nada roda.
 *
 * O erro não se parece com a causa: você acrescenta um pacote e o que quebra
 * é a instalação de todos os outros.
 *
 *     node scripts/check-offline-deps.mjs            # relatório
 *     node scripts/check-offline-deps.mjs --check    # sai 1 se houver risco
 *
 * ⚠️ RODA SEM REDE, de propósito: o ambiente onde o risco importa é
 * justamente o offline. As datas saem de `scripts/deps-conhecidas.json`,
 * gravado por quem tem rede (`node scripts/update-deps-conhecidas.mjs`).
 *
 * Pacote sem data é reportado como DESCONHECIDO — e isso FALHA, porque o
 * pacote recém-acrescentado é exatamente o de maior risco: quem o acrescenta
 * mexe no lock e não na lista de datas.
 */

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, '..');
const LOCK = join(RAIZ, 'package-lock.json');
const CONHECIDAS = join(AQUI, 'deps-conhecidas.json');

/** Abaixo disto o espelho interno frequentemente ainda não tem o pacote. */
const DIAS_DE_RISCO = 14;
/** Margem confortável: ~3x a janela de risco. */
const DIAS_CONFORTAVEIS = 45;

/** nome@versão de tudo que o lock fixa. */
export function travados(lockPath = LOCK) {
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  const out = new Map();
  for (const [caminho, info] of Object.entries(lock.packages ?? {})) {
    // A raiz ("") é o próprio projeto; só interessam as dependências.
    if (!caminho.startsWith('node_modules/') || !info.version) continue;
    // Pacote aninhado aparece como `a/node_modules/b` — o nome é o ÚLTIMO.
    const nome = caminho.slice(caminho.lastIndexOf('node_modules/') + 'node_modules/'.length);
    out.set(`${nome}@${info.version}`, info.version);
  }
  return out;
}

export function avaliar() {
  const pacotes = travados();
  if (!existsSync(CONHECIDAS)) {
    return { erro: `falta ${CONHECIDAS} — rode update-deps-conhecidas.mjs` };
  }
  const { publicado_em: datas } = JSON.parse(readFileSync(CONHECIDAS, 'utf8'));
  const hoje = new Date();
  const dia = 24 * 60 * 60 * 1000;

  const recentes = [];
  const semFolga = [];
  const desconhecidos = [];
  let maisNovo = Infinity;

  for (const chave of [...pacotes.keys()].sort()) {
    const quando = datas[chave];
    if (!quando) { desconhecidos.push(chave); continue; }
    const dias = Math.floor((hoje - new Date(quando)) / dia);
    maisNovo = Math.min(maisNovo, dias);
    if (dias < DIAS_DE_RISCO) recentes.push(`${chave} (${dias} dias)`);
    else if (dias < DIAS_CONFORTAVEIS) semFolga.push(`${chave} (${dias} dias)`);
  }
  return { total: pacotes.size, recentes, semFolga, desconhecidos, maisNovo };
}

function main() {
  const check = process.argv.includes('--check');
  const r = avaliar();
  if (r.erro) { console.error(r.erro); process.exit(1); }

  console.log(`${r.total} pacotes travados em package-lock.json\n`);

  if (r.recentes.length) {
    console.error('⚠️ RECENTE DEMAIS — o espelho offline provavelmente não tem:');
    r.recentes.forEach((x) => console.error(`   ${x}`));
    console.error(
      `\n   Com lockfile, UMA versão ausente derruba o \`npm ci\` inteiro.\n` +
      `   Fixe uma versão com mais de ${DIAS_CONFORTAVEIS} dias.`,
    );
    process.exit(1);
  }

  if (r.desconhecidos.length) {
    console.error(
      `⚠️ ${r.desconhecidos.length} pacote(s) SEM DATA CONHECIDA — ` +
      'provavelmente acrescentados depois da última atualização da lista:',
    );
    r.desconhecidos.slice(0, 10).forEach((x) => console.error(`   ${x}`));
    console.error(
      '\n   Isto NÃO quer dizer que estão bem: quer dizer que não dá para\n' +
      '   saber daqui. Numa máquina com rede, rode\n' +
      '   `node scripts/update-deps-conhecidas.mjs` e confira o resultado.',
    );
    process.exit(1);
  }

  if (r.semFolga.length) {
    console.log(`· ${r.semFolga.length} sem folga (entre ${DIAS_DE_RISCO} e ${DIAS_CONFORTAVEIS} dias):`);
    r.semFolga.slice(0, 5).forEach((x) => console.log(`   ${x}`));
    console.log();
  }

  console.log(
    `O pacote mais novo tem ${r.maisNovo} dias ` +
    `(o espelho costuma falhar abaixo de ${DIAS_DE_RISCO}).`,
  );
  console.log(`\n✓ Margem de ${r.maisNovo - DIAS_DE_RISCO} dias sobre a janela de risco.`);
  if (check) process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
