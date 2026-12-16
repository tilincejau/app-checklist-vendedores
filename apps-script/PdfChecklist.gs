/* =========================================================
   PDF DO CHECKLIST (CARROS E MOTOS) - cabe em 1 página
   Semáforo em texto colorido (o PDF do Google não imprime fundos)
   ========================================================= */
function gerarPdfChecklist(d, info, pasta) {
  var COR = { verde: "#15803d", amarelo: "#ca8a04", vermelho: "#b91c1c", cinza: "#6b7280" };
  function luz(cor, txt) { return '<span style="color:' + COR[cor] + '; font-weight:bold;">&#9679; ' + esc(txt) + '</span>'; }
  function semaforoKm(prazo, alerta, escolha) {
    if (escolha && escolha.acao === "nao_se_aplica") return luz("verde", "Não se aplica (veículo elétrico)");
    if (!prazo) return luz("cinza", "Sem KM cadastrado");
    var falta = prazo - info.kmRef, extra = "";
    if (escolha && escolha.acao === "novo") extra = " · novo KM informado";
    if (escolha && escolha.acao === "vencido") extra = " · vencido confirmado";
    if (escolha && escolha.acao === "confirmado") extra = " · confirmado";
    if (falta === 0) return luz("vermelho", "VENCIDO · chegou no KM" + extra);
    if (falta < 0) return luz("vermelho", "VENCIDO · passou " + milhar(falta) + " km" + extra);
    if (falta <= alerta) return luz("amarelo", "Atenção · faltam " + milhar(falta) + " km" + extra);
    return luz("verde", "No prazo · faltam " + milhar(falta) + " km" + extra);
  }
  function corEstado(e) { e = String(e || ""); return /CARECA|MÁ|MÁS|MA COND/i.test(e) ? "vermelho" : (/NOVO/i.test(e) ? "verde" : (e ? "verde" : "cinza")); }
  function celPneu(nome, estado, detalhe) {
    return '<td class="pn"><b>' + esc(nome) + '</b><br>' + luz(corEstado(estado), estado || "Não informado") + (detalhe ? '<br><small>' + esc(detalhe) + '</small>' : '') + '</td>';
  }

  var ehMoto = info.tipo === "MOTO";
  var dataTxt = Utilities.formatDate(info.data, "America/Sao_Paulo", "dd/MM/yyyy HH:mm");
  var itens = String(d.itens || "");
  var itensOk = itens.indexOf(ITENS_OK[info.tipo]) >= 0;
  var kmTxt = milhar(info.kmNovo) + (info.kmMenor ? ' <span style="color:#b91c1c">(menor que o último: ' + milhar(info.kmAnterior) + ')</span>' : '');

  var pneusHtml;
  if (ehMoto) {
    var pd = (d.pneus || {}).dianteiro || {}, pt = (d.pneus || {}).traseiro || {};
    pneusHtml = '<table><tr>' + celPneu("DIANTEIRO", pd.estado, textoVidaPneu(pd)) + celPneu("TRASEIRO", pt.estado, textoVidaPneu(pt)) + '</tr></table>';
  } else {
    var pc = d.pneus || {};
    pneusHtml = '<table><tr>' + celPneu("DIANT. MOTORISTA", pc.dm) + celPneu("DIANT. PASSAGEIRO", pc.dp) + '</tr><tr>' + celPneu("TRAS. MOTORISTA", pc.tm) + celPneu("TRAS. PASSAGEIRO", pc.tp) + '</tr></table>' +
      '<table><tr><th class="lb">Próximo rodízio:</th><td>' + (info.kmRod ? milhar(info.kmRod) + " km<br>" : "") + semaforoKm(info.kmRod, ALERTA_RODIZIO_KM, d.rodizio) + '</td></tr></table>';
  }

  var fotos = "";
  if (d.foto_lateral_b64 || d.foto_traseira_b64) {
    fotos = '<div class="secao"><div class="tit">FOTOS DO MÊS</div><table class="fotos"><tr>' +
      '<td>' + (d.foto_lateral_b64 ? '<img src="' + d.foto_lateral_b64 + '"><br>Lateral' : '-') + '</td>' +
      '<td>' + (d.foto_traseira_b64 ? '<img src="' + d.foto_traseira_b64 + '"><br>Traseira' : '-') + '</td></tr></table></div>';
  }

  var html = '<html><head><style>' +
    'body{font-family:Arial,sans-serif;font-size:11px;color:#333;margin:0;padding:8px}' +
    '.cab{text-align:center;border-bottom:3px solid #1a4d2e;padding-bottom:6px;margin-bottom:10px}.cab img{width:70px}.cab h2{color:#555;margin:2px 0 0;font-size:14px}' +
    '.secao{border:1px solid #1a4d2e;border-radius:4px;padding:8px;margin-bottom:8px;background:#fafafa;page-break-inside:avoid}' +
    '.tit{background:#1a4d2e;color:#fff;padding:4px 8px;font-size:11px;font-weight:bold;margin:-8px -8px 8px -8px}' +
    'table{width:100%;border-collapse:collapse;background:#fff;table-layout:fixed;margin-bottom:4px}th,td{border:1px solid #ddd;padding:5px;font-size:10.5px;word-wrap:break-word;vertical-align:top}' +
    '.lb{background:#eee;font-weight:bold;text-align:left;width:22%}.pn{text-align:center}.ok{color:#007328;font-weight:bold}.err{color:#cc0000;font-weight:bold}' +
    '.fotos td{text-align:center;border:none}.fotos img{max-width:100%;max-height:210px;border:1px solid #ccc;border-radius:4px}' +
    '</style></head><body>' +
    '<div class="cab"><img src="' + LOGO_URL + '"><h2>' + (ehMoto ? "CHECKLIST DE MOTO" : "CHECKLIST DE CARRO") + '</h2></div>' +
    '<div class="secao"><div class="tit">DADOS DO VEÍCULO</div><table>' +
      '<tr><th class="lb">Placa:</th><td><b>' + esc(info.placa) + '</b></td><th class="lb">Modelo:</th><td>' + esc(info.modelo) + '</td></tr>' +
      '<tr><th class="lb">Data:</th><td>' + dataTxt + '</td><th class="lb">Motorista:</th><td>' + esc(info.motorista) + '</td></tr>' +
      '<tr><th class="lb">KM Atual:</th><td><b>' + kmTxt + '</b></td><th class="lb">KM Anterior:</th><td>' + (info.kmAnterior ? milhar(info.kmAnterior) : "-") + '</td></tr>' +
      '<tr><th class="lb">Próx. troca de óleo:</th><td colspan="3">' + (info.kmOleo ? milhar(info.kmOleo) + " km · " : "") + semaforoKm(info.kmOleo, ALERTA_OLEO_KM[info.tipo], d.oleo) + '</td></tr>' +
      '<tr><th class="lb">Feito por (login):</th><td colspan="3">' + esc(info.usuario) + '</td></tr>' +
    '</table></div>' +
    '<div class="secao"><div class="tit">ITENS QUE NÃO ESTÃO PRESENTES / FUNCIONANDO</div><p class="' + (itensOk ? "ok" : "err") + '" style="margin:0;padding:6px;background:#fff;border:1px solid #ddd">' + esc(itens || "Não informado") + '</p></div>' +
    '<div class="secao"><div class="tit">PNEUS</div>' + pneusHtml + '</div>' +
    '<div class="secao"><div class="tit">OBSERVAÇÃO GERAL</div><p style="margin:0;padding:6px;background:#fff;border:1px solid #ddd;min-height:24px">' + esc(d.obs || "Nenhuma observação.") + '</p></div>' +
    fotos + '</body></html>';

  var blob = Utilities.newBlob(html, MimeType.HTML).getAs(MimeType.PDF);
  blob.setName("Checklist_" + info.placa + "_" + Utilities.formatDate(info.data, "America/Sao_Paulo", "dd-MM-yyyy_HH'h'mm") + ".pdf");
  var f = pasta.createFile(blob);
  f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return f.getUrl();
}
