export function filtrarOfertas(ofertas, pais = '', lingua = '', brasileiros = false) {
  const l = ofertas.filter((o) => (!pais || o.paises.includes(pais)) && (!lingua || o.lingua === lingua) && (!brasileiros || o.brasileiro));
  if (l.length <= 60) return l;
  const primeiras = new Map();
  for (const o of l) if (!primeiras.has(o.paises[0])) primeiras.set(o.paises[0], o);
  const escolhidas = new Set(primeiras.values());
  for (const o of l) {
    if (escolhidas.size >= 60) break;
    escolhidas.add(o);
  }
  return l.filter((o) => escolhidas.has(o));
}
