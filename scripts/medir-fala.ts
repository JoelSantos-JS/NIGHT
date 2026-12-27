// Na raiz, node --experimental-transform-types scripts/medir-fala.ts --real
// Três falas por caminho na assinatura do Codex, sem microfone, síntese de voz ou ferramentas da casa.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { carregarBots } from '../src/bots/registry.ts';
import { BotRunner, executarDeVerdade } from '../src/bots/runner.ts';
import { MemoriaBotStore } from '../src/bots/store.ts';

if (!process.argv.includes('--real')) {
  console.log('Para medir com a conta do Codex, acrescente --real. Serão três falas por caminho.');
} else {
  const pastaTrabalho = mkdtempSync(join(tmpdir(), 'medir-fala-'));
  try {
    const registro = carregarBots('bots');
    const bot = registro.bots.get('dr-night')!;
    bot.autonomia = 'investigar';
    for (const caminho of ['exec', 'app-server']) {
      const ligacao = new AbortController();
      let via = '';
      const runner = new BotRunner({
        registro, pastaTrabalho, pastaSkills: [], store: new MemoriaBotStore(), tempoMaximoMs: 60_000,
        casa: { ligacao: () => ligacao.signal, contas: async () => ({ codex: true, claude: false }) },
        medirVoz: v => { via = v; },
        ...(caminho === 'exec' ? { executar: executarDeVerdade(60_000) } : {}),
      });
      try {
        runner.aquecerVoz(ligacao.signal);
        const frases = ['Meu número é 37. Diga só ok.', 'Qual era o número? Só o número.', 'Some um a ele. Só o número.'];
        for (const [i, frase] of frases.entries()) {
          via = '';
          const inicio = performance.now();
          const r = await runner.rodar(bot.nome, frase, { modo: 'conversa', voz: true, exclusiva: true });
          console.log({ caminho, via, fala: i + 1, ms: Math.round(performance.now() - inicio), tokens: r.transcricao.tokens,
            ferramentas: r.transcricao.ferramentas.length, resposta: r.rodada.estado === 'terminou' ? r.resultado : 'Falhou' });
          if (r.rodada.estado === 'falhou' || via !== caminho) { process.exitCode = 1; break; }
        }
      } finally { ligacao.abort(); }
    }
  } finally {
    rmSync(pastaTrabalho, { recursive: true, force: true });
  }
}
