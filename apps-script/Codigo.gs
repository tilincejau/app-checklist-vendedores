/* =========================================================
   LINCE CARROS E MOTOS - GOOGLE APPS SCRIPT (BACKEND)
   Planilha: Base_dados_logística_carros_e_motos
   Abas usadas: Usuarios, Motos, Carros, Motoristas,
                Checklist_Respostas_Motos, Checklist_Respostas_Carros
   As colunas são achadas pelo NOME do cabeçalho (linha 1):
   pode inserir/mover colunas na planilha que nada quebra.
   ========================================================= */

// Deixe vazio se este script foi criado pela própria planilha (Extensões > Apps Script).
// Se for um projeto separado, cole aqui o ID da planilha (o trecho do link entre /d/ e /edit).
var SPREADSHEET_ID = "";

// Pastas-mãe do Drive para veículos que ainda não têm pasta (colunas pasta_checklist / pasta_fotos).
// Vazio = usa a mesma pasta-mãe das pastas que já existem na planilha (ou cria uma na raiz do Drive).
var PASTA_PAI_CHECKLIST = "";
var PASTA_PAI_FOTOS = "";

var VERSAO_BACKEND = "cm-v1";
var SESSAO_DIAS = 60;
var TENTATIVAS_MAX = 5;
var BLOQUEIO_SEGUNDOS = 15 * 60;
var HASH_ROUNDS = 300;
var CACHE_MINUTOS = 10;
var LOGO_URL = "https://i.postimg.cc/x1Dpgf8n/capa-app-logistica-(400-x-400-px)-(2).png";

// Semáforo (iguais aos do app): amarelo quando faltar até este KM
var ALERTA_OLEO_KM = { MOTO: 300, CARRO: 1000 };
var ALERTA_RODIZIO_KM = 1000;

var ITENS_OK = { MOTO: "TODOS OS ITENS ESTÃO NA MOTO", CARRO: "TODOS OS ITENS ESTÃO NO CARRO" };

function planilha() { return SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet(); }
function retornarJSON(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function normCab(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
function limparPlaca(t) { return String(t || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase(); }
function num(v) { if (typeof v === "number") return v; var n = parseFloat(String(v == null ? "" : v).replace(/\./g, "").replace(",", ".")); return isNaN(n) ? 0 : n; }
function esc(t) { return String(t == null ? "" : t).replace(/[&<>"]/g, function(c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
function milhar(n) { return String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g, "."); }
function isoData(v) { return v instanceof Date ? Utilities.formatDate(v, "America/Sao_Paulo", "yyyy-MM-dd") : String(v || "").slice(0, 10); }

/* =========================================================
   ROTAS
   ========================================================= */
function doGet() { return retornarJSON({ erro: "Acesso negado. Use o aplicativo.", sessao_invalida: true }); }

function doPost(e) {
  try {
    var dados = JSON.parse(e.postData.contents);
    if (dados.acao === "login") return verificarLogin(dados.usuario, dados.senha);
    var sessao = validarSessao(dados.token);
    if (!sessao) return retornarJSON({ erro: "Sessão expirada. Entre novamente no app.", sessao_invalida: true });
    delete dados.token;
    dados.usuario = sessao.u; // quem fez é sempre quem está logado
    if (dados.acao === "logout") { encerrarSessao(sessao.token); return retornarJSON({ sucesso: true }); }
    if (dados.acao === "buscar_inicial") return buscarInicial(dados.forcar === true);
    if (dados.acao === "diagnostico") return retornarJSON({ sucesso: true, versao_backend: VERSAO_BACKEND });
    if (dados.acao === "salvar_checklist") { var r = salvarChecklist(dados); invalidarCache(); return retornarJSON(r); }
    return retornarJSON({ erro: "Ação não encontrada: " + dados.acao });
  } catch (erro) { return retornarJSON({ erro: "Erro: " + erro.message }); }
}

/* =========================================================
   LOGIN E SESSÃO (mesmo esquema do app de caminhões)
   - senha em texto na aba Usuarios vira hash no 1º login
   - o celular guarda só um código de acesso (token), nunca a senha
   ========================================================= */
function hexDe(bytes) { return bytes.map(function(b) { var h = (b & 0xff).toString(16); return h.length === 1 ? "0" + h : h; }).join(""); }
function gerarHashSenha(senha, sal, rounds) { var h = sal + String(senha); for (var i = 0; i < rounds; i++) h = hexDe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + sal, Utilities.Charset.UTF_8)); return h; }
function senhaParaGravar(senha) { var sal = Utilities.getUuid().replace(/-/g, ""); return "sha256$" + HASH_ROUNDS + "$" + sal + "$" + gerarHashSenha(senha, sal, HASH_ROUNDS); }
function conferirSenha(digitada, gravada) {
  gravada = String(gravada).trim();
  if (gravada.indexOf("sha256$") === 0) { var p = gravada.split("$"); return gerarHashSenha(digitada, p[2], parseInt(p[1], 10)) === p[3]; }
  return gravada !== "" && gravada === String(digitada).trim();
}
function verificarLogin(u, s) {
  var userReq = String(u || "").trim().toLowerCase();
  if (!userReq || !s) return retornarJSON({ sucesso: false, erro: "Preencha usuário e senha" });
  var cache = CacheService.getScriptCache(), chave = "tent_" + userReq;
  var tent = parseInt(cache.get(chave) || "0", 10);
  if (tent >= TENTATIVAS_MAX) return retornarJSON({ sucesso: false, erro: "Muitas tentativas erradas. Aguarde 15 minutos." });
  var aba = planilha().getSheetByName("Usuarios");
  if (!aba) return retornarJSON({ erro: "Aba 'Usuarios' não existe na planilha!" });
  var d = aba.getDataRange().getValues();
  for (var i = 1; i < d.length; i++) {
    if (String(d[i][0]).trim().toLowerCase() !== userReq) continue;
    if (conferirSenha(s, d[i][1])) {
      if (String(d[i][1]).trim().indexOf("sha256$") !== 0) aba.getRange(i + 1, 2).setValue(senhaParaGravar(String(s).trim()));
      cache.remove(chave);
      var usuario = String(d[i][0]).trim();
      return retornarJSON({ sucesso: true, token: criarSessao(usuario), usuario: usuario, perfil: String(d[i][2] || "").trim().toUpperCase(), versao_backend: VERSAO_BACKEND });
    }
    break;
  }
  cache.put(chave, String(tent + 1), BLOQUEIO_SEGUNDOS);
  return retornarJSON({ sucesso: false });
}
function criarSessao(usuario) {
  var props = PropertiesService.getScriptProperties();
  var todas = props.getProperties(), agora = Date.now();
  for (var k in todas) if (k.indexOf("sess_") === 0) { try { if (JSON.parse(todas[k]).exp < agora) props.deleteProperty(k); } catch (e) { props.deleteProperty(k); } }
  var token = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
  props.setProperty("sess_" + token, JSON.stringify({ u: usuario, exp: agora + SESSAO_DIAS * 86400000 }));
  return token;
}
function validarSessao(token) {
  if (!token || !/^[a-f0-9]{64}$/.test(String(token))) return null;
  var cache = CacheService.getScriptCache(), c = cache.get("s_" + token);
  if (c) { c = JSON.parse(c); c.token = token; return c; }
  var props = PropertiesService.getScriptProperties(), bruto = props.getProperty("sess_" + token);
  if (!bruto) return null;
  var s = JSON.parse(bruto);
  if (s.exp < Date.now()) { props.deleteProperty("sess_" + token); return null; }
  if (s.exp - Date.now() < SESSAO_DIAS * 86400000 / 2) { s.exp = Date.now() + SESSAO_DIAS * 86400000; props.setProperty("sess_" + token, JSON.stringify(s)); }
  cache.put("s_" + token, JSON.stringify({ u: s.u }), 600);
  s.token = token; return s;
}
function encerrarSessao(token) { PropertiesService.getScriptProperties().deleteProperty("sess_" + token); CacheService.getScriptCache().remove("s_" + token); }
// Rode manualmente no editor para desconectar todos os celulares
function encerrarTodasSessoes() { var p = PropertiesService.getScriptProperties(), t = p.getProperties(); for (var k in t) if (k.indexOf("sess_") === 0) p.deleteProperty(k); }

/* =========================================================
   COLUNAS DAS ABAS MOTOS / CARROS (pelo nome do cabeçalho)
   ========================================================= */
var CAMPOS = {
  comum: { placa: ["placa"], modelo: ["modelo", "tipo"], motorista: ["motorista"], km_atual: ["kmatual"],
           km_oleo: ["kmproximatrocaoleo", "kmoleo"], link_documento: ["linkdocumento"], foto_lateral: ["fotolateral"],
           foto_traseira: ["fototraseira"], mes_foto: ["mesfoto"], pasta_checklist: ["pastachecklist"], pasta_fotos: ["pastafotos"] },
  MOTO: { dt_pneu_d: ["dttrocapneudianteiro"], km_pneu_d: ["kmtrocapneudianteiro"], dt_pneu_t: ["dttrocapneutraseiro"], km_pneu_t: ["kmtrocapneutraseiro"] },
  CARRO: { km_rodizio: ["kmproximorodizio"] }
};
var ABA_TIPO = { MOTO: "Motos", CARRO: "Carros" };
var _cols = {};
function colunas(tipo, aba) {
  if (_cols[tipo]) return _cols[tipo];
  var cab = aba.getRange(1, 1, 1, Math.max(aba.getLastColumn(), 1)).getValues()[0].map(normCab);
  var C = {}, campos = Object.assign({}, CAMPOS.comum, CAMPOS[tipo]);
  for (var k in campos) {
    var col = 0;
    for (var j = 0; j < campos[k].length && !col; j++) col = cab.indexOf(campos[k][j]) + 1;
    if (!col) { // cria a coluna que faltar logo depois da última preenchida
      var ult = 0; for (var i = cab.length - 1; i >= 0; i--) if (cab[i]) { ult = i + 1; break; }
      aba.getRange(1, ult + 1).setValue(campos[k][0] === "kmproximorodizio" ? "km_proximo_rodizio" : k);
      cab[ult] = normCab(k); col = ult + 1;
    }
    C[k] = col;
  }
  _cols[tipo] = C; return C;
}
function cv(linha, col) { return col ? linha[col - 1] : ""; }

/* =========================================================
   ABAS DE RESPOSTA
   ========================================================= */
var CAB_RESP = {
  MOTO: ["Data", "Placa", "Modelo", "Motorista", "KM Anterior", "KM Atual", "Itens Faltando / Com Problema", "Próx. Troca Óleo (KM)", "Óleo - Situação",
         "Pneu Dianteiro", "Pneu Dianteiro - Vida", "Pneu Traseiro", "Pneu Traseiro - Vida", "Observação", "Foto Lateral", "Foto Traseira", "Link PDF", "Usuário", "ID Transação"],
  CARRO: ["Data", "Placa", "Modelo", "Motorista", "KM Anterior", "KM Atual", "Itens Faltando / Com Problema", "Próx. Troca Óleo (KM)", "Óleo - Situação",
          "Pneu Dianteiro Motorista", "Pneu Dianteiro Passageiro", "Pneu Traseiro Motorista", "Pneu Traseiro Passageiro", "Próx. Rodízio (KM)", "Rodízio - Situação",
          "Observação", "Foto Lateral", "Foto Traseira", "Link PDF", "Usuário", "ID Transação"]
};
var ABA_RESP = { MOTO: "Checklist_Respostas_Motos", CARRO: "Checklist_Respostas_Carros" };
function abaResposta(ss, tipo) {
  var aba = ss.getSheetByName(ABA_RESP[tipo]) || ss.insertSheet(ABA_RESP[tipo]);
  if (!String(aba.getRange(1, 1).getValue()).trim()) {
    aba.getRange(1, 1, 1, CAB_RESP[tipo].length).setValues([CAB_RESP[tipo]]).setFontWeight("bold").setBackground("#1a4d2e").setFontColor("#ffffff");
    aba.setFrozenRows(1);
  }
  return aba;
}
function idxCab(cab, nome) { return cab.map(normCab).indexOf(normCab(nome)); }

/* =========================================================
   CARGA INICIAL (com cache de 10 min; qualquer gravação apaga)
   ========================================================= */
function buscarInicial(forcar) {
  var cache = CacheService.getScriptCache();
  if (!forcar) { var c = cache.get("ini_cm"); if (c) return ContentService.createTextOutput(c).setMimeType(ContentService.MimeType.JSON); }
  var json = JSON.stringify(montarDadosIniciais());
  try { if (json.length < 95000) cache.put("ini_cm", json, CACHE_MINUTOS * 60); } catch (e) {}
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}
function invalidarCache() { try { CacheService.getScriptCache().remove("ini_cm"); } catch (e) {} }

function montarDadosIniciais() {
  var ss = planilha(), frota = {}, motoristas = {}, historico = [];
  ["MOTO", "CARRO"].forEach(function(tipo) {
    var aba = ss.getSheetByName(ABA_TIPO[tipo]); if (!aba) return;
    var C = colunas(tipo, aba), val = aba.getDataRange().getValues();
    for (var i = 1; i < val.length; i++) {
      var placa = limparPlaca(cv(val[i], C.placa)); if (!placa) continue;
      var mot = String(cv(val[i], C.motorista) || "").trim(); if (mot) motoristas[mot] = 1;
      var v = { placa: placa, tipo: tipo, modelo: String(cv(val[i], C.modelo) || ""), motorista: mot,
                km_atual: num(cv(val[i], C.km_atual)), km_oleo: num(cv(val[i], C.km_oleo)),
                mes_foto: (function(m) { return m instanceof Date ? Utilities.formatDate(m, "America/Sao_Paulo", "yyyy-MM") : String(m || "").replace("'", "").slice(0, 7); })(cv(val[i], C.mes_foto)),
                link_documento: String(cv(val[i], C.link_documento) || "") };
      if (tipo === "MOTO") {
        v.pneu_d = { km: num(cv(val[i], C.km_pneu_d)), data: isoData(cv(val[i], C.dt_pneu_d)) };
        v.pneu_t = { km: num(cv(val[i], C.km_pneu_t)), data: isoData(cv(val[i], C.dt_pneu_t)) };
      } else v.km_rodizio = num(cv(val[i], C.km_rodizio));
      frota[placa] = v;
    }
    // último checklist de cada placa + histórico para o "feito nesta semana"
    var resp = ss.getSheetByName(ABA_RESP[tipo]);
    if (resp && resp.getLastRow() > 1) {
      var r = resp.getDataRange().getValues(), cab = r[0];
      var iD = idxCab(cab, "Data"), iP = idxCab(cab, "Placa"), iU = idxCab(cab, "Usuário"), iK = idxCab(cab, "KM Atual");
      var pneusCab = tipo === "MOTO" ? ["Pneu Dianteiro", "Pneu Traseiro"] : ["Pneu Dianteiro Motorista", "Pneu Dianteiro Passageiro", "Pneu Traseiro Motorista", "Pneu Traseiro Passageiro"];
      for (var j = r.length - 1; j >= 1; j--) {
        var p = limparPlaca(r[j][iP]); if (!p) continue;
        var dt = r[j][iD] instanceof Date ? Utilities.formatDate(r[j][iD], "America/Sao_Paulo", "yyyy-MM-dd'T'HH:mm") : String(r[j][iD] || "");
        if (historico.length < 400) historico.push({ data: dt, placa: p });
        if (frota[p] && !frota[p].ultimo) frota[p].ultimo = { data: dt, usuario: String(r[j][iU] || ""), km: num(r[j][iK]), pneus: pneusCab.map(function(n) { var k = idxCab(cab, n); return k >= 0 ? String(r[j][k] || "") : ""; }) };
      }
    }
  });
  var abaMot = ss.getSheetByName("Motoristas");
  if (abaMot && abaMot.getLastRow() > 1) abaMot.getRange(2, 1, abaMot.getLastRow() - 1, 1).getValues().forEach(function(l) { var n = String(l[0] || "").trim(); if (n) motoristas[n] = 1; });
  return { sucesso: true, frota: frota, motoristas: Object.keys(motoristas).sort(), historico: historico, versao_backend: VERSAO_BACKEND,
           gerado_em: Utilities.formatDate(new Date(), "America/Sao_Paulo", "dd/MM/yyyy HH:mm") };
}

/* =========================================================
   PASTAS DO DRIVE
   - colunas pasta_checklist / pasta_fotos aceitam o LINK da pasta ou só o ID
   - sem pasta: cria "Checklists_PLACA" / "Fotos_PLACA" e grava o link na planilha
   - dentro dela: ANO / MMAAAA (igual ao app de caminhões)
   ========================================================= */
function idDaPasta(v) { var s = String(v || "").trim(); var m = s.match(/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/); return m ? m[1] : (/^[\w-]{20,}$/.test(s) ? s : ""); }
function subpasta(pai, nome) { var it = pai.getFoldersByName(nome); return it.hasNext() ? it.next() : pai.createFolder(nome); }
function pastaDoMes(pasta) {
  var hoje = new Date();
  try { return subpasta(subpasta(pasta, Utilities.formatDate(hoje, "America/Sao_Paulo", "yyyy")), Utilities.formatDate(hoje, "America/Sao_Paulo", "MMyyyy")); } catch (e) { return pasta; }
}
function pastaPai(tipoPasta, aba, col) {
  var fixo = tipoPasta === "fotos" ? PASTA_PAI_FOTOS : PASTA_PAI_CHECKLIST;
  if (fixo) { try { return DriveApp.getFolderById(fixo); } catch (e) {} }
  var props = PropertiesService.getScriptProperties(), chave = "pai_" + tipoPasta, salvo = props.getProperty(chave);
  if (salvo) { try { return DriveApp.getFolderById(salvo); } catch (e) {} }
  var val = aba.getRange(2, col, Math.max(aba.getLastRow() - 1, 1), 1).getValues();
  for (var i = 0; i < val.length; i++) {
    var id = idDaPasta(val[i][0]); if (!id) continue;
    try { var pais = DriveApp.getFolderById(id).getParents(); if (pais.hasNext()) { var p = pais.next(); props.setProperty(chave, p.getId()); return p; } } catch (e) {}
  }
  var nome = tipoPasta === "fotos" ? "Lince Carros e Motos - Fotos" : "Lince Carros e Motos - Checklists";
  var it = DriveApp.getFoldersByName(nome), nova = it.hasNext() ? it.next() : DriveApp.createFolder(nome);
  props.setProperty(chave, nova.getId()); return nova;
}
function pastaDoVeiculo(aba, linha, col, tipoPasta, placa) {
  var id = idDaPasta(aba.getRange(linha, col).getValue());
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* apagada ou sem acesso: cria outra */ } }
  var nova = pastaPai(tipoPasta, aba, col).createFolder((tipoPasta === "fotos" ? "Fotos_" : "Checklists_") + placa);
  aba.getRange(linha, col).setValue(nova.getUrl());
  return nova;
}
function salvarImagem(b64, nome, pasta) {
  var bytes = Utilities.base64Decode(String(b64).split(",")[1] || b64);
  var f = pasta.createFile(Utilities.newBlob(bytes, "image/jpeg", nome));
  f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return f.getUrl();
}

/* =========================================================
   SALVAR CHECKLIST
   Regras de gravação na aba do veículo:
   - km_atual: só sobe (nunca grava um KM menor que o da planilha)
   - km_proxima_troca_oleo / km_proximo_rodizio: só quando o usuário digitou um novo (sempre maior que o KM atual)
   - troca de pneu da moto: grava data e KM quando o usuário marcou que trocou
   - motorista: preenche só se a célula estiver vazia
   - fotos: 1 vez por mês (mes_foto)
   ========================================================= */
function salvarChecklist(d) {
  var tipo = d.tipo === "CARRO" ? "CARRO" : "MOTO";
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var ss = planilha(), placa = limparPlaca(d.placa);
    var resp = abaResposta(ss, tipo);
    var cabResp = resp.getRange(1, 1, 1, resp.getLastColumn()).getValues()[0];
    var iId = idxCab(cabResp, "ID Transação");

    // Já recebido (o celular reenviou depois de cair a internet)? Não duplica.
    if (d.id_transacao && iId >= 0 && resp.getLastRow() > 1) {
      var n = Math.min(80, resp.getLastRow() - 1);
      var ids = resp.getRange(resp.getLastRow() - n + 1, iId + 1, n, 1).getValues();
      for (var u = 0; u < ids.length; u++) if (String(ids[u][0]) === String(d.id_transacao)) return { sucesso: true, msg: "Já processado" };
    }

    var aba = ss.getSheetByName(ABA_TIPO[tipo]); if (!aba) return { erro: "Aba " + ABA_TIPO[tipo] + " não encontrada" };
    var C = colunas(tipo, aba), val = aba.getDataRange().getValues(), linha = 0;
    for (var i = 1; i < val.length; i++) if (limparPlaca(cv(val[i], C.placa)) === placa) { linha = i + 1; break; }
    if (!linha) return { erro: "Placa " + placa + " não encontrada na aba " + ABA_TIPO[tipo] };
    var reg = val[linha - 1];

    var kmPlanilha = num(cv(reg, C.km_atual)), kmNovo = num(d.km_atual);
    if (!kmNovo) return { erro: "KM atual não informado" };
    var kmMenor = kmPlanilha && kmNovo < kmPlanilha;
    if (!kmMenor) aba.getRange(linha, C.km_atual).setValue(kmNovo);
    var kmRef = Math.max(kmNovo, kmPlanilha);

    var kmOleo = num(cv(reg, C.km_oleo));
    if (d.oleo && d.oleo.acao === "novo" && num(d.oleo.km) > kmNovo) { kmOleo = num(d.oleo.km); aba.getRange(linha, C.km_oleo).setValue(kmOleo); }
    var kmRod = tipo === "CARRO" ? num(cv(reg, C.km_rodizio)) : 0;
    if (tipo === "CARRO" && d.rodizio && d.rodizio.acao === "novo" && num(d.rodizio.km) > kmNovo) { kmRod = num(d.rodizio.km); aba.getRange(linha, C.km_rodizio).setValue(kmRod); }

    if (tipo === "MOTO" && d.pneus) {
      [["dianteiro", C.km_pneu_d, C.dt_pneu_d], ["traseiro", C.km_pneu_t, C.dt_pneu_t]].forEach(function(x) {
        var p = d.pneus[x[0]]; if (!p || !p.troca) return;
        if (num(p.troca.km)) aba.getRange(linha, x[1]).setValue(num(p.troca.km));
        if (p.troca.data) { var q = String(p.troca.data).split("-"); aba.getRange(linha, x[2]).setValue(new Date(+q[0], +q[1] - 1, +q[2])); }
      });
    }
    if (d.motorista && !String(cv(reg, C.motorista) || "").trim()) aba.getRange(linha, C.motorista).setValue(d.motorista);

    var mesAtual = Utilities.formatDate(new Date(), "America/Sao_Paulo", "yyyy-MM"), linkLat = "", linkTras = "";
    if (d.foto_lateral_b64 || d.foto_traseira_b64) {
      var pFotos = pastaDoMes(pastaDoVeiculo(aba, linha, C.pasta_fotos, "fotos", placa));
      if (d.foto_lateral_b64) linkLat = salvarImagem(d.foto_lateral_b64, placa + "_Lateral_" + mesAtual + ".jpg", pFotos);
      if (d.foto_traseira_b64) linkTras = salvarImagem(d.foto_traseira_b64, placa + "_Traseira_" + mesAtual + ".jpg", pFotos);
      if (linkLat) aba.getRange(linha, C.foto_lateral).setValue(linkLat);
      if (linkTras) aba.getRange(linha, C.foto_traseira).setValue(linkTras);
      aba.getRange(linha, C.mes_foto).setValue("'" + mesAtual);
    }

    var agora = new Date();
    var info = { tipo: tipo, placa: placa, modelo: String(cv(reg, C.modelo) || d.modelo || ""), motorista: d.motorista || "", usuario: d.usuario,
                 kmAnterior: kmPlanilha, kmNovo: kmNovo, kmMenor: kmMenor, kmRef: kmRef, kmOleo: kmOleo, kmRod: kmRod, data: agora };
    var linkPdf = "";
    try { linkPdf = gerarPdfChecklist(d, info, pastaDoMes(pastaDoVeiculo(aba, linha, C.pasta_checklist, "checklist", placa))); }
    catch (ePdf) { linkPdf = "Erro ao gerar PDF: " + ePdf.message; }

    var sitOleo = situacaoKm(kmOleo, kmRef, ALERTA_OLEO_KM[tipo], d.oleo);
    var linhaResp = [agora, placa, info.modelo, info.motorista, kmPlanilha || "", (kmMenor ? kmNovo + " (menor que o da base: não atualizado)" : kmNovo), d.itens || "", kmOleo || "", sitOleo];
    if (tipo === "MOTO") {
      var pd = (d.pneus || {}).dianteiro || {}, pt = (d.pneus || {}).traseiro || {};
      linhaResp.push(pd.estado || "", textoVidaPneu(pd), pt.estado || "", textoVidaPneu(pt));
    } else {
      var pc = d.pneus || {};
      linhaResp.push(pc.dm || "", pc.dp || "", pc.tm || "", pc.tp || "", kmRod || "", situacaoKm(kmRod, kmRef, ALERTA_RODIZIO_KM, d.rodizio));
    }
    linhaResp.push(d.obs || "", linkLat || "Já enviada no mês", linkTras || "Já enviada no mês", linkPdf, d.usuario, d.id_transacao || "");
    resp.appendRow(linhaResp);
    resp.getRange(resp.getLastRow(), 1).setNumberFormat("dd/MM/yyyy HH:mm");
    SpreadsheetApp.flush();
    return { sucesso: true, link_pdf: linkPdf, mes_foto: (linkLat || linkTras) ? mesAtual : "" };
  } finally { lock.releaseLock(); }
}

function situacaoKm(kmPrazo, kmAtual, alerta, escolha) {
  if (escolha && escolha.acao === "nao_se_aplica") return "Não se aplica (veículo elétrico)";
  if (!kmPrazo) return "Sem KM cadastrado";
  var falta = kmPrazo - kmAtual, txt;
  if (falta === 0) txt = "VENCIDO (chegou no KM)";
  else if (falta < 0) txt = "VENCIDO há " + milhar(falta) + " km";
  else if (falta <= alerta) txt = "Atenção: faltam " + milhar(falta) + " km";
  else txt = "OK: faltam " + milhar(falta) + " km";
  var a = escolha && escolha.acao;
  if (a === "novo") txt += " (novo KM informado)";
  else if (a === "vencido") txt += " (vencido confirmado pelo usuário)";
  else if (a === "confirmado") txt += " (confirmado pelo usuário)";
  return txt;
}
function textoVidaPneu(p) {
  if (!p) return "";
  if (p.troca) return "Trocado agora: KM " + milhar(num(p.troca.km)) + (p.troca.data ? " em " + p.troca.data.split("-").reverse().join("/") : "");
  if (p.vida_pct == null) return "Sem KM da última troca";
  return milhar(p.km_rodado) + " km rodados desde a troca (" + p.vida_pct + "% da vida estimada)" + (p.sugestao && p.sugestao !== p.estado ? " · sistema sugeria: " + p.sugestao : "");
}
