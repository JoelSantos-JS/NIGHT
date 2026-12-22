// Outras IAs pelo endereço delas (compatível com a API da Anthropic): Gemini, Grok, GPT e outras pelo OpenRouter, ou
// DeepSeek, Kimi, GLM e MiniMax direto. O bot continua rodando no Claude Code; quem pensa é a IA escolhida.
// Isto é pago por uso na conta do Joel naquele serviço: só liga com a chave que ele põe.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { EnderecoDeIA } from '../bots/runner.ts';
import type { Cofre } from './cofre.ts';

export interface Provedor { id: string; nome: string; url: string; modelo: string }
export const IAS: (Provedor & { dica: string })[] = [
  { id: 'openrouter', nome: 'OpenRouter (Gemini, Grok, GPT e centenas de outras)', url: 'https://openrouter.ai/api', modelo: '', dica: 'Copie o nome do modelo no site do OpenRouter.' },
  { id: 'deepseek', nome: 'DeepSeek', url: 'https://api.deepseek.com/anthropic', modelo: 'deepseek-flash', dica: 'Chave em platform.deepseek.com.' },
  { id: 'kimi', nome: 'Kimi (Moonshot)', url: 'https://api.moonshot.ai/anthropic', modelo: '', dica: 'Chave em platform.moonshot.ai.' },
  { id: 'glm', nome: 'GLM (Z.ai)', url: 'https://api.z.ai/api/anthropic', modelo: '', dica: 'Chave em z.ai.' },
  { id: 'minimax', nome: 'MiniMax', url: 'https://api.minimax.io/anthropic', modelo: '', dica: 'Chave em platform.minimax.io.' },
];

export class Provedores {
  private readonly arquivo: string;
  constructor(pasta: string, private readonly cofre: Cofre) { this.arquivo = path.join(pasta, 'ias.json'); }
  private ler(): Provedor[] { return existsSync(this.arquivo) ? JSON.parse(readFileSync(this.arquivo, 'utf8')) as Provedor[] : []; }
  private gravar(v: Provedor[]): void {
    mkdirSync(path.dirname(this.arquivo), { recursive: true });
    writeFileSync(`${this.arquivo}.novo`, `${JSON.stringify(v, null, 2)}\n`);
    renameSync(`${this.arquivo}.novo`, this.arquivo);
  }
  listar(): (Provedor & { temChave: boolean })[] { return this.ler().map((p) => ({ ...p, temChave: this.cofre.ler(`ia:${p.id}:chave`) !== null })); }
  salvar(p: Provedor & { chave?: string }): void {
    if (!/^[a-z][a-z0-9-]{1,30}$/.test(p.id)) throw new Error('id inválido: minúsculas, números e hífen');
    const u = new URL(p.url.trim());
    if (u.protocol !== 'https:' && !/^(127\.0\.0\.1|localhost)$/.test(u.hostname)) throw new Error('o endereço tem que começar com https://');
    if (!/^[\w.:/@-]{1,80}$/.test(p.modelo.trim())) throw new Error('ponha o nome do modelo como o serviço escreve');
    const antes = this.ler().find((x) => x.id === p.id);
    const url = p.url.trim().replace(/\/$/, '');
    // Mudou para onde a chave vai: a chave antiga não segue junto.
    if (antes && antes.url !== url) this.cofre.tirar(`ia:${p.id}:chave`);
    if (p.chave?.trim()) this.cofre.guardar(`ia:${p.id}:chave`, p.chave.trim());
    this.gravar([...this.ler().filter((x) => x.id !== p.id), { id: p.id, nome: p.nome.trim().slice(0, 80) || p.id, url, modelo: p.modelo.trim() }]);
  }
  tirar(id: string): void { this.gravar(this.ler().filter((p) => p.id !== id)); this.cofre.tirar(`ia:${id}:chave`); }
  endereco(id: string): EnderecoDeIA | null {
    const p = this.ler().find((x) => x.id === id);
    const chave = p ? this.cofre.ler(`ia:${id}:chave`) : null;
    return p && chave ? { url: p.url, chave, modelo: p.modelo } : null;
  }
}
