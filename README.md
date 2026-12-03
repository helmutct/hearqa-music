# hearqa-music

O app de música do HearQA: busca, rádio/estações, player e comando por voz
("Adi, toca…"). Web PWA e APK Android a partir do mesmo `dist-web/`.

MIT. Roda **local**, contra o motor (`hearqa-ai`). Não há deploy nem produção.

```bash
npm install
npm run dev
npm run test:unit      # 818 testes
npm run typecheck
```

## Antes de mexer: quatro coisas que este projeto espera

Não são preferências de estilo. Cada uma existe porque a sua ausência já
causou um defeito aqui.

### 1. Não acrescente dependência sem precisar — e nunca pegue a mais nova

Este projeto é instalado e testado em ambientes **offline**, que servem de
espelhos internos do npm. Esses espelhos costumam não ter versão publicada há
menos de ~2 semanas, e **com lockfile uma versão ausente derruba o `npm ci`
inteiro**: nada instala, nada roda. O erro não se parece com a causa — você
acrescenta um pacote e o que quebra é a instalação de todos os outros.

Escolha versão com **mais de 45 dias**, e confira com
`node scripts/check-offline-deps.mjs` (roda sem rede, e já faz parte do
`npm run test:unit`).

⚠️ **Toda dependência direta é fixada em versão EXATA, sem `^` nem `~`.** O
lockfile já torna o `npm ci` determinístico; o que o range muda é o dia em que
alguém resolve de novo — `npm install <outro-pacote>` sobe dentro do `^` e
pode trazer versão recente demais, desfazendo em silêncio uma escolha medida.
Um teste falha se um `^` voltar.

O caso que levou a essa regra: `fake-indexeddb` estava em `^6.2.8`, versão com
25 dias — fora da janela de risco, mas sem folga. Hoje está em `6.2.6`, com 48.

### 2. A voz não exige conta — e isso é propriedade de produto

Medido: com `Depends(get_user_sub)` no motor, a rota POST /v1/voice/understand
devolvia **401** e a palavra "Adi" parava de funcionar até dentro do APK. O
contrato publicado pelo motor (`contratos/motor.json`) declara
`voz.exigeConta: false`, e `src/lib/voice/aVozNaoPedeConta.test.ts` guarda a promessa deste
lado.

### 3. O estado do player sobrevive à navegação

O iframe do YouTube é **re-parenteado** ao minimizar ou navegar, e isso o
recarrega. Três consertos foram necessários — não parar, não recriar, não
perder a posição. Antes de mexer em montagem/desmontagem do player, leia os
testes em `src/player/` e `src/lib/voice/aVozAbreOPlayer.test.ts`.

`new YT.Player(el)` **substitui** `el` por um iframe: passar o nó de montagem
o deixa órfão, e o BACK para a reprodução sem erro nenhum.

### 4. Paridade de i18n não é opcional

As traduções vivem em `src/lib/i18n.ts`. `t()` cai para o inglês quando falta
uma chave, então um buraco mostra inglês a um usuário não-anglófono em
silêncio — que é o oposto do objetivo do app.

```bash
node scripts/check-i18n.mjs
```

## Onde as coisas estão

| o que | onde |
|---|---|
| o comando por voz (roteamento, orçamento, ciclo de vida) | `src/lib/voice/` |
| o player e seus adaptadores | `src/player/`, `src/player/adapters/` |
| as traduções | `src/lib/i18n.ts` |
| o contrato lido do motor | `contratos/motor.json` (cópia local; cai no irmão) |

## Convenções

- Comentário explica **por quê**, não o quê — e cita a medição quando existe.
- Mensagem de commit em inglês, uma linha imperativa curta.
