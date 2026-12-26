// A configuração que os sites mostram ("mcpServers": {...}) vira o que o painel cadastra. Também aceita só o endereço.
const idDe = (n) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '').slice(0, 30);
const vazio = (v) => !v || /^<.*>$|^\$\{.*\}$|^(your|sua|seu|xxx|insert)[\w -]*$/i.test(v);

export function lerConfig(bruto) {
  const t = bruto.trim();
  if (/^https:\/\/\S+$/.test(t)) return [{ id: idDe(new URL(t).hostname.replace(/^(mcp|api|www)\./, '').split('.')[0]), nome: new URL(t).hostname, url: t, entrada: 'conta', campos: [] }];
  let j; try { j = JSON.parse(t.startsWith('{') ? t : `{${t}}`); } catch { throw new Error('Não entendi. Cole o endereço https ou o trecho JSON que o site do app mostra.'); }
  const l = j.mcpServers || j.servers || j.mcp?.servers || (j.command || j.url ? { app: j } : j);
  const out = Object.entries(l).filter(([, s]) => s && typeof s === 'object' && (s.command || s.url)).map(([nome, s]) => {
    if (s.args !== undefined && !Array.isArray(s.args)) throw new Error(`Os argumentos de ${nome} precisam estar em uma lista.`);
    if ((s.args || []).length > 40) throw new Error(`${nome} tem mais de 40 argumentos.`);
    const campos = Object.entries({ ...s.env, ...s.headers }).map(([n, v]) => ({ nome: n, segredo: true, obrigatorio: true, valor: vazio(String(v).replace(/^Bearer /i, '')) ? '' : String(v) }));
    return { id: idDe(nome), nome, ...(s.url ? { url: s.url } : { comando: String(s.command), args: (s.args || []).map(String) }), entrada: campos.length ? 'token' : s.url ? 'conta' : 'nenhuma', campos };
  });
  if (!out.length) throw new Error('Não achei nenhum app nesse trecho.');
  return out;
}
