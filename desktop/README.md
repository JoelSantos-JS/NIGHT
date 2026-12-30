# DarkLune para computador

O servidor, o banco e os bots num app só. Quem instala não precisa de Node, pnpm nem PostgreSQL; precisa do Claude Code
ou do Codex logado (a tela de preparo mostra o que falta).

| Escolha na primeira tela | O que acontece |
|---|---|
| Neste computador | Cria a pasta `Night` na pasta do usuário, com o banco embutido, e liga o servidor em 127.0.0.1 |
| Num servidor seu | Abre um DarkLune ligado em outro lugar, pelo endereço (https ou Tailscale), com a senha do dono |
| Conta na nuvem | Ainda não existe: depende de um serviço central |

## Montar o instalador (Windows)

```
pnpm install          # na raiz do repositório
cd desktop
npm install
npm run dist          # release/DarkLune-Setup-<versão>.exe
```

`npm start` abre sem empacotar. `npm test` roda os testes. `npm run provar` abre o app de verdade, passa pela montagem,
fecha e abre de novo. O GitHub Actions (`.github/workflows/windows.yml`) faz tudo isso num Windows e guarda o `.exe`
na execução; não publica nada.

## A pasta do usuário

- `banco/`: PostgreSQL embutido (PGlite). `copias/` guarda as 5 últimas cópias, uma por dia e uma antes de atualizar.
- `equipe/`: bots e skills. Uma versão nova atualiza só o que ninguém mexeu.
- `bots/`: o que cada bot entregou. `app.json`: a escolha da primeira tela.
- `NIGHT_PASTA` muda o lugar da pasta.

Para levar os dados do DarkLune antigo (PostgreSQL na porta 5433), **antes de abrir o app pela primeira vez** e com o DarkLune
fechado: `pnpm night:levar-banco C:\Users\<você>\Night`. O banco antigo só é lido.

## Falta antes de vender

- O nome do produto: `NOME` em `main.mjs`, `productName` e `appId` em `package.json`, telas e ícone.
- Onde publicar as versões (`build.publish`). Sem isso o app não procura atualização.
- Assinatura do instalador: sem ela o Windows mostra o aviso do SmartScreen. Dois caminhos:
  - **Loja da Microsoft** (`npm run loja`, pacote `.appx`): a Microsoft assina, sem custo e sem aviso. A conta de desenvolvedor é grátis em storedeveloper.microsoft.com. Troque `identityName`, `publisher` e `publisherDisplayName` em `package.json` pelos que a loja der.
    O que a loja cobra na revisão: texto da loja dizendo que o conteúdo é feito por IA; um jeito de denunciar uma resposta ruim, em cada mensagem (regra 11.16, a que mais reprova; está pronto no menu da mensagem e aparece ao preencher `SUPORTE` em `src/app/tela/contato.js`); política de privacidade; uma conta de demonstração, já que o app pede login de IA; e duas frases explicando o `runFullTrust` (o app lê e grava os arquivos que a pessoa pede e abre o Codex ou o Claude dela). Pagamento próprio fora da loja é permitido. Revisão: até 3 dias úteis.
  - Certificado próprio para baixar do site: a partir de uns 129 dólares ou 209 euros por ano. O aviso só some quando o programa ganha reputação.
- Os textos falam com quem usa pelo nome dado na primeira tela (`src/core/dono.ts`); sem nome, ainda dizem "Joel".
- Voz sem ChatGPT (serviço Python) e render de vídeo (Remotion) não vão no pacote.
