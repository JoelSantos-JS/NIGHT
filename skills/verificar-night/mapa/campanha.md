# Campanha na Meta

- **O que é:** monta o teste de criativo da oferta na Meta, sempre PAUSADO. Ativar é do Joel, no Gerenciador.
- **Como chegar:** rascunho: "monta a campanha da oferta 2" (não chama a Meta). Montar de verdade: "aprovo montar a
  campanha da oferta 2 com R$ 20 por dia" (decisão do Joel, só por voz, terminal ou painel). Desempenho: "como está a
  campanha da oferta 2?" (só leitura).
- **Código:** `src/ads/` (campaign, meta-graph-writer, meta-reader).
- **Saída:** a campanha pausada na conta de anúncios; nada local além do log de eventos do trabalho.
- **Armadilhas:** dinheiro: nenhum bot monta, ativa ou muda orçamento; app da Meta em modo de desenvolvimento bloqueia o
  anúncio; números de desempenho só o que a Meta devolveu, nunca estimativa.
