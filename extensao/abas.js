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
    // Uma página travada nunca devolve o comando, e a fila inteira esperaria por ela.
    const prazo = (['esperar', 'reagir'].includes(d.acao) || d.teclas ? d.prazoMs ?? 60_000 : 0) + 10_000;
    let relogio;
    const [r] = await Promise.race([
      this.api.scripting.executeScript({ target: { tabId }, func: pagina, args: [d],
        ...(['esperar', 'interromper'].includes(d.acao) && { injectImmediately: true }) }),
      new Promise((_, falhar) => { relogio = setTimeout(() => falhar(new Error('A página não respondeu. Abra o endereço de novo.')), prazo); }),
    ]).finally(() => clearTimeout(relogio));
    this.conferir(tabId);
    return r?.result;
  }

  salvar() {
    return this.api.storage.session.set({ ids: [...this.ids], grupo: this.grupo, dono: this.dono, conferirClique: [...this.conferirClique] });
  }

  soltar(id) {
    if (!this.ids.delete(id)) return;
    this.conferirClique.delete(id);
    if (this.dono === id) this.dono = null;
    void this.salvar();
    void this.api.scripting.executeScript({ target: { tabId: id }, injectImmediately: true, func: pagina, args: [{ acao: 'soltar' }] }).catch(() => {});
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

  async consultar(id, esperar = true, prazo = 5000, sinal) {
    const limite = Date.now() + prazo;
    for (;;) {
      sinal?.throwIfAborted();
      this.conferir(id);
      const tab = await this.api.tabs.get(id);
      this.conferir(id);
      if (tab.groupId !== this.grupo) {
        this.soltar(id);
        throw new Error('Aba fora do grupo.');
      }
      if (!esperar || !tab.pendingUrl && (esperar === 'documento' ? tab.url !== 'about:blank' : tab.status !== 'loading')) return tab;
      if (Date.now() >= limite) throw new Error('A página demorou para carregar.');
      await pausa(100);
    }
  }

  async abrir(endereco, tab, nova, observar = false, sinal) {
    const { tabs, tabGroups } = this.api;
    const u = new URL(endereco);
    if (!/^https?:$/.test(u.protocol) || u.username || u.password) throw new Error('Site inválido.');
    let id = tab?.id;
    if (!tab || nova || tab.active) {
      // O primeiro loading do site já precisa encontrar a aba no grupo.
      sinal?.throwIfAborted();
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
    sinal?.throwIfAborted();
    await tabs.update(id, { url: u.href });
    // No lote abrir + esperar, basta que o novo documento chegue para instalar o observador.
    try { if (!observar) await this.consultar(id); }
    catch { return { executada: true, aba: id, texto: 'O endereço foi aberto. Confira a aba antes de repetir.' }; }
    return { ok: true, texto: `Aba ${id} aberta.`, aba: id };
  }

  /** Aba que o dono pôs no grupo, ou mandou o bot pegar. A página continua onde estava. */
  async adotar(id) {
    this.conferir();
    if (this.ids.has(id)) return;
    this.ids.add(id);
    await this.salvar();
  }

  async pegar(d) {
    const { tabs, tabGroups } = this.api;
    const limpo = s => String(s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
    const todas = (await tabs.query({})).filter(t => /^https?:/.test(t.url ?? ''));
    const palavras = limpo(d.texto).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const achadas = d.aba !== undefined ? todas.filter(t => t.id === d.aba)
      : todas.filter(t => { const onde = limpo(t.title + ' ' + URL.parse(t.url)?.host).replace(/[^\p{L}\p{N}]/gu, ''); return palavras.length ? palavras.every(p => onde.includes(p)) : t.active; });
    if (achadas.length !== 1) {
      const lista = (achadas.length ? achadas : todas).slice(0, 25).map(t => `${t.id}: ${String(t.title).slice(0, 80)} (${URL.parse(t.url)?.host})`);
      return { texto: (achadas.length ? 'Mais de uma aba serve. Repita com o número em aba:\n' : 'Não achei. Abas abertas:\n') + (lista.join('\n') || 'nenhuma') };
    }
    const tab = achadas[0];
    if (!this.ids.has(tab.id)) {
      // Nunca puxe a aba dele para outra janela: abra o grupo onde ela já está.
      const junto = this.ids.size && await tabGroups.get(this.grupo).then(g => g.windowId === tab.windowId, () => false);
      this.conferir();
      const grupo = await tabs.group({ tabIds: [tab.id], ...(junto ? { groupId: this.grupo } : { createProperties: { windowId: tab.windowId } }) });
      this.grupo = grupo;
      if (!junto) await tabGroups.update(grupo, { title: 'DarkLune', color: 'purple' });
      await this.adotar(tab.id);
    }
    this.ids.delete(tab.id); this.ids.add(tab.id);
    await this.salvar();
    return { ok: true, aba: tab.id, texto: `Aba ${tab.id} comigo. Use ler.` };
  }

  async agir(d, sinal) {
    this.conferir();
    const { tabs } = this.api;
    if (d.acao === 'ver') return { ok: true, texto: 'Abas DarkLune: ' + ([...this.ids].join(', ') || 'nenhuma') };
    if (d.acao === 'pegar') return this.pegar(d);
    // Quem fecha a aba à mão enquanto a extensão dorme não avisa ninguém: um número morto prendia todo "abrir".
    if (d.acao === 'abrir' && d.aba === undefined) for (const morta of [...this.ids].reverse()) {
      if (await tabs.get(morta).then(() => true, () => false)) break;
      this.soltar(morta);
    }
    const atual = [...this.ids].at(-1);
    const id = d.aba ?? atual;
    if (d.acao === 'abrir' && id === undefined) return this.abrir(d.endereco, undefined, true, d.observar);
    if (!this.ids.has(id)) return { texto: 'Essa aba não é do DarkLune.' };
    // Só a aba da senha espera o dono. As outras seguem.
    if (this.dono === id && d.acao !== 'fechar' && !(d.acao === 'abrir' && d.nova)) return { texto: 'campo só do dono' };
    const inicio = Date.now();
    const espera = d.acao === 'esperar';
    const tab = espera ? await this.consultar(id, 'documento', d.prazoMs, sinal)
      : await this.consultar(id, d.acao !== 'fechar' && d.acao !== 'abrir');
    if (espera) d = { ...d, decorrido: Date.now() - inicio };
    if (id !== atual && d.acao !== 'fechar') {
      // A ordem é a de uso pelo bot. A aba ativa do navegador não participa.
      this.ids.delete(id);
      this.ids.add(id);
      void this.salvar();
    }
    if (d.acao === 'abrir') return this.abrir(d.endereco, { ...tab, id }, d.nova, d.observar);
    if (d.acao === 'fechar') {
      if (tab.active) {
        await tabs.ungroup([id]);
        this.soltar(id);
        return { ok: true, texto: 'A aba ficou aberta porque você está nela.' };
      }
      await tabs.remove(id);
      this.ids.delete(id);
      this.conferirClique.delete(id);
      if (this.dono === id) this.dono = null;
      await this.salvar();
      return { ok: true, texto: 'Aba fechada.' };
    }
    if (tab.frozen || tab.discarded) {
      // O navegador pôs a aba para dormir. Só recarregar acorda sem trazer a aba para a frente.
      await tabs.reload(id);
      await pausa(300);
      await this.consultar(id);
      if (d.acao !== 'ler') return { aba: id, texto: 'A aba estava dormindo e foi recarregada. Use ler de novo.' };
    }
    if (d.acao === 'rolar') return this.rolar(id, d);
    const ativaControle = d.acao === 'clicar' || d.acao === 'teclar';
    if ((ativaControle || d.acao === 'reagir') && this.conferirClique.has(id)) {
      return { texto: 'Use ler para conferir a aba antes de repetir o clique.' };
    }
    sinal?.throwIfAborted();
    const cancelar = () => void this.injetar(id, { acao: 'interromper', id: d.id }).catch(() => {});
    sinal?.addEventListener('abort', cancelar, { once: true });
    let resposta;
    try {
      resposta = await this.injetar(id, d);
      if (!resposta) throw new Error('A página mudou. Use ler de novo.');
    } catch (e) {
      if ((d.acao === 'reagir' || ativaControle) && this.ids.has(id)) {
        this.conferirClique.add(id);
        await this.salvar();
      }
      throw e;
    } finally { sinal?.removeEventListener('abort', cancelar); }
    if (resposta?.dono || resposta?.texto === 'campo só do dono') {
      this.dono = id;
      await this.salvar();
    }
    if (!resposta?.ok) return { ...resposta, aba: id };
    if (d.acao === 'ler' && !d.inicio && this.conferirClique.delete(id)) {
      await this.salvar();
      // A conferência só vale quando o bot receber a leitura, no fim deste lote.
      return { ...resposta, anteriores: [], aba: id };
    }
    if (resposta.nova) {
      const origem = await this.consultar(id, true, 5000, sinal);
      sinal?.throwIfAborted();
      const nova = await this.abrir(resposta.nova, { ...origem, id }, true, false, sinal);
      return d.acao === 'reagir' ? { ...nova, texto: resposta.texto + '\n' + nova.texto } : nova;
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
        const feito = d.acao === 'teclar' ? 'Teclas acionadas.' : d.acao === 'clicar' ? 'O clique foi feito.' : 'A aba voltou.';
        return { executada: true, aba: id, texto: feito + ' Não confirmei o resultado. Confira a aba com ler antes de repetir.' };
      }
    }
    return { ...resposta, aba: id };
  }
}
