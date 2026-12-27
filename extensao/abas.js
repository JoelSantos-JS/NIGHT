import { pagina, prepararRolagem } from './pagina.js';

const pausa = ms => new Promise(ok => setTimeout(ok, ms));

export class Abas {
  constructor(api, ids = [], grupo = -1, dono = null, conferirClique = []) {
    this.api = api;
    this.dono = dono;
    this.ids = new Set(ids);
    this.grupo = grupo;
    this.conferirClique = new Set(conferirClique);
    this.parada = false;
  }

  conferir(id) {
    if (this.parada) throw new Error('Parado.');
    if (id !== undefined && !this.ids.has(id)) throw new Error('Aba fora do grupo.');
  }

  async injetar(tabId, d) {
    this.conferir(tabId);
    const [r] = await this.api.scripting.executeScript({ target: { tabId }, func: pagina, args: [d] });
    this.conferir(tabId);
    return r.result;
  }

  salvar() {
    return this.api.storage.session.set({ ids: [...this.ids], grupo: this.grupo, dono: this.dono, conferirClique: [...this.conferirClique] });
  }

  soltar(id) {
    if (!this.ids.delete(id)) return;
    this.conferirClique.delete(id);
    if (this.dono === id) this.dono = null;
    void this.salvar();
    void this.api.scripting.executeScript({ target: { tabId: id }, func: pagina, args: [{ acao: 'soltar' }] }).catch(() => {});
  }

  async parar() {
    this.parada = true;
    const ids = [...this.ids];
    for (const id of ids) this.soltar(id);
    if (!ids.length) return true;
    // Uma aba fechada durante a parada não pode prender as demais.
    const soltas = await Promise.allSettled(ids.map(id => this.api.tabs.ungroup([id])));
    return soltas.every(r => r.status === 'fulfilled');
  }

  async preparar(tabId) {
    this.conferir(tabId);
    await this.api.scripting.executeScript({ target: { tabId }, world: 'MAIN', injectImmediately: true, func: prepararRolagem });
  }

  async rolar(tabId, d) {
    await this.preparar(tabId);
    const antes = await this.injetar(tabId, d);
    if (!antes.ok) return antes;
    const limite = Date.now() + (antes.pertoDoFim ? 1800 : 300);
    do {
      await pausa(150);
      await this.consultar(tabId);
      const agora = await this.injetar(tabId, { acao: 'medir' });
      if (!agora.ok) return agora;
      if (agora.altura !== antes.altura || agora.fim !== antes.fim) break;
    } while (Date.now() < limite);
    return { ok: true, texto: 'Página rolada.', aba: tabId };
  }

  async consultar(id, esperar = true) {
    const limite = Date.now() + 5000;
    for (;;) {
      this.conferir(id);
      const tab = await this.api.tabs.get(id);
      this.conferir(id);
      if (tab.groupId !== this.grupo) {
        this.soltar(id);
        throw new Error('Aba fora do grupo.');
      }
      if (!esperar || (tab.status !== 'loading' && !tab.pendingUrl)) return tab;
      if (Date.now() >= limite) throw new Error('A página demorou para carregar.');
      await pausa(100);
    }
  }

  async abrir(endereco, tab, nova) {
    const { tabs, tabGroups } = this.api;
    const u = new URL(endereco);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error('Site inválido.');
    let id = tab?.id;
    if (!tab || nova || tab.active) {
      // O primeiro loading do site já precisa encontrar a aba no grupo.
      const criada = await tabs.create({ url: 'about:blank', active: false, ...(tab && { windowId: tab.windowId }) });
      id = criada.id;
      this.conferir(tab?.id);
      const grupo = await tabs.group({ tabIds: [id], ...(tab ? { groupId: this.grupo } : { createProperties: { windowId: criada.windowId } }) });
      if (this.parada) { await tabs.ungroup([id]); return { texto: 'Parado.' }; }
      this.grupo = grupo;
      this.ids.add(id);
      await this.salvar();
      this.conferir(id);
      if (!tab) await tabGroups.update(grupo, { title: 'DarkLune', color: 'purple' });
      if ((await this.consultar(id, false)).active) return { texto: 'Você está nessa aba. Mantive a página aberta.' };
    }
    this.conferir(id);
    await tabs.update(id, { url: u.href });
    try { await this.consultar(id); }
    catch { return { executada: true, aba: id, texto: 'O endereço foi aberto. Confira a aba antes de repetir.' }; }
    return { ok: true, texto: `Aba ${id} aberta.`, aba: id };
  }

  async agir(d) {
    this.conferir();
    if (this.dono !== null) return { texto: 'campo só do dono' };
    const { tabs } = this.api;
    if (d.acao === 'ver') return { ok: true, texto: 'Abas DarkLune: ' + ([...this.ids].join(', ') || 'nenhuma') };
    const atual = [...this.ids].at(-1);
    const id = d.aba ?? atual;
    if (d.acao === 'abrir' && id === undefined) return this.abrir(d.endereco);
    if (!this.ids.has(id)) return { texto: 'Essa aba não é do DarkLune.' };
    const tab = await this.consultar(id, d.acao !== 'fechar' && d.acao !== 'abrir');
    if (id !== atual && d.acao !== 'fechar') {
      // A ordem é a de uso pelo bot. A aba ativa do navegador não participa.
      this.ids.delete(id);
      this.ids.add(id);
      void this.salvar();
    }
    if (d.acao === 'abrir') return this.abrir(d.endereco, { ...tab, id }, d.nova);
    if (d.acao === 'fechar') {
      if (tab.active) {
        await tabs.ungroup([id]);
        this.soltar(id);
        return { ok: true, texto: 'A aba ficou aberta porque você está nela.' };
      }
      await tabs.remove(id);
      this.ids.delete(id);
      this.conferirClique.delete(id);
      await this.salvar();
      return { ok: true, texto: 'Aba fechada.' };
    }
    if (d.acao === 'rolar') return this.rolar(id, d);
    const ativaControle = d.acao === 'clicar' || d.acao === 'teclar';
    if (tab.active && (ativaControle || ['voltar', 'escrever'].includes(d.acao))) {
      return { texto: 'Você está nessa aba. Mantive a página aberta.' };
    }
    if (ativaControle && this.conferirClique.has(id)) {
      return { texto: 'Use ler para conferir a aba antes de repetir o clique.' };
    }
    const resposta = await this.injetar(id, d);
    if (resposta?.texto === 'campo só do dono') {
      this.dono = id;
      await this.salvar();
    }
    if (!resposta?.ok) return { ...resposta, aba: id };
    if (d.acao === 'ler' && this.conferirClique.delete(id)) {
      await this.salvar();
      // A conferência só vale quando o bot receber a leitura, no fim deste lote.
      return { ...resposta, anteriores: [], aba: id };
    }
    if (resposta.nova) {
      const origem = await this.consultar(id);
      return this.abrir(resposta.nova, { ...origem, id }, true);
    }
    if (d.acao === 'voltar') await tabs.goBack(id);
    if (d.acao === 'voltar' || ativaControle) {
      await pausa(150);
      try { await this.consultar(id); }
      catch {
        if (ativaControle && this.ids.has(id)) {
          this.conferirClique.add(id);
          try { await this.salvar(); } catch { /* A trava em memória continua valendo. */ }
        }
        const feito = d.acao === 'teclar' ? 'Enter acionado.' : d.acao === 'clicar' ? 'O clique foi feito.' : 'A aba voltou.';
        return { executada: true, aba: id, texto: feito + ' Não confirmei o resultado. Confira a aba com ler antes de repetir.' };
      }
    }
    return { ...resposta, aba: id };
  }
}
