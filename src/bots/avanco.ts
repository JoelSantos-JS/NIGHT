import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Conferencia } from './checagem.ts';
import type { Transcricao } from './transcricao.ts';

// A mesma gravação repetida ou alternar entre duas versões não compra mais uma volta.
export class Avanco {
  private vistos = new Set<string>();
  private faltava?: Conferencia;

  conferir(pasta: string, t: Transcricao, c: Conferencia, volta: number, ultima: boolean): Conferencia {
    if (c.veredito !== 'continuar') return c;
    const antes = this.vistos.size;
    const escritos = new Set<string>();
    for (const f of t.ferramentas) {
      if (f.erro || f.pendente || f.alteracaoNaoConfirmada) continue;
      if (f.nome === 'arquivo') continue; // O Codex já exclui erros de arquivosEscritos.
      if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(f.nome)) escritos.add(f.alvo);
      else if (f.alvo.trim() && !['Skill', 'TodoWrite'].includes(f.nome)) this.vistos.add(JSON.stringify([f.nome, f.versaoDocumento ?? f.alvo.trim()]));
    }
    if (t.ferramentas.some(f => f.nome === 'arquivo' && !f.erro)) for (const a of t.arquivosEscritos) escritos.add(a);
    for (const a of escritos) {
      try {
        const arquivo = realpathSync(path.resolve(pasta, a));
        if (!arquivo.startsWith(realpathSync(pasta) + path.sep)) continue;
        const s = statSync(arquivo);
        if (!s.isFile()) continue;
        const versao = s.size > 4_000_000 ? [s.size, s.mtimeMs].join('/') : createHash('sha256').update(readFileSync(arquivo)).digest('hex');
        this.vistos.add(JSON.stringify([arquivo, versao]));
      } catch { /* A ferramenta sozinha não comprova o arquivo. */ }
    }
    const anterior = this.faltava;
    this.faltava = c;
    if (anterior?.por === c.por && c.falta.length && c.falta.length < anterior.falta.length && c.falta.every(item => anterior.falta.includes(item))) {
      for (const item of anterior.falta) if (!c.falta.includes(item)) this.vistos.add('resolvido ' + item);
    }
    // A primeira devolução com instrução concreta deixa o bot corrigir até uma resposta sem prova.
    if (!ultima && (this.vistos.size > antes || (!volta && c.falta.length) || c.circulo)) return c;
    const motivo = ultima ? 'Cheguei ao limite de tentativas.' : 'Parei porque a última tentativa não trouxe avanço.';
    return { ...c, veredito: 'bloqueado', parada: motivo, falta: c.falta.length ? c.falta : [motivo] };
  }
}
