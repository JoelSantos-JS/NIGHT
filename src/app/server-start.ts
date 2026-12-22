// Sobe o servidor das telas a partir do terminal, da voz ou do `night:servidor`, com a mesma mensagem.
// Falhar aqui não derruba o DarkLune: sem servidor, a voz e o terminal continuam funcionando.
import { join } from 'node:path';
import { nightDataRoot } from './coordinator.ts';
import { enderecoDoServidor, Porta } from './porta.ts';
import { DEFAULT_PORT, startNightServer, type NightServer, type ServerDeps } from './server.ts';

export async function startNightServerFor(deps: ServerDeps): Promise<NightServer | null> {
  const port = Number(process.env.NIGHT_PORT ?? DEFAULT_PORT);
  try {
    // Modo servidor: só com NIGHT_ENDERECO. Sem dono ainda, cada início imprime um link novo de uso único.
    const endereco = enderecoDoServidor(process.env.NIGHT_ENDERECO);
    const porta = endereco ? new Porta(join(nightDataRoot(), 'dono.json')) : null;
    const s = await startNightServer(deps, {
      port,
      ...(endereco && porta ? { publico: { endereco, porta, host: process.env.NIGHT_HOST ?? '127.0.0.1', ...(process.env.NIGHT_MCP_TOKEN ? { tokenMcp: process.env.NIGHT_MCP_TOKEN } : {}) } } : {}),
    });
    const convite = porta?.convidar();
    if (endereco && convite) console.log(`Primeira vez neste servidor. Abra este link para criar a sua senha (vale 24 horas, uma vez só):\n${endereco.origin}/entrar?convite=${convite}`);
    console.log(`Telas do OpenBot (MCP): ${s.mcpUrl} · painel de decisões: ${s.painelUrl}`);
    return s;
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    const motivo = e.code === 'EADDRINUSE' ? `a porta ${port} já está em uso (defina NIGHT_PORT para outra)` : e.message;
    console.error(`Aviso: não subi o servidor das telas: ${motivo}.`);
    return null;
  }
}
