#!/usr/bin/env node
/**
 * Atualiza `scripts/deps-conhecidas.json` consultando o registry do npm.
 *
 * A METADE QUE PRECISA DE REDE. `check-offline-deps.mjs` julga a idade das
 * dependências SEM internet, lendo as datas gravadas aqui; este script é o
 * que grava essas datas, e por isso só roda onde há rede.
 *
 *     node scripts/update-deps-conhecidas.mjs
 *
 * Rode depois de mexer no `package-lock.json`. Se não rodar, o conferidor
 * reporta os pacotes novos como DESCONHECIDOS e falha — de propósito:
 * silêncio seria pior que aviso, porque o pacote recém-acrescentado é
 * justamente o de maior risco.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, '..');
const SAIDA = join(AQUI, 'deps-conhecidas.json');

/** Quantas consultas em paralelo. O registry aguenta; não exagere. */
const PARALELAS = 24;

function travados() {
  const lock = JSON.parse(readFileSync(join(RAIZ, 'package-lock.json'), 'utf8'));
  const out = new Map();
  for (const [caminho, info] of Object.entries(lock.packages ?? {})) {
    if (!caminho.startsWith('node_modules/') || !info.version) continue;
    const nome = caminho.slice(caminho.lastIndexOf('node_modules/') + 'node_modules/'.length);
    out.set(`${nome}@${info.version}`, { nome, versao: info.version });
  }
  return out;
}

async function publicadoEm({ nome, versao }) {
  // `@escopo/pacote` precisa da barra preservada no path do registry.
  const url = `https://registry.npmjs.org/${nome.split('/').map(encodeURIComponent).join('/')}`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(12_000) });
    if (!r.ok) return null;
    const meta = await r.json();
    const quando = meta?.time?.[versao];
    return quando ? quando.slice(0, 10) : null;
  } catch {
    return null;
  }
}

async function main() {
  const pacotes = travados();
  console.log(`consultando ${pacotes.size} pacotes no registry do npm…`);

  const entradas = [...pacotes.entries()];
  const datas = {};
  const semResposta = [];

  for (let i = 0; i < entradas.length; i += PARALELAS) {
    const lote = entradas.slice(i, i + PARALELAS);
    const res = await Promise.all(lote.map(([, v]) => publicadoEm(v)));
    lote.forEach(([chave], j) => {
      if (res[j]) datas[chave] = res[j];
      else semResposta.push(chave);
    });
  }

  if (!Object.keys(datas).length) {
    console.error('nada obtido — sem rede?');
    process.exit(1);
  }

  writeFileSync(
    SAIDA,
    JSON.stringify(
      {
        _: 'Datas de publicação no npm das versões travadas em package-lock.json. '
          + 'Existe para `scripts/check-offline-deps.mjs` julgar idade SEM REDE — o '
          + 'ambiente onde o risco importa é justamente o offline. Para atualizar, '
          + 'numa máquina COM rede: node scripts/update-deps-conhecidas.mjs',
        atualizado_em: new Date().toISOString().slice(0, 10),
        publicado_em: Object.fromEntries(Object.entries(datas).sort()),
      },
      null,
      2,
    ) + '\n',
  );
  console.log(`gravadas ${Object.keys(datas).length} datas em ${SAIDA}`);
  if (semResposta.length) {
    console.log(`sem resposta (${semResposta.length}): ${semResposta.slice(0, 6).join(', ')}…`);
  }
}

main();
