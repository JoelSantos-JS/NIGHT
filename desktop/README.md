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
npm run dist          # release/Night-Setup-<versão>.exe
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
- Assinatura do instalador: sem ela o Windows mostra o aviso do SmartScreen.
- Os textos falam com quem usa pelo nome dado na primeira tela (`src/core/dono.ts`); sem nome, ainda dizem "Joel".
- Voz sem ChatGPT (serviço Python) e render de vídeo (Remotion) não vão no pacote.
