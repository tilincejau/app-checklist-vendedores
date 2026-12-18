# Lince Carros e Motos — instalação

- Planilha (ID): `10OrOSGsNfYEUNjakjqBUx1bcyM-Nm134TGgrOGt5hCA`
- Apps Script (URL): https://script.google.com/macros/s/AKfycbzChL2PQqY5NOvqMt4tzPb1O53UpCJ7NszvfOSg6s8tAqQYFQg3Q3CZKJ3ciqJpHFFB/exec

App separado do de caminhões, mesmo layout e mesmo esquema (login, fila offline, PDF no Drive).
Nesta etapa: **Checklist** (liberado para todos os usuários da aba Usuarios).

## 1. Backend (Apps Script)
1. Abra a planilha **Base_dados_logística_carros_e_motos** › Extensões › Apps Script.
2. Crie sete arquivos e cole: `apps-script/Codigo.gs`, `apps-script/PdfChecklist.gs`, `apps-script/Abastecimento.gs`, `apps-script/Painel.gs`, `apps-script/Historico.gs`, `apps-script/Problemas.gs` e `apps-script/Relatorios.gs`.
   (Se o script NÃO for criado pela própria planilha, preencha `SPREADSHEET_ID` no topo do Codigo.gs.)
3. Implantar › Nova implantação › **App da Web** · Executar como: **Eu** · Quem pode acessar: **Qualquer pessoa**.
4. Autorize (Planilhas + Drive) e copie a URL que termina em `/exec`.

Atualizações depois: Implantar › Gerenciar implantações › lápis › Versão: **Nova versão**. Não use "Nova implantação" (muda o link).

## 2. Frontend
1. No topo do `script.js`, cole a URL em `API_URL`.
2. Suba `index.html`, `script.js`, `style.css`, `sw.js`, `manifest.json` num repositório/pasta própria.
3. A pasta **img/** do zip traz o ícone deste app (icon.svg, icon-192.png, icon-512.png, apple-touch-icon.png). O `logo.png` continua vindo da pasta do app de caminhões. Imagens das placas: `img/placas/PLACA.png` ou `img/PLACA.png` (nome em MAIÚSCULAS, igual na planilha, extensão `.png` minúscula). Sem imagem, aparece a placa desenhada.

## 3. Se os dois apps ficarem no MESMO site (ex.: usuario.github.io/caminhoes e /carros)
O `sw.js` do app de caminhões apaga todo cache que não for o dele. Troque, no sw.js de caminhões, a linha do `activate`:

```js
ks.filter(k => k !== CACHE)
```
por
```js
ks.filter(k => k.startsWith('lince-app-') && k !== CACHE)
```
(O deste app já só mexe nos caches `lince-cm-`. Login, dados e fila também usam chaves próprias, `lince_cm_...`.)

## O que o app grava na planilha
| Onde | Quando |
|---|---|
| `km_atual` (Motos/Carros) | Sempre que o KM digitado for maior. Nunca desce. |
| `km_proxima_troca_oleo` | Só quando o usuário informa um novo (sempre > KM atual). |
| `km_proximo_rodizio` (Carros) | Idem. |
| `dt_/km_troca_pneu_dianteiro/traseiro` (Motos) | Quando marca o pneu como Novo e confirma que trocou. |
| `dt_/km_troca_pneu_dm`, `_dp`, `_tm`, `_tp` (Carros) | Idem, por pneu (DM = dianteiro motorista, DP = dianteiro passageiro, TM/TP = traseiros). As colunas são criadas sozinhas no 1º uso. |
| `motorista` | Só se a célula estiver vazia. |
| `foto_lateral`, `foto_traseira`, `mes_foto` | 1x por mês. |
| `pasta_checklist`, `pasta_fotos` | Se a moto/carro não tiver pasta, cria `Checklists_PLACA` / `Fotos_PLACA` ao lado das que já existem e grava o link. |
| Registro_Abastecimento | 1 linha por abastecimento (criada sozinha): data, placa, combustível, KM, litros, KM rodados, média km/L e `preço_por_litro` (coluna criada sozinha no fim). Abastecer também sobe o `km_atual`. |
| Checklist_Respostas_Motos / _Carros | 1 linha por checklist (cabeçalho criado sozinho). Reenvio do mesmo checklist não duplica. |

PDF: `pasta do veículo / ANO / MMAAAA / Checklist_PLACA_dd-mm-aaaa_HHhMM.pdf`, 1 página, com as fotos do mês quando enviadas.

## Regras ajustáveis (topo do script.js)
- `ALERTA_OLEO_KM` moto 300 / carro 1.000 — amarelo quando faltar até isso.
- `SUGESTAO_OLEO_KM` moto 1.000 / carro 10.000 — botão "KM atual + X". **Confira o intervalo real das motos.**
- `VIDA_PNEU_MOTO_KM` dianteiro 18.000 / traseiro 12.000 — base da barra de vida e da sugestão (<15% Novo, <85% Boas, senão Careca).
- `VIDA_PNEU_CARRO_KM` 40.000 — mesma regra, para cada um dos 4 pneus do carro (só depois que a troca do pneu for registrada).
- `VIDA_RELACAO_KM` 20.000 — vida estimada do kit relação da moto (semáforo e barra da Ficha Técnica).
- `LIMITE_LITROS` moto 20 / carro 70 — acima disso o abastecimento pede confirmação.
- `PRECO_LITRO_MIN` / `PRECO_LITRO_MAX` 2,50 / 10,00 — preço por litro fora disso não deixa salvar (mude também no `Abastecimento.gs`, que tem a mesma trava).
- `SALTO_KM_MAX` moto 3.000 / carro 5.000 — pede confirmação se o KM subir mais que isso.
- Veículo com "EV" ou "ELÉTRICO" no modelo não tem bloco de óleo.

## Ao atualizar o Apps Script
Cole de novo **os sete** arquivos (Codigo.gs, PdfChecklist.gs, Abastecimento.gs, Painel.gs, Historico.gs, Problemas.gs e Relatorios.gs) e crie uma **Nova versão** em Gerenciar implantações. O rodapé do app mostra a versão do servidor (cm-v12).

## Painel do Gestor
Aparece só para quem tem **ADMIN** ou **GERENTE** na coluna `perfil` da aba Usuarios (o servidor também confere). Quem já estava logado precisa sair e entrar de novo para o botão aparecer.

## Ficha Técnica
Só ADMIN e GERENTE. Toda edição feita pela ficha fica registrada na aba **Log_Edicoes_Ficha** (data, usuário, placa, campo, de, para), criada sozinha.
**Alertas da Frota** (menu, só ADMIN e GERENTE): cards Óleos, Kit Relação, Pneus e Rodízio com semáforo; tocando abre a lista com o botão Atualizar (mesma edição da ficha, também registrada no log).
Semáforos: óleo e rodízio pelo KM que falta; kit relação e pneus pelo % da vida estimada (verde < 60%, amarelo 60–85%, vermelho a partir de 85%). Pneu marcado CARECA no último checklist fica vermelho.

## Licenciamento e IPVA
Aba **Documentos**: `licenciamento_ano` e `ipva_ano` = ano do **último pago**. O app calcula o próximo vencimento pelo final da placa (calendário de SP: licenciamento de julho, final 1-2, a dezembro, final 0; IPVA em janeiro, dia 12 a 23 conforme o final — confira as datas todo ano na Sefaz-SP e ajuste `IPVA_DIA_JAN` no `script.js` se mudarem). Placa nova da frota entra sozinha na aba. Só ADMIN e GERENTE veem e atualizam (o app grava `atualizado_em` e `usuario`).

## Envio do checklist em duas etapas
1. **Respostas** (o app mostra a barra e espera só isto): grava a linha em Checklist_Respostas e atualiza KM, óleo, pneus etc. Leva poucos segundos.
2. **Fotos e PDF** (segundo plano): completa a mesma linha (Foto Lateral, Foto Traseira, Link PDF), que fica como "Enviando..." / "Gerando PDF..." até terminar.
Se a gravação passar de 1 minuto, o app libera a pessoa e termina em segundo plano (aviso no topo).

## Histórico mensal (Historico_Motos e Historico_Carros)
Guarda 1 linha por placa por mês com os dados de troca (Motos: kit relação, bateria, pneus dianteiro/traseiro; Carros: os 4 pneus).
As colunas correspondentes nas abas Motos e Carros viram **fórmula** e mostram sempre o **último mês** do histórico.

**Preparação (1 vez):** no editor do Apps Script, escolha a função `prepararHistorico` e clique em **Executar**. Ela:
1. salva uma cópia da planilha na pasta de backup: `ANO/MM. <nome da planilha> - antes do histórico`;
2. cria as abas de histórico e copia os dados atuais para o mês atual;
3. troca as colunas da aba Motos/Carros pela fórmula (uma fórmula na linha 2 preenche a coluna toda);
4. instala o gatilho do **dia 1º às 2h**, que (a) salva o **backup da planilha inteira** do mês que terminou na pasta do Drive (`2026/12. <nome da planilha>`) e (b) copia a linha de cada placa para o mês novo.

Pasta de backup: `PASTA_BACKUP_ID` no topo do `Historico.gs` (hoje: https://drive.google.com/drive/folders/1LXgpIU6USY3J2UH-vAIha-SWFogEf_2P). A subpasta do ano é criada sozinha. O backup fica **fora** da planilha, para ela não crescer.

Rodar de novo não duplica nada. **Depois disso, não digite nessas colunas na aba Motos/Carros** (quebra a fórmula):
edite a linha do **mês atual** no histórico, ou use a Ficha Técnica do app. O app (checklist e ficha) já grava no histórico sozinho.
Para voltar um valor antigo: copie da linha do mês anterior para a do mês atual.
**Fórmulas das abas Motos e Carros.** Nesta planilha, fórmula gravada pelo script dá `#ERROR!`/`#NAME?`, mas digitada à mão funciona. Por isso você digita só UMA fórmula modelo e o script copia para as demais colunas e linhas:
- Motos, célula F2: `=SE($A2="";"";PROCX($A2;Historico_Motos!$B:$B;Historico_Motos!C:C;"";0;-1))`
- Carros, linha 2 da coluna km_troca_pneu_dm (M2): `=SE($A2="";"";PROCX($A2;Historico_Carros!$B:$B;Historico_Carros!C:C;"";0;-1))`
Depois rode `reinstalarFormulas` (também acerta o fuso para São Paulo). O `C:C` fica sem `$` para andar junto com a coluna.
As fórmulas procuram a placa de baixo para cima no histórico, então não ordene as abas Historico_* (ou ordene só pela coluna Mês, do mais antigo para o mais novo).


## Problemas Encontrados (ADMIN e GERENTE)
Menu > **Problemas Encontrados**, agrupado por placa, igual ao app de caminhões. Os problemas vêm de:
- **KM com erro**: sem KM atual; checklist com KM menor que o da base; próxima troca de óleo muito à frente (moto > 3.000 km, carro > 15.000 km); KM da troca da relação ou de pneu maior que o KM atual; rodízio > 15.000 km à frente. Botão **Corrigir KM** abre a ficha técnica na parte certa.
- Último checklist: itens faltando/com problema (freio, cinto, retrovisor = Alta) e observação do motorista.
- Óleo, kit relação, pneus e rodízio (vermelho = Alta, amarelo = Média) e Licenciamento/IPVA.

Plano de ação (por item ou da placa inteira): **Data, Solução / plano de ação, Prioridade, Status e Prazo** (ou "Sem definição"). Fica na aba **Plano_Acao**, criada sozinha no primeiro salvamento (uma linha por problema; salvar de novo atualiza a mesma linha).
Problema de dado (KM, óleo, pneus, documentos) some sozinho quando o dado é corrigido; se for marcado Concluído e o dado continuar errado 2 dias depois, volta como **Reaberto**. Problema do checklist volta como Reaberto se aparecer de novo num checklist novo.
Limites no topo do script.js: `OLEO_LONGE_KM`, `RODIZIO_LONGE_KM`, `ITENS_ALTA`.


## Relatórios em PDF (iguais aos da logística)
- **Problemas**: `Problemas_Comercial_aaaa_mm.pdf` na pasta https://drive.google.com/drive/folders/1dgdHo4PrSlmjXLbebgRGveCnAFT1KJbw, organizado em `ano > mês` (ex.: `2026 > 12. Dezembro`). Agrupado por placa, com KPIs, pontos de melhoria, "o que foi feito no mês" e **assinaturas em todas as páginas** (nomes em `ASSINATURAS_REL` no topo do `Relatorios.gs`).
- **Painel do Gerente**: `Painel_Gerente_Comercial_aaaa_mm.pdf` na pasta https://drive.google.com/drive/folders/1bunQksgnGRr3XWTop8dk-yl5FbC0xcmo, também `ano > mês`. Motos e carros (gasolina, álcool, média, gasto em R$), destaques para a reunião, consumo por veículo, checklists do mês, problemas por categoria, planos resolvidos e Licenc./IPVA.
- Pelo app: **Gerar PDF desta lista** (Problemas Encontrados, respeita o filtro) e **Relatório PDF do mês** (Painel do Gestor, mês escolhido). Gerar de novo no mesmo mês substitui o arquivo.
- Automático: rode **`instalarRelatorios`** UMA vez no editor. Problemas: toda sexta ~11h (problemas abertos, arquivo do mês). Painel do Gerente: todo dia 1º ~7h (mês que fechou).
- Na mão pelo editor: `gerarRelatorioProblemas`, `gerarPainelMesPassado`, `gerarPainelMesAtual`.
