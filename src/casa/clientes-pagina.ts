import type { Page } from 'playwright-core';
import { parar } from './clientes-rede.ts';

export const perfis = [
  ['com pressa', 390, 844, 0], ['desconfiado', 1280, 800, 25], ['celular pequeno', 320, 568, 45],
  ['internet ruim', 360, 720, 350], ['volta no meio', 412, 915, 30], ['digita errado', 375, 667, 10],
  ['clica duas vezes', 1366, 768, 20], ['só lê o preço', 393, 852, 15],
  ['reembolso ou suporte', 1024, 768, 35], ['teclado e letra grande', 800, 600, 5],
].map(([nome, width, height, atraso]) => ({ nome: String(nome), width: Number(width), height: Number(height), atraso: Number(atraso) }));

// Executada no navegador, inclusive depois de uma troca de tela sem mudança de URL.
export function inspecionar() {
  const base = document.querySelector('dialog:modal') ?? document;
  const itens = [], cortes = [], usados = new Map<string, number>();
  const seletor = 'a[href],button,input,select,textarea,summary,[onclick],[tabindex]:not([tabindex="-1"]),[contenteditable=true],[role=button],[role=tab],[role=link],[role=checkbox],[role=menuitem]';
  for (const e of document.querySelectorAll('[data-ensaio]')) e.removeAttribute('data-ensaio');
  for (const e of base.querySelectorAll<HTMLElement>('*')) {
    if (!e.offsetWidth || !e.offsetHeight || e.closest('[hidden],[inert]')) continue;
    const css = getComputedStyle(e);
    if (css.visibility === 'hidden' || css.opacity === '0') continue;
    if (e.innerText && e.clientWidth > 5 && e.clientHeight > 5 && !e.matches('select,input,textarea') &&
      ((e.scrollWidth > e.clientWidth + 2 && /hidden|clip/.test(css.overflowX) && css.textOverflow !== 'ellipsis') ||
       (e.scrollHeight > e.clientHeight + 2 && /hidden|clip/.test(css.overflowY))) &&
      [...e.childNodes].some(n => n.nodeType === 3 && n.textContent?.trim())) cortes.push(e.innerText.slice(0, 70));
    if ((!e.matches(seletor) && !e.onclick) || e.matches(':disabled,[aria-disabled=true],[readonly],[type=hidden],[type=password],[type=file],[download],[autocomplete^=cc-]')) continue;
    const campo = e as HTMLInputElement, link = e as HTMLAnchorElement;
    const tipo = e instanceof HTMLSelectElement ? 'lista' : e.isContentEditable || e instanceof HTMLTextAreaElement ? 'texto'
      : e instanceof HTMLInputElement ? e.type : e.localName;
    const rotulo = (e.getAttribute('aria-label') || campo.labels?.[0]?.innerText || e.innerText || campo.placeholder || e.title || campo.name || campo.value || e.id || tipo).trim().replace(/\s+/g, ' ').slice(0, 90);
    const chave = e.id ? '#' + e.id : tipo + ' ' + (e.dataset.clienteRotulo ??= rotulo);
    const n = (usados.get(chave) ?? 0) + 1;
    usados.set(chave, n);
    const destino = link.href || campo.getAttribute('formaction') || campo.form?.getAttribute('action') || '';
    const opcoes = e instanceof HTMLSelectElement ? [...e.options].filter(o => !o.disabled && o.value).map(o => o.value) : [];
    const ancora = link.hash && link.pathname === location.pathname && !link.hash.startsWith('#/') ? link.hash.slice(1) : '';
    itens.push({ id: chave + ':' + n, tipo, rotulo, destino, opcoes, modo: e.inputMode, risco: [e.id, e.className, e.getAttribute('onclick'), destino, rotulo].join(' '),
      quebrado: ancora && !document.getElementById(decodeURIComponent(ancora)) && !document.getElementsByName(ancora).length,
      externo: !!link.href && link.origin !== location.origin, marcado: e.matches(':checked,[aria-selected=true],[aria-current=page]') });
    e.dataset.ensaio = String(itens.length);
  }
  const texto = document.body?.innerText ?? '';
  const estado = [location.href, document.title, texto, document.body?.innerHTML.replace(/ data-ensaio="\d+"/g, ''), scrollY,
    [...document.querySelectorAll('input,select,textarea')].map(e => [(e as HTMLInputElement).value, e.matches(':checked,:invalid')])];
  return { itens, texto, estado: JSON.stringify(estado), cortes, excesso: document.documentElement.scrollWidth - innerWidth };
}

type Item = ReturnType<typeof inspecionar>['itens'][number];
export type Passo = { acao: string; id?: string; valor?: string; texto: string };

export function decidir(i: Item, perfil: string, sorte: number): Passo | null {
  if (i.externo || parar(i.risco) || (i.tipo === 'lista' && !i.opcoes.length)) return null;
  let acao = 'Clicar', valor: string | undefined;
  if (i.tipo === 'lista') {
    acao = 'Escolher';
    valor = i.opcoes[sorte % i.opcoes.length];
  } else if (/^(text|texto|email|url|tel|number|search|date|time|month|week|datetime-local)$/.test(i.tipo)) {
    acao = 'Preencher';
    const dados: Record<string, string> = { email: 'teste@example.invalid', url: 'https://example.invalid', tel: '00000000000', date: '2026-01-01', month: '2026-01', week: '2026-W01', time: '12:00', 'datetime-local': '2026-01-01T12:00' };
    valor = dados[i.tipo] ?? (i.tipo === 'number' || /decimal|numeric/.test(i.modo) ? '12' : 'Teste ' + sorte % 100);
  } else if (perfil === 'teclado e letra grande') acao = 'Teclado';
  else if (perfil === 'clica duas vezes') acao = 'Duplo';
  return { id: i.id, acao, valor, texto: acao + ' “' + i.rotulo + '”' + (valor ? ' com ' + valor : '') };
}

export async function agir(p: Page, passo: Passo, item: Item, indice: number): Promise<string | undefined> {
  const alvo = p.locator('[data-ensaio="' + (indice + 1) + '"]');
  if (item.quebrado) return 'Link quebrado ' + item.destino;
  if (item.tipo === 'a') await alvo.evaluate(e => e.removeAttribute('target'));
  await alvo.scrollIntoViewIfNeeded();
  const antes = await p.evaluate(inspecionar);
  if (passo.acao === 'Escolher') await alvo.selectOption(passo.valor!);
  else if (passo.valor !== undefined) await alvo.fill(passo.valor);
  else if (passo.acao === 'Teclado') {
    for (let n = 0; n <= antes.itens.length + 1 && !await alvo.evaluate(e => e === document.activeElement); n++) await p.keyboard.press('Tab');
    if (!await alvo.evaluate(e => e === document.activeElement)) return 'Não recebe foco pelo teclado';
    await alvo.press(/checkbox|radio/.test(item.tipo) ? 'Space' : 'Enter');
  } else if (passo.acao === 'Duplo') await alvo.dblclick();
  else await alvo.click();
  if (passo.valor !== undefined || passo.acao === 'Duplo' || !/^(button|submit|image|a|div|span)$/.test(item.tipo) || item.marcado) return;
  if (await alvo.count() && await alvo.evaluate(e => !!(e as HTMLButtonElement).form?.querySelector(':invalid'))) return;
  if ((await p.evaluate(inspecionar)).estado === antes.estado) {
    await p.waitForTimeout(400);
    if ((await p.evaluate(inspecionar)).estado === antes.estado) return 'Sem efeito visível em “' + item.rotulo + '”';
  }
}
