import { randomUUID } from 'node:crypto';
import { Ensaio } from '../aprendizado/ensaio.ts';
import { regra } from '../aprendizado/ficha.ts';
import { lerRotinas } from '../bots/rotinas.ts';
import { Guarda } from './guarda.ts';

type Caso = { entrada: string; esperado: string };
type Rascunho = { nome: string; md: string; quando: string; hora: string };
type Ficha = {
  id?: string; nome?: string; bot: string; meta?: string; processo?: string; resumo?: string; pergunta?: string; detalhes: string[];
  certo?: Caso; errado?: Caso; rascunho?: Rascunho; mostrado?: string;
};
type Meios = {
  vigente(): boolean;
  perguntar(p: string): Promise<string>;
  mostrar(texto: string): Promise<unknown>;
  guardar(bot: string, nome: string, md: string): Promise<string>;
  rotina(bot: string, r: { nome: string; quando: string; hora: string; pedido: string }, id: string): Promise<string>;
};

export const etapas = ['iniciar', 'ver', 'meta', 'processo', 'resumo', 'detalhe', 'certo', 'errado', 'testar', 'guardar', 'cancelar'];
const campos = ['meta', 'processo', 'resumo', 'certo', 'errado'] as const;
export const falta = (f: Ficha) => campos.find(c => !f[c]) ?? (f.mostrado ? 'guardar' : 'testar');

/** Uma ficha do dono, independente do canal e da sessão da IA. A habilidade continua no bot que começou. */
export class EnsinoPorConversa {
  private ficha: Guarda<Ficha | null>;
  private ocupado = false;
  constructor(arquivo: string) { this.ficha = new Guarda(arquivo, () => null); }
  atual() { return this.ficha.ler(); }

  async passo(bot: string, a: Record<string, unknown>, m: Meios) {
    if (this.ocupado) throw Error('Já estou registrando um passo do ensino.');
    this.ocupado = true;
    try { return await this.avancar(bot, a, m); } finally { this.ocupado = false; }
  }

  private async avancar(bot: string, a: Record<string, unknown>, m: Meios) {
    const conferir = () => { if (!m.vigente()) throw Error('O pedido mudou. Retome o ensino na conversa direta.'); };
    conferir();
    const { acao } = a;
    if (acao === 'cancelar') { this.ficha.gravar(null); return 'Ensino cancelado.'; }
    const atual = this.atual();
    const f: Ficha | null = atual ?? (acao === 'iniciar' ? { id: randomUUID(), bot, detalhes: [] } : null);
    if (!f) throw Error('Nenhum ensino em andamento.');
    const ler = (k: string, max = 4000) => {
      const v = a[k];
      if (typeof v !== 'string' || !v.trim() || v.length > max) throw Error('Confira o campo ' + k + '.');
      return v.trim();
    };
    const proximo = falta(f);
    if (acao === 'ver') return JSON.stringify({ proximo: f.pergunta ? 'detalhe' : proximo, ficha: f });
    if (acao === 'iniciar') {
      if (atual) throw Error('Já existe um ensino. Retome com ver.');
    } else if (acao === 'testar' || acao === 'guardar') {
      if (!f.certo || !f.errado || f.pergunta) throw Error('Ainda falta ' + (f.pergunta || proximo));
      if (acao === 'testar') {
        const nome = ler('nome', 31), descricao = ler('descricao', 400).replace(/\s+/g, ' '), texto = ler('texto', 16000);
        const quando = a.quando || a.hora ? ler('quando', 60) : '', hora = quando ? ler('hora', 5) : '';
        if (quando && typeof lerRotinas(f.bot, `- ${nome}: ${quando} ${hora} | ${f.meta}`) === 'string') throw Error('Confira os dias e a hora.');
        if (!/^[a-z][a-z0-9-]{1,30}$/.test(nome) || texto.length < 40 || /!`|^\s*```!/m.test(texto)) throw Error('Confira o nome e o passo a passo.');
        f.nome = nome;
        f.rascunho = { nome, quando, hora, md: `---\nname: ${nome}\ndescription: ${descricao}\n---\n\n${texto}\n` };
        delete f.mostrado;
        this.ficha.gravar(f);
      }
      if (!f.rascunho) throw Error('Teste os dois casos primeiro.');
      const { nome, md, quando, hora } = f.rascunho;
      const casos = [f.certo, f.errado];
      const ensaio = new Ensaio(nome, md, [f.bot, casos, quando, hora]);
      if (acao === 'guardar') {
        if (f.mostrado !== ensaio.versao) throw Error('Faltam os dois resultados aprovados e mostrados.');
        const id = await m.guardar(f.bot, nome, md);
        this.ficha.gravar(null);
        const salvo = `Habilidade ${nome} ligada em ${f.bot}.`;
        if (!quando) return salvo;
        try {
          conferir();
          return salvo + ' ' + await m.rotina(f.bot, { nome, quando, hora, pedido: `Use a habilidade ${nome}. ${f.meta}` }, id);
        } catch (e) { return salvo + ' Falta ligar a rotina. ' + (e as Error).message; }
      }
      const saidas: string[] = [];
      for (const { entrada } of casos) {
        const r = await m.perguntar(regra + ' Simule o método sem ferramentas nem efeitos reais. Dê só a saída para a entrada.\n' + JSON.stringify({ metodo: ensaio.md, entrada }));
        conferir();
        if (!r.trim()) throw Error('Ensaio sem resposta.');
        saidas.push(r.trim());
      }
      const exato = casos.every((c, i) => c.esperado === saidas[i]);
      const j = exato ? { certo: true, errado: true } : JSON.parse(await m.perguntar(regra +
        ' Cada saída satisfaz o respectivo esperado? Na dúvida, false. Só JSON {"certo":true,"errado":true}.\n' + JSON.stringify({ casos, saidas })));
      conferir();
      const passou = j.certo === true && j.errado === true;
      const painel = casos.map((c, i) => `${i ? 'Caso que deu errado' : 'Caso que deu certo'} · ${(i ? j.errado : j.certo) === true ? 'passou' : 'falhou'}\nEntrada: ${c.entrada}\nEsperado: ${c.esperado}\nSaída: ${saidas[i]}`).join('\n\n');
      await m.mostrar(painel);
      conferir();
      if (passou) { f.mostrado = ensaio.versao; this.ficha.gravar(f); }
      return painel + (passou ? '\nMostrado. Use guardar.' : '\nCorrija e teste os dois de novo.');
    } else {
      if (acao === 'detalhe' && f.resumo) f.detalhes.push([f.pergunta, ler('texto')].filter(Boolean).join(' '));
      else if (f.pergunta || acao !== proximo && !(acao === 'certo' && f.certo || acao === 'errado' && f.errado)) throw Error('Ainda falta ' + (f.pergunta || proximo));
      else if (acao === 'meta' || acao === 'processo' || acao === 'resumo') f[acao] = ler('texto', acao === 'meta' ? 500 : acao === 'resumo' ? 600 : 4000);
      else if (acao === 'certo' || acao === 'errado') {
        const entrada = ler('texto');
        if (entrada === (acao === 'errado' ? f.certo : f.errado)?.entrada) throw Error('Use dois casos diferentes.');
        f[acao] = { entrada, esperado: ler('esperado') };
      } else throw Error('Etapa inválida.');
      delete f.rascunho;
      delete f.mostrado;
    }
    if (acao === 'resumo') await m.mostrar(f.resumo!);
    conferir();
    f.pergunta = (acao === 'resumo' || acao === 'detalhe') && a.pergunta ? ler('pergunta', 300) : undefined;
    this.ficha.gravar(f);
    return 'Próximo passo: ' + (f.pergunta ?? falta(f));
  }
}
