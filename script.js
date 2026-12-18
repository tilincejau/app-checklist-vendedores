/* =========================================================
   LINCE CARROS E MOTOS - FRONT-END
   Mesmo esquema do app de caminhões: login por código de acesso,
   fila offline (IndexedDB) e envio em 2º plano.
   As chaves de armazenamento são PRÓPRIAS deste app (lince_cm_...),
   para não misturar com o app de caminhões se os dois ficarem no mesmo site.
   ========================================================= */

const API_URL = "https://script.google.com/macros/s/AKfycbzChL2PQqY5NOvqMt4tzPb1O53UpCJ7NszvfOSg6s8tAqQYFQg3Q3CZKJ3ciqJpHFFB/exec"; // termina em /exec
const APP_VERSAO = "1.0";
const APP_BUILD = "cm-v16";

// ---------- REGRAS (ajuste aqui) ----------
const ALERTA_OLEO_KM = { MOTO: 300, CARRO: 1000 };    // amarelo quando faltar até X km para a troca de óleo
const ALERTA_RODIZIO_KM = 1000;                        // amarelo quando faltar até X km para o rodízio (carros)
const SUGESTAO_OLEO_KM = { MOTO: 1000, CARRO: 10000 }; // botão "KM atual + X" ao digitar a próxima troca
const SUGESTAO_RODIZIO_KM = 10000;
const VIDA_PNEU_MOTO_KM = { dianteiro: 18000, traseiro: 12000 }; // vida estimada de cada pneu da moto
const VIDA_PNEU_CARRO_KM = 40000;                      // vida estimada de cada pneu do carro
const SALTO_KM_MAX = { MOTO: 3000, CARRO: 5000 };      // KM subiu mais que isso desde o último: pede confirmação
const LIMITE_LITROS = { MOTO: 20, CARRO: 70 };         // abastecimento acima disso: pede confirmação (tanque)
const PRECO_LITRO_MIN = 2.5, PRECO_LITRO_MAX = 10;     // preço por litro aceito (fora disso não deixa salvar)
const COMBUSTIVEIS = [ { v: 'GASOLINA', t: 'Gasolina' }, { v: 'ÁLCOOL', t: 'Álcool' } ];
const ELETRICO = /\bEV\b|EL[EÉ]TRIC/i;                 // modelo com EV/ELÉTRICO: não tem troca de óleo
function ehEletrico(v) { return ELETRICO.test(String((v && v.modelo) || '')); }

const ITENS = {
    MOTO: { ok: "TODOS OS ITENS ESTÃO NA MOTO", lista: ["2 ANTENAS CORTA PIPA", "2 RETROVISORES", "BUZINA", "LUZ DIANTEIRA", "LUZ DE FREIO", "PROTETOR DE PERNA", "SETAS LIGADAS PARA DIREITA E ESQUERDA"] },
    CARRO: { ok: "TODOS OS ITENS ESTÃO NO CARRO", lista: ["LUZ DE FREIO", "LUZ DE ALERTA E SETAS", "BUZINA", "LUZ DE RÉ", "STEP", "FREIO DE MÃO", "CINTO DE SEGURANÇA", "PNEUS CALIBRADOS"] }
};
const ESTADOS_PNEU = [
    { v: "NOVO", t: "Novo", c: "v-novo" },
    { v: "USADO - BOAS CONDIÇÕES", t: "Usado em boas condições", c: "v-boas" },
    { v: "USADO - MÁS CONDIÇÕES (CARECA)", t: "Usado em más condições (careca)", c: "v-mas" }
];
const PNEUS_CARRO = [ { id: "dm", n: "Pneu Dianteiro Motorista" }, { id: "dp", n: "Pneu Dianteiro Passageiro" }, { id: "tm", n: "Pneu Traseiro Motorista" }, { id: "tp", n: "Pneu Traseiro Passageiro" } ];
const PNEUS_MOTO = [ { id: "dianteiro", n: "Pneu Dianteiro" }, { id: "traseiro", n: "Pneu Traseiro" } ];
function posicoesPneu(tipo) { return (tipo || F.tipo) === 'MOTO' ? PNEUS_MOTO : PNEUS_CARRO; }
function vidaEstimadaPneu(pos) { return F.tipo === 'MOTO' ? VIDA_PNEU_MOTO_KM[pos] : VIDA_PNEU_CARRO_KM; }
// Onde está a última troca de cada pneu: moto em pneu_d / pneu_t; carro em pneus_troca.dm, .dp, .tm, .tp
function baseTrocaPneu(v, pos) { return (v.tipo === 'MOTO' ? v[pos === 'dianteiro' ? 'pneu_d' : 'pneu_t'] : (v.pneus_troca || {})[pos]) || {}; }
function gravarTrocaPneuLocal(v, pos, t) { if (v.tipo === 'MOTO') v[pos === 'dianteiro' ? 'pneu_d' : 'pneu_t'] = t; else { v.pneus_troca = v.pneus_troca || {}; v.pneus_troca[pos] = t; } }

const CHAVE_USER = 'lince_cm_user', CHAVE_BD = 'lince_cm_bd', CHAVE_VERSAO = 'lince_cm_versao', FILA_LS = 'lince_cm_fila', NOME_IDB = 'lince_cm_app';

window.frota = {}; window.listaMotoristas = []; window.historicoChecklist = []; window.histAbast = []; window.planos = {}; window.usuarioLogado = "";
window.moduloAtual = 'Checklist'; // tela de placas: 'Checklist' ou 'Abastecimento'
let isSyncing = false;

/* =========================================================
   UTILITÁRIOS
   ========================================================= */
function escHtml(t) { return String(t == null ? "" : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function numKm(v) { let n = parseFloat(String(v == null ? "" : v).replace(/[^\d.,-]/g, '').replace(',', '.')); return isNaN(n) ? 0 : n; }
function fmtKm(n) { return Math.round(n).toLocaleString('pt-BR'); }
function chaveMesDe(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function hojeISO() { let n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
function dataBR(iso) { let p = String(iso || "").slice(0, 10).split('-'); return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : ""; }
function nomeMotorista(m) { let s = String(m || ""); return s.includes(' - ') ? s.split(' - ').slice(1).join(' - ') : s; }
function inicioDaSemana() { let a = new Date(); let i = new Date(a.getFullYear(), a.getMonth(), a.getDate() - a.getDay()); i.setHours(0, 0, 0, 0); return i; }
function lerData(s) {
    s = String(s || "");
    if (s.includes('/')) { let p = s.split(' ')[0].split('/'); return new Date(p[2], p[1] - 1, p[0]); }
    let d = new Date(s); return isNaN(d) ? null : d;
}
function feitoNaSemana(placa) { let ini = inicioDaSemana(); return window.historicoChecklist.some(h => String(h.placa).toUpperCase() === placa && (lerData(h.data) || 0) >= ini); }
function emBreve() { mostrarToast("<i class='ph ph-clock'></i> Este módulo vem na próxima etapa", "#1e40af"); }

function mostrarToast(msg, cor = "#1f2937") {
    let t = document.getElementById("toast-lince");
    if (!t) { t = document.createElement("div"); t.id = "toast-lince"; document.body.appendChild(t); }
    t.style.cssText = `visibility: visible; min-width: 250px; background-color: ${cor}; color: #fff; text-align: center; border-radius: 30px; padding: 14px; position: fixed; z-index: 10000; left: 50%; bottom: 80px; transform: translateX(-50%); font-size: 14px; font-weight: 600; box-shadow: 0px 8px 20px rgba(0,0,0,0.3); transition: opacity 0.3s; opacity: 1;`;
    t.innerHTML = msg;
    clearTimeout(t._timer); t._timer = setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.style.visibility = 'hidden', 300); }, 3000);
}

// Situação de um prazo em KM (óleo / rodízio)
function situacaoPrazo(kmPrazo, kmAtual, alerta) {
    if (!kmPrazo) return { cor: "cinza", txt: "Sem KM cadastrado", falta: null };
    let f = kmPrazo - kmAtual;
    if (f === 0) return { cor: "verm", txt: "VENCIDO (chegou no KM)", falta: 0 };
    if (f < 0) return { cor: "verm", txt: `VENCIDO há ${fmtKm(-f)} km`, falta: f };
    if (f <= alerta) return { cor: "amar", txt: `Faltam ${fmtKm(f)} km`, falta: f };
    return { cor: "verde", txt: `Faltam ${fmtKm(f)} km`, falta: f };
}

/* =========================================================
   CACHE LOCAL E FILA OFFLINE (IndexedDB)
   ========================================================= */
function salvarCacheLocal() {
    try { localStorage.setItem(CHAVE_BD, JSON.stringify({ sucesso: true, frota: window.frota, motoristas: window.listaMotoristas, historico: window.historicoChecklist, hist_abast: window.histAbast, documentos: window.documentos, planos: window.planos, versao_backend: window.versaoServidor || "" })); }
    catch (e) { console.warn("Cache local não salvo:", e); }
}

window.filaCache = [];
let dbFilaPromise = null, filaUsandoLocalStorage = false;
function abrirDBFila() {
    if (dbFilaPromise) return dbFilaPromise;
    dbFilaPromise = new Promise((resolve, reject) => {
        if (!('indexedDB' in window)) { reject(new Error('IndexedDB indisponível')); return; }
        let req = indexedDB.open(NOME_IDB, 1);
        req.onupgradeneeded = () => { let db = req.result; if (!db.objectStoreNames.contains('fila')) db.createObjectStore('fila', { keyPath: '_localId' }); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error('IndexedDB bloqueado'));
    });
    dbFilaPromise.catch(() => { dbFilaPromise = null; });
    return dbFilaPromise;
}
function txFila(modo, acao) {
    return abrirDBFila().then(db => new Promise((resolve, reject) => {
        let tx = db.transaction('fila', modo), st = tx.objectStore('fila'), resultado;
        let r = acao(st); if (r) r.onsuccess = () => { resultado = r.result; };
        tx.oncomplete = () => resolve(resultado);
        tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('Gravação cancelada'));
    }));
}
function lerFilaLS() { try { return JSON.parse(localStorage.getItem(FILA_LS)) || []; } catch (e) { return []; } }
const ordenarFila = arr => arr.sort((a, b) => (a._ordem || 0) - (b._ordem || 0));
async function carregarFila() {
    if (filaUsandoLocalStorage) { window.filaCache = ordenarFila(lerFilaLS()); return window.filaCache; }
    try { window.filaCache = ordenarFila(await txFila('readonly', st => st.getAll()) || []); }
    catch (e) { filaUsandoLocalStorage = true; window.filaCache = ordenarFila(lerFilaLS()); }
    return window.filaCache;
}
async function iniciarFila() {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    await carregarFila(); atualizarBotaoSyncManual();
}
// true só quando o envio está gravado com segurança no aparelho
async function adicionarNaFila(payload) {
    payload._localId = Date.now() + Math.random().toString(36).substr(2, 5);
    payload._ordem = Date.now() + Math.random();
    if (!payload.id_transacao) payload.id_transacao = payload._localId;
    let gravou = false;
    if (!filaUsandoLocalStorage) { try { await txFila('readwrite', st => st.put(payload)); gravou = true; } catch (e) { console.error(e); } }
    if (!gravou) { try { let f = lerFilaLS(); f.push(payload); localStorage.setItem(FILA_LS, JSON.stringify(f)); gravou = true; filaUsandoLocalStorage = true; } catch (e) { console.error(e); } }
    if (!gravou) {
        Swal.fire({ icon: "error", title: "NÃO FOI SALVO!", html: "O celular está sem espaço para guardar este checklist.<br><br><b>Não feche esta tela.</b> Conecte-se à internet ou libere espaço e tente de novo.", confirmButtonColor: "#1a4d2e" });
        return false;
    }
    await carregarFila(); atualizarBotaoSyncManual(); sincronizarSegundoPlano(false);
    return true;
}
async function removerDaFila(localId) {
    if (filaUsandoLocalStorage) localStorage.setItem(FILA_LS, JSON.stringify(lerFilaLS().filter(i => i._localId !== localId)));
    else await txFila('readwrite', st => st.delete(localId));
    await carregarFila();
}
// fotos/PDF do checklist contam junto com as respostas (1 checklist = 1 pendência)
function qtdPendencias() { let f = window.filaCache, ids = new Set(f.map(i => i.id_transacao)); return f.filter(i => !(i.acao === 'anexar_checklist' && ids.has(i.id_ref))).length; }

/* =========================================================
   SESSÃO E COMUNICAÇÃO
   ========================================================= */
function lerSessao() { try { return JSON.parse(localStorage.getItem(CHAVE_USER)) || null; } catch (e) { return null; } }
function tokenAtual() { let s = lerSessao(); return s && s.t ? s.t : ""; }
let avisouSessaoExpirada = false;

async function chamarAPI(payload) {
    let corpo = Object.assign({}, payload); delete corpo._localId; delete corpo._ordem;
    if (corpo.acao !== 'login') corpo.token = tokenAtual();
    let resp = await fetch(API_URL, { method: 'POST', body: JSON.stringify(corpo), headers: { "Content-Type": "text/plain;charset=utf-8" } });
    let json = await resp.json();
    if (json && json.sessao_invalida) tratarSessaoInvalida();
    return json;
}
function tratarSessaoInvalida() {
    let s = lerSessao(); if (s) { delete s.t; localStorage.setItem(CHAVE_USER, JSON.stringify(s)); }
    atualizarStatusConexao();
    if (avisouSessaoExpirada) return; avisouSessaoExpirada = true;
    let pend = qtdPendencias();
    Swal.fire({ icon: "warning", title: "Entre novamente", html: "Seu acesso expirou." + (pend ? `<br><br>Os <b>${pend} checklist(s)</b> continuam guardados no celular e serão enviados assim que você entrar.` : ""), showCancelButton: true, confirmButtonText: "Entrar agora", cancelButtonText: "Depois", confirmButtonColor: "#1a4d2e" })
        .then(r => { if (r.isConfirmed) irParaLogin(); });
}
function irParaLogin() {
    let s = lerSessao(); esconderTodasTelas();
    document.getElementById('campo-usuario').value = (s && s.u) || window.usuarioLogado || '';
    document.getElementById('campo-senha').value = '';
    document.getElementById('tela-login').style.display = 'flex';
}

function atualizarBotaoSyncManual() {
    let pend = qtdPendencias(), btn = document.getElementById('btn-sync-manual');
    if (btn && !btn.disabled) {
        if (pend > 0) { btn.innerHTML = `<i class="ph ph-warning-circle"></i> Enviando ${pend} pendência(s)...`; btn.style.color = "#d97706"; btn.style.borderColor = "#d97706"; btn.style.backgroundColor = "#fffbeb"; }
        else { btn.innerHTML = `<i class="ph ph-arrows-clockwise"></i> Sincronizar Dados`; btn.style.color = "var(--primary-color)"; btn.style.borderColor = "var(--primary-color)"; btn.style.backgroundColor = "transparent"; }
    }
    atualizarStatusConexao();
}
function atualizarStatusConexao() {
    let pend = qtdPendencias(), semSessao = lerSessao() && !tokenAtual();
    let classe = !navigator.onLine || semSessao ? "offline" : (pend > 0 ? "pendente" : "online");
    let txt = !navigator.onLine ? ("Offline" + (pend > 0 ? " · " + pend : "")) : (semSessao ? "Entrar de novo" : (pend > 0 ? pend + (pend > 1 ? " pendentes" : " pendente") : "Online"));
    document.querySelectorAll('.status-conexao').forEach(el => { el.className = "status-conexao " + classe; el.textContent = txt; });
}

async function sincronizarSegundoPlano(manual = false) {
    if (!navigator.onLine) { if (manual) mostrarToast("<i class='ph ph-wifi-x'></i> Sem conexão à internet", "#dc2626"); return; }
    if (isSyncing) { if (manual) mostrarToast("<i class='ph ph-spinner ph-spin'></i> Sincronização em andamento...", "#d97706"); return; }
    if (!tokenAtual()) { if (manual) { avisouSessaoExpirada = false; tratarSessaoInvalida(); } return; }
    isSyncing = true;
    let fila = [...(await carregarFila())], processouAlgo = false;
    if (fila.length === 0) {
        isSyncing = false;
        if (manual) { mostrarToast("<i class='ph ph-check-circle'></i> Tudo já está atualizado!", "#059669"); recarregarDadosSilenciosamente(true); }
        atualizarBotaoSyncManual(); return;
    }
    if (manual) mostrarToast(`<i class='ph ph-arrows-clockwise'></i> Enviando ${fila.length} checklist(s)...`, "#d97706");
    for (let item of fila) {
        try {
            let res;
            try { res = await chamarAPI(item); }
            catch (e) { if (e instanceof SyntaxError) { if (manual) Swal.fire("Erro no servidor", "O Google não retornou uma resposta válida. Tentaremos de novo mais tarde.", "error"); break; } throw e; }
            if (res.sessao_invalida) break;
            if (res.erro) { console.error("Erro do servidor:", res.erro); if (manual) Swal.fire("Erro na Planilha", escHtml(res.erro), "error"); continue; } // NÃO apaga: tenta de novo depois
            if (res.sucesso) {
                await removerDaFila(item._localId); processouAlgo = true; atualizarBotaoSyncManual();
                let v = window.frota[item.placa]; if (v && res.mes_foto) v.mes_foto = res.mes_foto;
            }
        } catch (e) {
            console.error("Erro de comunicação:", e);
            if (manual) Swal.fire("Erro de Conexão", "Sinal instável. Os checklists estão seguros no celular e serão enviados depois.", "warning");
            break;
        }
    }
    await carregarFila(); atualizarBotaoSyncManual();
    if (processouAlgo) {
        if (qtdPendencias() === 0) mostrarToast("<i class='ph ph-check-circle'></i> Tudo enviado!", "#059669");
        else mostrarToast(`<i class='ph ph-warning'></i> Restam ${qtdPendencias()} aguardando rede`, "#dc2626");
        recarregarDadosSilenciosamente();
    }
    isSyncing = false;
    if (navigator.onLine && tokenAtual() && window.filaCache.some(i => !fila.some(f => f._localId === i._localId))) sincronizarSegundoPlano(false);
}
async function forcarSincronizacaoManual() {
    let btn = document.getElementById('btn-sync-manual');
    if (btn) { btn.innerHTML = "<i class='ph ph-spinner ph-spin'></i> Sincronizando..."; btn.disabled = true; }
    try { await sincronizarSegundoPlano(true); } finally { if (btn) btn.disabled = false; atualizarBotaoSyncManual(); }
}
setInterval(() => sincronizarSegundoPlano(false), 30000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === 'visible') sincronizarSegundoPlano(false); });
window.addEventListener("online", () => { atualizarStatusConexao(); sincronizarSegundoPlano(false); });
window.addEventListener("offline", atualizarStatusConexao);

function atualizarVariaveisGlobais(res) {
    window.frota = res.frota || window.frota;
    window.listaMotoristas = res.motoristas || [];
    window.historicoChecklist = res.historico || [];
    window.histAbast = res.hist_abast || [];
    window.documentos = res.documentos || window.documentos || {};
    window.planos = res.planos || window.planos || {};
    window.versaoServidor = res.versao_backend || window.versaoServidor || '';
    mostrarVersoes();
    renderizarMeusVeiculos();
    if (document.getElementById('tela-placas').style.display === 'flex') renderizarPlacas();
}
let dadosAguardandoTela = null;
async function recarregarDadosSilenciosamente(forcar = false) {
    if (!tokenAtual()) return;
    try {
        let res = await chamarAPI({ acao: 'buscar_inicial', forcar: forcar === true });
        if (qtdPendencias() > 0) return; // ainda há checklist a enviar: os dados locais estão mais novos
        if (res.sucesso) {
            try { localStorage.setItem(CHAVE_BD, JSON.stringify(res)); } catch (e) {}
            if (['tela-checklist', 'tela-abastecimento'].some(id => document.getElementById(id).style.display === 'flex')) { dadosAguardandoTela = res; return; } // não apaga o formulário aberto
            atualizarVariaveisGlobais(res);
        }
    } catch (e) {}
}
function aplicarDadosAguardando() { let d = dadosAguardandoTela; dadosAguardandoTela = null; if (d && qtdPendencias() === 0) atualizarVariaveisGlobais(d); }
function mostrarVersoes() { let el = document.getElementById('versao-app'); if (el) el.textContent = `App ${APP_VERSAO} (${APP_BUILD})` + (window.versaoServidor ? ` · Servidor ${window.versaoServidor}` : ''); }

window.onload = function() {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.error("Service Worker:", e));
    if (localStorage.getItem(CHAVE_VERSAO) !== APP_VERSAO) { localStorage.removeItem(CHAVE_BD); localStorage.setItem(CHAVE_VERSAO, APP_VERSAO); }
    let bd = localStorage.getItem(CHAVE_BD);
    if (bd) { try { atualizarVariaveisGlobais(JSON.parse(bd)); } catch (e) {} }
    let s = lerSessao();
    if (s && s.u) { window.usuarioLogado = s.u; esconderTodasTelas(); document.getElementById('tela-menu').style.display = 'flex'; renderizarMeusVeiculos(); }
    mostrarVersoes();
    ['input', 'change'].forEach(ev => document.getElementById('form-checklist').addEventListener(ev, () => { if (F) F.alterado = true; }));
    iniciarFila().then(() => { atualizarStatusConexao(); if (tokenAtual()) { recarregarDadosSilenciosamente(); sincronizarSegundoPlano(false); } });
};

async function fazerLogin() {
    let u = document.getElementById('campo-usuario').value.trim(), s = document.getElementById('campo-senha').value, msg = document.getElementById('mensagem-erro'), btn = document.getElementById('btn-login');
    if (!u || !s) { msg.innerHTML = "<i class='ph ph-warning'></i> Preencha usuário e senha!"; msg.style.display = 'block'; return; }
    if (!navigator.onLine) { msg.innerHTML = "<i class='ph ph-wifi-x'></i> Para entrar é preciso internet."; msg.style.display = 'block'; return; }
    btn.innerHTML = "<i class='ph ph-spinner ph-spin'></i> Entrando..."; btn.disabled = true; msg.style.display = 'none';
    try {
        let r1 = await chamarAPI({ acao: 'login', usuario: u, senha: s });
        if (r1.sucesso && r1.token) {
            window.usuarioLogado = r1.usuario || u;
            localStorage.setItem(CHAVE_USER, JSON.stringify({ u: window.usuarioLogado, t: r1.token, perfil: r1.perfil || "" }));
            avisouSessaoExpirada = false; document.getElementById('campo-senha').value = '';
            let r2 = await chamarAPI({ acao: 'buscar_inicial' });
            if (r2.sucesso) {
                atualizarVariaveisGlobais(r2); try { localStorage.setItem(CHAVE_BD, JSON.stringify(r2)); } catch (e) {}
                esconderTodasTelas(); document.getElementById('tela-menu').style.display = 'flex'; renderizarMeusVeiculos();
            } else { msg.innerHTML = "<i class='ph ph-x-circle'></i> Erro: " + escHtml(r2.erro); msg.style.display = 'block'; }
            sincronizarSegundoPlano(false);
        } else { msg.innerHTML = "<i class='ph ph-x-circle'></i> " + escHtml(r1.erro || "Usuário ou senha incorretos!"); msg.style.display = 'block'; }
    } catch (e) {
        // SyntaxError = o Google respondeu uma página (login/permissão) em vez dos dados: implantação sem acesso "Qualquer pessoa"
        msg.innerHTML = e instanceof SyntaxError ? "<i class='ph ph-lock'></i> O servidor recusou o acesso. Confira se a implantação do Apps Script está como <b>Qualquer pessoa</b>." : "<i class='ph ph-wifi-x'></i> Erro de comunicação.";
        msg.style.display = 'block'; console.error(e);
    }
    btn.innerHTML = "<i class='ph ph-sign-in'></i> Entrar"; btn.disabled = false; atualizarStatusConexao();
}
function esconderTodasTelas() { ['tela-login', 'tela-menu', 'tela-placas', 'tela-checklist', 'tela-abastecimento', 'tela-gestor', 'tela-ficha', 'tela-documentos', 'tela-problemas'].forEach(id => document.getElementById(id).style.display = 'none'); window.scrollTo(0, 0); }
async function sairDaConta() {
    let pend = qtdPendencias();
    if (pend > 0) {
        let r = await Swal.fire({ icon: "warning", title: "Há envios pendentes", html: `Existem <b>${pend}</b> checklist(s) ainda não enviados.<br><br>Eles continuam guardados neste celular e serão enviados quando alguém entrar novamente.`, showCancelButton: true, confirmButtonText: "Sair mesmo assim", cancelButtonText: "Ficar", confirmButtonColor: "#dc2626" });
        if (!r.isConfirmed) return;
    }
    if (tokenAtual() && navigator.onLine) chamarAPI({ acao: 'logout' }).catch(() => {});
    localStorage.removeItem(CHAVE_USER); window.usuarioLogado = ""; esconderTodasTelas();
    document.getElementById('campo-senha').value = ''; document.getElementById('tela-login').style.display = 'flex'; atualizarStatusConexao();
}
function voltarParaMenu() { aplicarDadosAguardando(); esconderTodasTelas(); document.getElementById('tela-menu').style.display = 'flex'; renderizarMeusVeiculos(); atualizarBotaoSyncManual(); }
function voltarParaPlacas() {
    aplicarDadosAguardando(); esconderTodasTelas();
    let mod = window.moduloAtual, leg = document.getElementById('legenda-placas');
    document.getElementById('subtitulo-placas').innerHTML = mod === 'Abastecimento' ? '<i class="ph ph-gas-pump"></i> Abastecimento' : (mod === 'Ficha' ? '<i class="ph ph-file-text"></i> Ficha Técnica' : '<i class="ph ph-check-square"></i> Checklist');
    if (!leg.dataset.checklist) leg.dataset.checklist = leg.innerHTML;
    leg.innerHTML = leg.dataset.checklist;
    leg.style.display = mod === 'Checklist' ? 'flex' : 'none';
    document.getElementById('tela-placas').style.display = 'flex'; renderizarPlacas();
}
function abrirListaPlacas(modulo) { window.moduloAtual = modulo || 'Checklist'; document.getElementById('busca-placa').value = ''; voltarParaPlacas(); }

/* =========================================================
   ENVIO NA HORA (checklist e abastecimento)
   O navegador não deixa um app impedir o celular de minimizar. Então:
   - mostra uma tela "Enviando" que não fecha sozinha, pedindo para não minimizar
   - mantém a tela acesa enquanto envia (quando o celular permite)
   - avisa se tentarem fechar a aba com algo pendente
   - se minimizarem mesmo assim, o lançamento continua guardado no celular e é
     enviado ao abrir o app de novo (o servidor ignora repetidos pelo ID)
   ========================================================= */
let enviandoAgora = false;
const esperar = ms => new Promise(r => setTimeout(r, ms));
window.addEventListener('beforeunload', e => { if (enviandoAgora || qtdPendencias() > 0) { e.preventDefault(); e.returnValue = ''; } });
// Etapas mostradas na barra (só texto; o tempo real depende do sinal e do Google)
const ETAPAS_ENVIO = {
    checklist: { tau: 5, etapas: [[0, 'Enviando as respostas...'], [55, 'Gravando na planilha...']] },
    abastecimento: { tau: 4, etapas: [[0, 'Enviando o abastecimento...'], [60, 'Gravando na planilha...']] },
    ficha: { tau: 4, etapas: [[0, 'Enviando a alteração...'], [60, 'Gravando na planilha...']] },
    plano: { tau: 4, etapas: [[0, 'Enviando o plano de ação...'], [60, 'Gravando na planilha...']] }
};
const LIMITE_ESPERA_MS = 60000; // passou de 1 minuto: libera a pessoa e continua em segundo plano
async function aguardarEnvio(localId, tipo = 'abastecimento', limiteMs = LIMITE_ESPERA_MS) {
    if (!navigator.onLine || !tokenAtual()) return 'offline';
    let lock = null; try { if (navigator.wakeLock) lock = await navigator.wakeLock.request('screen'); } catch (e) {}
    enviandoAgora = true;
    let cfg = ETAPAS_ENVIO[tipo] || ETAPAS_ENVIO.abastecimento, ini = Date.now(), pct = 0;
    Swal.fire({ title: 'Enviando...', allowOutsideClick: false, allowEscapeKey: false, showConfirmButton: false,
        html: `<div class="envio-barra"><span id="envio-fill"></span></div><div class="envio-info"><span id="envio-etapa">${cfg.etapas[0][1]}</span><b id="envio-pct">0%</b></div>
               <p class="envio-aviso">Não feche nem minimize o app.<br><small id="envio-tempo">Se passar de 1 minuto, continua em segundo plano.</small></p>` });
    // a barra anda pelo tempo (sobe rápido no começo e vai desacelerando até 95%); 100% só quando a planilha confirma
    let pintar = p => { let f = document.getElementById('envio-fill'), t = document.getElementById('envio-pct'), e = document.getElementById('envio-etapa'); if (!f) return;
        f.style.width = p + '%'; t.textContent = Math.round(p) + '%';
        let et = cfg.etapas.filter(x => p >= x[0]).pop(); if (et) e.textContent = et[1];
        let seg = Math.round((Date.now() - ini) / 1000), tm = document.getElementById('envio-tempo');
        if (tm && seg >= 20) tm.textContent = `Sinal lento (${seg}s)… se passar de 1 minuto, continua em segundo plano.`; };
    let relogio = setInterval(() => { let t = (Date.now() - ini) / 1000; pct = Math.max(pct, 95 * (1 - Math.exp(-t / cfg.tau))); pintar(pct); }, 200);
    let passadas = 0, resultado = 'segundo_plano';
    try {
        while (Date.now() - ini < limiteMs) {
            await carregarFila();
            if (!window.filaCache.some(i => i._localId === localId)) { resultado = 'enviado'; break; }
            if (!navigator.onLine || !tokenAtual()) { resultado = 'offline'; break; }
            if (isSyncing) { await esperar(400); continue; }
            if (passadas >= 3) { resultado = 'pendente'; break; } // o servidor recusou 3 vezes: fica na fila
            passadas++; await sincronizarSegundoPlano(false);
        }
    } finally {
        clearInterval(relogio);
        if (resultado === 'enviado') { pintar(100); let e = document.getElementById('envio-etapa'); if (e) e.textContent = 'Pronto!'; await esperar(400); }
        enviandoAgora = false; try { if (lock) lock.release(); } catch (e) {}
    }
    return resultado;
}
async function concluirEnvio(localId, titulo, extraHtml, tipo) {
    let r = await aguardarEnvio(localId, tipo);
    let msg = r === 'enviado' ? (tipo === 'checklist' ? 'Gravado na planilha.<br><small style="color:#6b7280">Fotos e PDF seguem em segundo plano.</small>' : 'Enviado para a planilha.')
        : r === 'offline' ? '<b>Sem internet:</b> ficou guardado no celular e vai sozinho quando o sinal voltar.'
        : r === 'segundo_plano' ? '<b>O sinal está lento:</b> o envio continua em segundo plano.<br>Pode seguir usando o app. O aviso no topo mostra quando terminar; se fechar o app, ele termina quando abrir de novo.'
        : '<b>Ainda não foi confirmado.</b> Ficou guardado no celular e o app continua tentando (veja o aviso no topo).';
    await Swal.fire({ icon: r === 'enviado' ? 'success' : (r === 'segundo_plano' ? 'info' : 'warning'), title: r === 'enviado' ? titulo : titulo.replace('salvo', 'guardado'), html: msg + (extraHtml || ''), confirmButtonColor: '#1a4d2e', allowOutsideClick: false });
    voltarParaPlacas();
}

/* =========================================================
   SEUS VEÍCULOS (login = código do motorista: "216" -> "216 - Elder")
   ========================================================= */
function meusVeiculos() {
    let u = String(window.usuarioLogado || "").trim().toUpperCase(); if (!u) return [];
    return Object.values(window.frota).filter(v => String(v.motorista || "").split('-')[0].trim().toUpperCase() === u).map(v => v.placa).sort();
}
function renderizarMeusVeiculos() {
    atualizarTileGestor(); renderizarAlertas(); renderizarTileProblemas();
    if (document.getElementById('tela-problemas') && document.getElementById('tela-problemas').style.display === 'flex') renderizarProblemas();
    let alvo = document.getElementById('menu-meus-veiculos'); if (!alvo) return;
    alvo.innerHTML = meusVeiculos().map(p => {
        let v = window.frota[p], feito = feitoNaSemana(p), oleo = ehEletrico(v) ? { cor: 'verde', txt: 'elétrico, sem troca' } : situacaoPrazo(v.km_oleo, v.km_atual, ALERTA_OLEO_KM[v.tipo]);
        let ult = v.ultimo && v.ultimo.data ? "Último checklist: " + dataBR(String(v.ultimo.data).slice(0, 10)) : "Nenhum checklist ainda";
        let eletrico = ehEletrico(v), ab = v.ult_abast && v.ult_abast.data ? ' · abasteceu ' + dataBR(String(v.ult_abast.data).slice(0, 10)) : '';
        return `<div class="card-meu${feito ? ' feito' : ''}"><div class="card-meu-linha"><span class="tile-icone"><i class="ph ${v.tipo === 'MOTO' ? 'ph-motorcycle' : 'ph-car'}"></i></span><span class="card-meu-info"><small>${v.tipo === 'MOTO' ? 'Sua moto' : 'Seu carro'}${feito ? ' · <span style="display:inline;color:#15803d">checklist da semana ✓</span>' : ''}</small><b>${escHtml(p)}</b><span><i class="dot ${oleo.cor}" style="display:inline-block; margin-right:4px;"></i>Óleo: ${escHtml(oleo.txt)} · ${ult}${ab}</span></span></div><div class="card-meu-acoes"><button type="button" onclick="window.moduloAtual='Checklist'; selecionarPlaca('${escHtml(p)}')"><i class="ph ph-check-square"></i> Checklist</button>${eletrico ? '' : `<button type="button" onclick="window.moduloAtual='Abastecimento'; selecionarPlaca('${escHtml(p)}')"><i class="ph ph-gas-pump"></i> Abastecer</button>`}</div></div>`;
    }).join('');
}

/* =========================================================
   TELA DE PLACAS
   ========================================================= */
function htmlPlaca(placa) {
    let p = escHtml(placa), v = window.frota[placa] || {}, oleo = ehEletrico(v) ? { cor: 'verde' } : situacaoPrazo(v.km_oleo, v.km_atual, ALERTA_OLEO_KM[v.tipo] || 300);
    let mot = nomeMotorista(v.motorista) || "Sem motorista";
    let abast = window.moduloAtual === 'Abastecimento';
    if (window.moduloAtual === 'Ficha') return `<div class="placa-wrap" data-placa="${p}"><button type="button" class="placa-mercosul${placa.length > 7 ? ' placa-longa' : ''}" onclick="selecionarPlaca('${p}')" aria-label="Placa ${p}"><img class="placa-foto" alt="" src="img/placas/${p}.png" data-tentativas="img/${p}.png" onload="this.parentNode.classList.add('com-imagem')" onerror="proximaImgPlaca(this)"><span class="placa-faixa"><span class="placa-pais">BRASIL</span><span class="placa-bandeira"></span></span><span class="placa-corpo"><span class="placa-br">BR</span><span class="placa-num">${p}</span></span></button></div>`;
    return `<div class="placa-wrap" data-placa="${p}"><button type="button" class="placa-mercosul${placa.length > 7 ? ' placa-longa' : ''}" onclick="selecionarPlaca('${p}')" aria-label="Placa ${p}"><img class="placa-foto" alt="" src="img/placas/${p}.png" data-tentativas="img/${p}.png" onload="this.parentNode.classList.add('com-imagem')" onerror="proximaImgPlaca(this)"><span class="placa-faixa"><span class="placa-pais">BRASIL</span><span class="placa-bandeira"></span></span><span class="placa-corpo"><span class="placa-br">BR</span><span class="placa-num">${p}</span></span></button>${abast ? '' : `<div class="placa-check" id="check-${p}" style="display:${feitoNaSemana(placa) ? 'flex' : 'none'}"><i class="ph-fill ph-check-circle" style="color:#10b981;"></i></div>`}</div>`;
}
// Imagem da placa: img/placas/PLACA.png, depois img/PLACA.png; sem imagem, fica a placa desenhada em CSS
function proximaImgPlaca(img) {
    let resto = (img.dataset.tentativas || "").split('|').filter(Boolean);
    if (!resto.length) { img.remove(); return; }
    img.dataset.tentativas = resto.slice(1).join('|'); img.src = resto[0];
}
function renderizarPlacas() {
    let alvo = document.getElementById('secoes-placas'); if (!alvo) return;
    let busca = (document.getElementById('busca-placa').value || "").trim().toUpperCase().replace(/[^A-Z0-9 ]/g, '');
    let passa = p => { let v = window.frota[p]; if (window.moduloAtual === 'Abastecimento' && ehEletrico(v)) return false; if (!busca) return true; return p.includes(busca.replace(/ /g, '')) || String(v.motorista || "").toUpperCase().includes(busca); };
    let todas = Object.keys(window.frota).filter(passa).sort();
    let meus = meusVeiculos().filter(passa);
    let secoes = [
        { titulo: 'Seu veículo', icone: 'ph-user-circle', placas: meus },
        { titulo: 'Motos', icone: 'ph-motorcycle', placas: todas.filter(p => window.frota[p].tipo === 'MOTO' && !meus.includes(p)) },
        { titulo: 'Carros', icone: 'ph-car', placas: todas.filter(p => window.frota[p].tipo === 'CARRO' && !meus.includes(p)) }
    ].filter(s => s.placas.length);
    if (!Object.keys(window.frota).length) { alvo.innerHTML = `<p class="sem-resultado"><i class="ph ph-spinner ph-spin"></i> Carregando veículos... toque em <b>Online</b> no topo para sincronizar.</p>`; return; }
    alvo.innerHTML = secoes.length ? secoes.map((s, i) => `<h3 class="card-titulo titulo-secao-placa"${i === 0 ? ' style="margin-top:10px !important;"' : ''}><i class="ph ${s.icone}"></i> ${s.titulo} <small style="color:var(--text-muted); font-weight:600;">(${s.placas.length})</small></h3><div class="grid-placas">${s.placas.map(htmlPlaca).join('')}</div>`).join('')
        : `<p class="sem-resultado">Nenhum veículo encontrado para "${escHtml(busca)}".</p>`;
}

/* =========================================================
   CHECKLIST - ESTADO DO FORMULÁRIO
   ========================================================= */
let F = null; // estado do checklist aberto
let b64Lateral = "", b64Traseira = "";

async function selecionarPlaca(placa) {
    let v = window.frota[placa]; if (!v) { Swal.fire("Atenção", "Veículo não encontrado!", "warning"); return; }
    if (window.moduloAtual === 'Abastecimento') { abrirAbastecimento(placa); return; }
    if (window.moduloAtual === 'Ficha') { abrirFicha(placa); return; }
    if (feitoNaSemana(placa)) {
        let r = await Swal.fire({ title: 'Atenção!', html: `O checklist da placa <b>${escHtml(placa)}</b> JÁ FOI FEITO nesta semana.<br><br>Deseja preencher um NOVO?`, icon: 'warning', showCancelButton: true, confirmButtonColor: '#1a4d2e', cancelButtonColor: '#d33', confirmButtonText: 'Sim', cancelButtonText: 'Não' });
        if (!r.isConfirmed) return;
    }
    F = { placa, v, tipo: v.tipo, primeiro: !v.ultimo, kmBase: numKm(v.km_atual), alterado: false,
          oleo: { base: numKm(v.km_oleo), escolha: "", km: "", aberto: false },
          rodizio: { base: numKm(v.km_rodizio), escolha: "", km: "", aberto: false },
          pneus: {} };
    posicoesPneu().forEach(p => { let b = baseTrocaPneu(v, p.id); F.pneus[p.id] = { baseKm: numKm(b.km), baseData: b.data || "", estado: null, tocado: false, troca: true, trocaKm: "", trocaData: hojeISO() }; });
    b64Lateral = ""; b64Traseira = "";

    document.getElementById('texto-placa').innerText = placa;
    document.getElementById('texto-modelo').innerText = v.modelo ? "· " + v.modelo : "";
    document.getElementById('titulo-checklist').innerHTML = `<i class="ph ${F.tipo === 'MOTO' ? 'ph-motorcycle' : 'ph-car'}"></i> Checklist ${F.tipo === 'MOTO' ? 'da Moto' : 'do Carro'}`;
    montarFormulario();
    esconderTodasTelas(); document.getElementById('tela-checklist').style.display = 'flex';
}

async function sairDoChecklist(destino) {
    if (F && F.alterado) {
        let r = await Swal.fire({ icon: 'question', title: 'Sair sem enviar?', text: 'O que foi preenchido neste checklist será perdido.', showCancelButton: true, confirmButtonText: 'Sair', cancelButtonText: 'Continuar preenchendo', confirmButtonColor: '#dc2626' });
        if (!r.isConfirmed) return;
    }
    F = null; destino();
}

// KM usado nos cálculos: o digitado (se válido) ou o último da base
function kmReferencia() { let k = numKm(document.getElementById('chk-km') && document.getElementById('chk-km').value); return k && k >= F.kmBase ? k : F.kmBase; }

function montarFormulario() {
    let v = F.v, it = ITENS[F.tipo], mes = chaveMesDe(new Date()), fotosOk = v.mes_foto === mes;
    let opMot = [...new Set([...(window.listaMotoristas || []), v.motorista].filter(Boolean))].sort().map(m => `<option value="${escHtml(m)}"${m === v.motorista ? ' selected' : ''}>${escHtml(m)}</option>`).join('');
    let itensHtml = `<label class="linha-check"><input type="checkbox" name="chk-itens" value="${it.ok}" onchange="marcarItem(this)"> ${it.ok}</label>` +
        it.lista.map(x => `<label class="linha-check"><input type="checkbox" name="chk-itens" value="${x}" onchange="marcarItem(this)"> ${x}</label>`).join('') +
        `<label class="linha-check"><input type="checkbox" name="chk-itens" value="OUTRO" onchange="marcarItem(this)"> Outro...</label><input type="text" id="chk-itens-outro" class="input-campo" placeholder="Descreva o item..." style="display:none; margin-top:5px;">`;
    let pneusHtml = (F.tipo === 'CARRO' ? `<div class="todos-pneus">Marcar todos: ${ESTADOS_PNEU.map((e, i) => `<button type="button" onclick="marcarTodosPneus(${i})">${['Novos', 'Boas', 'Careca'][i]}</button>`).join('')}</div>` : '') + posicoesPneu().map(p => `<div id="pneu-${p.id}"></div>`).join('');
    let fotoBloco = (id, rotulo) => `<label class="info-label" style="font-size:12px; margin-top:10px;">Foto ${rotulo}: <span class="obrig">*</span></label><div class="foto-acoes"><button type="button" class="btn-foto" onclick="abrirCamera('${id}')"><i class="ph ph-camera"></i> Tirar Foto</button><button type="button" class="btn-foto sec" onclick="document.getElementById('${id}-input').click()"><i class="ph ph-image"></i> Galeria</button></div><input type="file" id="${id}-input" accept="image/*" style="display:none;" onchange="processarFoto(this, '${id}')"><img id="${id}" class="foto-preview">`;

    document.getElementById('form-checklist').innerHTML = `
    <div class="card">
        <h3 class="card-titulo"><i class="ph ph-clipboard-text"></i> Dados</h3>
        <label class="info-label">Motorista: <span class="obrig">*</span></label>
        <select id="chk-motorista" class="input-campo" onfocus="this.dataset.anterior=this.value" onchange="verificarNovoMotorista(this)"><option value="">Selecione o Motorista...</option>${opMot}<option value="NOVO" style="font-weight:bold;">➕ OUTRO (Adicionar Novo)</option></select>
        <label class="info-label">KM Atual (Painel): <span class="obrig">*</span></label>
        <input type="number" inputmode="numeric" id="chk-km" class="input-campo" placeholder="${F.kmBase ? 'Mínimo ' + fmtKm(F.kmBase) : 'Ex: 45000'}" oninput="aoDigitarKm()" onblur="validarKmCampo(true)">
        <p class="dica-campo">Último KM registrado: <b>${F.kmBase ? fmtKm(F.kmBase) : '—'}</b>${v.ultimo && v.ultimo.data ? ' · último checklist em ' + dataBR(String(v.ultimo.data).slice(0, 10)) : ''}</p>
        <p class="erro-campo" id="km-erro"></p><p class="aviso-campo" id="km-aviso"></p>
    </div>
    <div class="card" id="card-itens">
        <h3 class="card-titulo"><i class="ph ph-list-checks"></i> Itens</h3>
        <div class="grupo-checkbox" style="margin-bottom:0;"><div class="titulo-grupo-chk">INFORME OS ITENS QUE NÃO ESTÃO PRESENTES / FUNCIONANDO ${F.tipo === 'MOTO' ? 'NA MOTO' : 'NO CARRO'} <span class="obrig">*</span></div>${itensHtml}</div>
    </div>
    <div class="card">
        <h3 class="card-titulo"><i class="ph ph-drop"></i> Troca de Óleo</h3>
        <div id="bloco-oleo"></div>
    </div>
    <div class="card">
        <h3 class="card-titulo"><i class="ph ph-tire"></i> Pneus</h3>
        ${pneusHtml}
        ${F.tipo === 'CARRO' ? `<h3 class="card-titulo" style="margin-top:8px;"><i class="ph ph-arrows-clockwise"></i> Rodízio dos Pneus</h3><div id="bloco-rodizio"></div>` : ''}
    </div>
    <div class="card" id="card-fotos">
        <h3 class="card-titulo"><i class="ph ph-camera"></i> Fotos do Mês</h3>
        ${fotosOk ? `<p style="color:#10b981; font-weight:700; text-align:center; margin:0;"><i class="ph ph-check-circle"></i> Fotos deste mês já foram enviadas!</p>` : `<p class="dica-campo" style="margin:0 0 4px;">Uma vez por mês: lateral e traseira ${F.tipo === 'MOTO' ? 'da moto' : 'do carro'}.</p>${fotoBloco('preview-lat', 'Lateral')}${fotoBloco('preview-tras', 'Traseira')}`}
    </div>
    <div class="card">
        <h3 class="card-titulo"><i class="ph ph-chat-text"></i> Observação Geral</h3>
        <textarea id="chk-obs" class="input-campo" rows="3" placeholder="Algo mais que o gestor precisa saber? (opcional)" style="margin-bottom:0;"></textarea>
    </div>
    <button class="btn-principal" id="btn-enviar-chk" style="background: linear-gradient(135deg, #1e40af 0%, #1e3a8a 100%); box-shadow: 0 6px 15px rgba(30, 58, 138, 0.25);" onclick="enviarChecklist()"><i class="ph ph-paper-plane-tilt"></i> Enviar Checklist</button>
    <button class="btn-secundario" onclick="sairDoChecklist(voltarParaPlacas)">Cancelar</button>`;

    renderizarDinamicos();
}

function renderizarDinamicos() {
    if (!F) return;
    renderPrazo('oleo');
    if (F.tipo === 'CARRO') renderPrazo('rodizio');
    posicoesPneu().forEach(p => renderPneu(p.id));
}

/* ---------- KM atual ---------- */
let timerKm = null;
function aoDigitarKm() { validarKmCampo(false); clearTimeout(timerKm); timerKm = setTimeout(renderizarDinamicos, 350); }
function validarKmCampo(mostrarVazio) {
    let el = document.getElementById('chk-km'), err = document.getElementById('km-erro'), av = document.getElementById('km-aviso');
    let k = numKm(el.value); err.style.display = 'none'; av.style.display = 'none'; el.classList.remove('invalido');
    if (!el.value) { if (mostrarVazio) { /* sem mensagem: obrigatório só no envio */ } return false; }
    if (F.kmBase && k < F.kmBase) { err.innerHTML = `<i class="ph ph-x-circle"></i> Não pode ser menor que o último KM (${fmtKm(F.kmBase)}).`; err.style.display = 'block'; el.classList.add('invalido'); return false; }
    if (F.kmBase && k - F.kmBase > SALTO_KM_MAX[F.tipo]) { av.innerHTML = `<i class="ph ph-warning"></i> Subiu ${fmtKm(k - F.kmBase)} km desde o último registro. Confira se digitou certo.`; av.style.display = 'block'; }
    return true;
}

/* ---------- Itens ---------- */
function marcarItem(ck) {
    let ok = ITENS[F.tipo].ok, todos = document.querySelectorAll('input[name="chk-itens"]'), outro = document.getElementById('chk-itens-outro');
    if (ck.checked && ck.value === ok) { todos.forEach(c => { if (c !== ck) c.checked = false; }); outro.style.display = 'none'; outro.value = ''; }
    else if (ck.checked) { todos.forEach(c => { if (c.value === ok) c.checked = false; }); }
    if (ck.value === 'OUTRO') { outro.style.display = ck.checked ? 'block' : 'none'; if (ck.checked) outro.focus(); else outro.value = ''; }
}
function itensMarcados() {
    let s = [...document.querySelectorAll('input[name="chk-itens"]:checked')].map(c => c.value).filter(v => v !== 'OUTRO');
    let o = document.getElementById('chk-itens-outro').value.trim(); if (o) s.push("OUTROS: " + o);
    return s.join(" | ");
}

/* ---------- Motorista ---------- */
function verificarNovoMotorista(sel) {
    if (sel.value !== "NOVO") return;
    Swal.fire({ title: "Novo Motorista", input: "text", inputPlaceholder: "Ex: 216 - Elder", inputAttributes: { autocapitalize: "words" }, showCancelButton: true, confirmButtonText: "Usar", cancelButtonText: "Cancelar", confirmButtonColor: "#1a4d2e", inputValidator: v => !String(v).replace(/["<>]/g, '').trim() && "Digite o nome do motorista!" }).then(r => {
        if (!r.isConfirmed) { sel.value = sel.dataset.anterior || ""; return; }
        let nome = String(r.value).replace(/["<>]/g, '').trim();
        if (![...sel.options].some(o => o.value === nome)) sel.add(new Option(nome, nome), sel.options.length - 1);
        sel.value = nome;
        if (!window.listaMotoristas.includes(nome)) window.listaMotoristas.push(nome);
    });
}

/* =========================================================
   PRAZO EM KM (óleo e rodízio)
   Modos:
   - obrigatorio: não há KM na planilha -> tem que digitar
   - vencido: KM da troca <= KM atual -> confirmar que está vencido OU digitar o novo
   - confirmar: 1º checklist do veículo -> confirmar o que está na planilha OU corrigir
   - normal: só mostra quanto falta; dá para informar um novo (trocou)
   ========================================================= */
function modoPrazo(key) {
    let P = F[key], k = kmReferencia();
    if (!P.base) return 'obrigatorio';
    if (P.base <= k) return 'vencido';
    if (F.primeiro) return 'confirmar';
    return 'normal';
}
// Sem KM na planilha, ou corrigindo o da planilha no 1º checklist: vale o KM REAL, mesmo que já tenha passado (vencido).
// Já ao "trocou o óleo / fez o rodízio" (vencido ou normal), o próximo tem que ser maior que o KM atual.
function kmLivre(key) { let m = modoPrazo(key); return m === 'obrigatorio' || (m === 'confirmar' && F[key].escolha === 'novo'); }
function renderPrazo(key) {
    let alvo = document.getElementById('bloco-' + key); if (!alvo) return;
    if (key === 'oleo' && ehEletrico(F.v)) { alvo.innerHTML = `<div class="prazo-status"><div><small>Veículo elétrico</small><b style="font-size:15px;">Não tem troca de óleo</b></div><span class="pill verde">Não se aplica</span></div>`; return; }
    let P = F[key], k = kmReferencia(), modo = modoPrazo(key), nome = key === 'oleo' ? 'troca de óleo' : 'rodízio';
    let T = key === 'oleo' ? { prox: 'Próxima troca de óleo', doProx: 'da próxima troca de óleo', venc: 'A troca de óleo está vencida', fazer: 'precisa trocar o óleo', feito: 'Já foi trocado' }
                           : { prox: 'Próximo rodízio', doProx: 'do próximo rodízio', venc: 'O rodízio está vencido', fazer: 'precisa fazer o rodízio', feito: 'Já foi feito' };
    let alerta = key === 'oleo' ? ALERTA_OLEO_KM[F.tipo] : ALERTA_RODIZIO_KM, sug = key === 'oleo' ? SUGESTAO_OLEO_KM[F.tipo] : SUGESTAO_RODIZIO_KM;
    // escolha que não vale para o modo atual é descartada (ex.: era "vencido" e o usuário corrigiu o KM)
    let validas = { obrigatorio: ['novo'], vencido: ['vencido', 'novo'], confirmar: ['confirmado', 'novo'], normal: ['', 'novo'] }[modo];
    if (!validas.includes(P.escolha)) P.escolha = modo === 'obrigatorio' ? 'novo' : '';
    if (modo === 'normal') P.escolha = P.aberto ? 'novo' : '';

    let s = situacaoPrazo(P.base, k, alerta);
    let status = `<div class="prazo-status ${s.cor}"><div><small>${T.prox} (planilha)</small><b>${P.base ? fmtKm(P.base) + ' km' : '—'}</b></div><span class="pill ${s.cor}">${escHtml(s.txt)}</span></div>`;
    let campo = (rot) => `<div class="campo-km-novo"><label class="info-label">${rot} <span class="obrig">*</span></label><input type="number" inputmode="numeric" id="km-${key}-novo" class="input-campo" value="${escHtml(P.km)}" placeholder="${kmLivre(key) ? 'KM real (pode já estar vencido)' : 'Maior que ' + fmtKm(k)}" oninput="F.${key}.km=this.value; validarCampoPrazo('${key}')"><p class="erro-campo" id="km-${key}-erro"></p><p class="aviso-campo" id="km-${key}-aviso"></p>${k ? `<div class="chips-sug"><button type="button" onclick="sugerirPrazo('${key}', ${sug})">KM atual + ${fmtKm(sug)} = ${fmtKm(k + sug)}</button></div>` : `<p class="dica-campo" style="margin-top:-6px;">Digite o KM atual lá em cima para ver a sugestão.</p>`}</div>`;
    let opc = (val, txt, perigo) => `<label class="opcao${P.escolha === val ? ' marcada' + (perigo ? ' perigo' : '') : ''}"><input type="radio" name="op-${key}" value="${val}"${P.escolha === val ? ' checked' : ''} onchange="F.${key}.escolha=this.value; renderPrazo('${key}')"> <span>${txt}</span></label>`;

    let corpo = "";
    if (modo === 'obrigatorio') corpo = `<p class="prazo-pergunta"><i class="ph ph-warning" style="color:#b45309"></i> Não há KM ${T.doProx} na planilha.</p>${campo(`KM ${T.doProx}:`)}`;
    else if (modo === 'vencido') corpo = `<p class="prazo-pergunta">${T.venc}. Confirme: <span class="obrig">*</span></p>${opc('vencido', `Está vencido mesmo — ${T.fazer}`, true)}${opc('novo', `${T.feito} — vou informar o KM ${T.doProx}`)}${P.escolha === 'novo' ? campo(`KM ${T.doProx}:`) : ''}`;
    else if (modo === 'confirmar') corpo = `<p class="prazo-pergunta">Primeiro checklist deste veículo: confira o KM acima. <span class="obrig">*</span></p>${opc('confirmado', 'Está correto')}${opc('novo', 'Está errado — vou informar o certo')}${P.escolha === 'novo' ? campo(`KM ${T.doProx}:`) : ''}`;
    else corpo = P.aberto ? `${campo(`KM ${T.doProx}:`)}<button type="button" class="link-acao" onclick="F.${key}.aberto=false; F.${key}.km=''; renderPrazo('${key}')">Cancelar alteração</button>`
        : `<button type="button" class="link-acao" onclick="F.${key}.aberto=true; renderPrazo('${key}'); document.getElementById('km-${key}-novo').focus()"><i class="ph ph-pencil-simple"></i> ${key === 'oleo' ? 'Trocou o óleo?' : 'Fez o rodízio?'} Informar o KM ${T.doProx}</button>`;
    alvo.innerHTML = status + corpo;
    if (document.getElementById(`km-${key}-novo`) && P.km) validarCampoPrazo(key);
}
function sugerirPrazo(key, soma) { let k = kmReferencia(); F[key].km = String(k + soma); let el = document.getElementById(`km-${key}-novo`); el.value = F[key].km; validarCampoPrazo(key); F.alterado = true; }
function validarCampoPrazo(key) {
    let el = document.getElementById(`km-${key}-novo`), er = document.getElementById(`km-${key}-erro`); if (!el) return true;
    let n = numKm(el.value), k = kmReferencia(), av = document.getElementById(`km-${key}-aviso`);
    el.classList.remove('invalido'); er.style.display = 'none'; if (av) av.style.display = 'none';
    if (!el.value) return false;
    if (kmLivre(key)) { // valor real: pode estar vencido, só avisa
        if (n <= 0) { er.innerHTML = `<i class="ph ph-x-circle"></i> Informe um KM válido.`; er.style.display = 'block'; el.classList.add('invalido'); return false; }
        if (k && n <= k && av) { av.innerHTML = `<i class="ph ph-warning"></i> Esse KM já passou: vai ficar como <b>VENCIDO</b>${n < k ? ` há ${fmtKm(k - n)} km` : ''}.`; av.style.display = 'block'; }
        return true;
    }
    if (n <= k) { er.innerHTML = `<i class="ph ph-x-circle"></i> Tem que ser maior que o KM atual (${fmtKm(k)}).`; er.style.display = 'block'; el.classList.add('invalido'); return false; }
    return true;
}

/* =========================================================
   PNEUS
   ========================================================= */
function segHtml(nomeGrupo, atual, onchange) {
    return `<div class="seg">${ESTADOS_PNEU.map(e => `<label class="${atual === e.v ? 'sel ' + e.c : ''}"><input type="radio" name="${nomeGrupo}" value="${e.v}"${atual === e.v ? ' checked' : ''} onchange="${onchange}">${e.t}</label>`).join('')}</div>`;
}
// Vida do pneu: km rodados desde a última troca ÷ vida estimada
function vidaPneu(pos) {
    let P = F.pneus[pos], k = kmReferencia();
    if (!P.baseKm || k < P.baseKm) return null;
    let rodado = k - P.baseKm, pct = Math.round(rodado / vidaEstimadaPneu(pos) * 100);
    let sug = pct < 15 ? ESTADOS_PNEU[0].v : (pct < 85 ? ESTADOS_PNEU[1].v : ESTADOS_PNEU[2].v);
    return { rodado, pct, sug };
}
// Marcou NOVO mas a planilha diz que o pneu já rodou bastante (ou não tem dado): pergunta se trocou
function pedeTrocaPneu(pos) { let P = F.pneus[pos], vida = vidaPneu(pos); return P.estado === ESTADOS_PNEU[0].v && (!vida || vida.rodado > 1000); }
function renderPneu(pos) {
    let alvo = document.getElementById('pneu-' + pos); if (!alvo) return;
    let P = F.pneus[pos], vida = vidaPneu(pos), k = kmReferencia(), lista = posicoesPneu(), i = lista.findIndex(x => x.id === pos);
    if (!P.tocado) P.estado = vida ? vida.sug : null; // sugestão automática até o usuário escolher
    let ult = F.v.ultimo && F.v.ultimo.pneus && F.v.ultimo.pneus[i] ? `Último checklist: ${escHtml(F.v.ultimo.pneus[i])}` : "";
    let info, barra = "";
    if (vida) {
        let cor = vida.pct >= 85 ? 'var(--sem-verm)' : (vida.pct >= 60 ? 'var(--sem-amar)' : 'var(--sem-verde)');
        info = `Trocado ${P.baseData ? 'em ' + dataBR(P.baseData) + ' ' : ''}com ${fmtKm(P.baseKm)} km · rodou <b>${fmtKm(vida.rodado)} km</b>`;
        barra = `<div class="barra-vida"><span style="width:${Math.min(vida.pct, 100)}%; background:${cor};"></span></div><div class="pneu-info" style="margin:0;">${vida.pct}% da vida estimada (${fmtKm(vidaEstimadaPneu(pos))} km)</div><p class="sugestao"><i class="ph ph-lightbulb"></i> Sugestão: ${ESTADOS_PNEU.find(e => e.v === vida.sug).t}${P.tocado ? '' : ' (já marcada — mude se não for)'}</p>`;
    } else info = P.baseKm ? `KM da última troca (${fmtKm(P.baseKm)}) é maior que o KM atual — confira a planilha.` : `Ainda sem KM da última troca na planilha. Escolha o estado abaixo.`;
    let troca = pedeTrocaPneu(pos) ? `<div class="troca-pneu"><label class="linha-check" style="margin-bottom:${P.troca ? 8 : 0}px;"><input type="checkbox" ${P.troca ? 'checked' : ''} onchange="F.pneus.${pos}.troca=this.checked; renderPneu('${pos}')"> Foi trocado — gravar a data e o KM da troca na planilha${vida ? '' : ' (ajuste se foi antes)'}</label>${P.troca ? `<div class="duas"><div><label class="info-label" style="font-size:11px;">KM da troca</label><input type="number" inputmode="numeric" class="input-campo" id="troca-km-${pos}" value="${escHtml(P.trocaKm || (k || ''))}" oninput="F.pneus.${pos}.trocaKm=this.value"></div><div><label class="info-label" style="font-size:11px;">Data da troca</label><input type="date" class="input-campo" id="troca-data-${pos}" value="${escHtml(P.trocaData)}" max="${hojeISO()}" oninput="F.pneus.${pos}.trocaData=this.value"></div></div>` : ''}</div>` : '';
    alvo.innerHTML = `<div class="bloco-pneu"><div class="bloco-pneu-tit"><b>${lista[i].n} <span class="obrig">*</span></b><small class="ultimo-pneu">${ult}</small></div><div class="pneu-info">${info}</div>${barra}${segHtml('pneu-' + pos, P.estado, `F.pneus.${pos}.estado=this.value; F.pneus.${pos}.tocado=true; renderPneu('${pos}')`)}${troca}</div>`;
}
function marcarTodosPneus(i) { posicoesPneu().forEach(p => { F.pneus[p.id].estado = ESTADOS_PNEU[i].v; F.pneus[p.id].tocado = true; renderPneu(p.id); }); F.alterado = true; }

/* =========================================================
   FOTOS E CÂMERA (igual ao app de caminhões)
   ========================================================= */
function processarFoto(input, idPreview) {
    if (!input.files || !input.files[0]) return;
    let r = new FileReader();
    r.onload = e => { let img = new Image(); img.onload = () => salvarFotoRedimensionada(img, img.width, img.height, idPreview); img.src = e.target.result; };
    r.readAsDataURL(input.files[0]);
}
function salvarFotoRedimensionada(fonte, largura, altura, idPreview) {
    let cv = document.createElement('canvas'), MW = 800, w = largura, h = altura;
    if (w > MW) { h = Math.round(h * MW / w); w = MW; }
    cv.width = w; cv.height = h; cv.getContext('2d').drawImage(fonte, 0, 0, w, h);
    let dU = cv.toDataURL('image/jpeg', 0.6);
    if (idPreview === 'preview-lat') b64Lateral = dU; if (idPreview === 'preview-tras') b64Traseira = dU;
    let pr = document.getElementById(idPreview); if (pr) { pr.src = dU; pr.style.display = 'block'; }
    if (F) F.alterado = true;
}
let fotoAlvoCamera = "", streamCamera = null, cameraFrontal = false;
async function abrirCamera(idPreview) {
    fotoAlvoCamera = idPreview;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { abrirCameraNativa(); return; }
    try { await iniciarStreamCamera(); document.getElementById('modal-camera').style.display = 'flex'; }
    catch (e) { Swal.fire({ title: "Câmera indisponível", text: "Não foi possível abrir a câmera no app. Deseja usar a câmera do celular?", icon: "warning", showCancelButton: true, confirmButtonText: "Usar câmera do celular", cancelButtonText: "Cancelar", confirmButtonColor: "#1a4d2e" }).then(r => { if (r.isConfirmed) abrirCameraNativa(); }); }
}
function abrirCameraNativa() { let i = document.getElementById('foto-camera-fallback'); i.value = ""; i.click(); }
async function iniciarStreamCamera() {
    let novo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: cameraFrontal ? "user" : { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    pararStreamCamera(); streamCamera = novo;
    let v = document.getElementById('camera-video'); v.srcObject = streamCamera; await v.play().catch(() => {});
}
function pararStreamCamera() { if (streamCamera) { streamCamera.getTracks().forEach(t => t.stop()); streamCamera = null; } document.getElementById('camera-video').srcObject = null; }
function fecharCamera() { pararStreamCamera(); document.getElementById('modal-camera').style.display = 'none'; }
async function trocarCamera() {
    cameraFrontal = !cameraFrontal;
    try { await iniciarStreamCamera(); } catch (e) { cameraFrontal = !cameraFrontal; mostrarToast("<i class='ph ph-warning'></i> Não foi possível trocar de câmera", "#dc2626"); try { await iniciarStreamCamera(); } catch (e2) { fecharCamera(); } }
}
function capturarFoto() {
    let v = document.getElementById('camera-video');
    if (!v.videoWidth) { mostrarToast("<i class='ph ph-spinner ph-spin'></i> Aguarde a câmera carregar...", "#d97706"); return; }
    salvarFotoRedimensionada(v, v.videoWidth, v.videoHeight, fotoAlvoCamera); fecharCamera();
}

/* =========================================================
   ENVIAR
   ========================================================= */
function falhar(msg, focoId) {
    Swal.fire({ icon: "warning", title: "Atenção", html: msg, confirmButtonColor: "#1a4d2e" }).then(() => {
        let el = focoId && document.getElementById(focoId);
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); if (el.focus) setTimeout(() => el.focus({ preventScroll: true }), 300); }
    });
    return false;
}
function validarPrazoEnvio(key) {
    if (key === 'oleo' && ehEletrico(F.v)) return true;
    let P = F[key], modo = modoPrazo(key), nome = key === 'oleo' ? 'troca de óleo' : 'rodízio', k = kmReferencia();
    if ((modo === 'vencido' || modo === 'confirmar') && !P.escolha) return falhar(`Responda a pergunta ${key === 'oleo' ? 'da <b>troca de óleo</b>' : 'do <b>rodízio</b>'}.`, 'bloco-' + key);
    if (P.escolha === 'novo') {
        if (!P.km && modo === 'normal') { P.aberto = false; P.escolha = ''; renderPrazo(key); return true; } // abriu e não digitou: mantém o da planilha
        if (!P.km) return falhar(`Informe o KM ${key === 'oleo' ? 'da próxima <b>troca de óleo</b>' : 'do próximo <b>rodízio</b>'}.`, `km-${key}-novo`);
        if (!kmLivre(key) && numKm(P.km) <= k) return falhar(`O KM ${key === 'oleo' ? 'da próxima <b>troca de óleo</b>' : 'do próximo <b>rodízio</b>'} tem que ser maior que o KM atual (${fmtKm(k)}).`, `km-${key}-novo`);
    }
    return true;
}
async function enviarChecklist() {
    if (!F) return;
    let mot = document.getElementById('chk-motorista').value, km = numKm(document.getElementById('chk-km').value);
    if (!mot || mot === 'NOVO') return falhar("Selecione o <b>motorista</b>.", 'chk-motorista');
    if (!km) return falhar("Informe o <b>KM atual</b> do painel.", 'chk-km');
    if (F.kmBase && km < F.kmBase) return falhar(`O KM atual não pode ser menor que o último registrado (<b>${fmtKm(F.kmBase)}</b>).<br><br><small>Se o último está errado, fale com o gestor da frota.</small>`, 'chk-km');
    if (!document.querySelectorAll('input[name="chk-itens"]:checked').length) return falhar("Informe a situação dos <b>itens</b> (ou marque que todos estão presentes).", 'card-itens');
    if (document.querySelector('input[name="chk-itens"][value="OUTRO"]:checked') && !document.getElementById('chk-itens-outro').value.trim()) return falhar("Descreva o item em <b>Outro</b>.", 'chk-itens-outro');
    if (!validarPrazoEnvio('oleo')) return;
    let pneus = {};
    for (let p of posicoesPneu()) {
        let P = F.pneus[p.id], vida = vidaPneu(p.id), nome = p.n.toLowerCase();
        if (!P.estado) return falhar(`Escolha o estado do <b>${nome}</b>.`, 'pneu-' + p.id);
        let item = { estado: P.estado, sugestao: vida ? vida.sug : "", km_rodado: vida ? vida.rodado : null, vida_pct: vida ? vida.pct : null };
        if (pedeTrocaPneu(p.id) && P.troca) {
            let tk = numKm(P.trocaKm || km), td = P.trocaData;
            if (!tk || tk > km) return falhar(`O KM da troca do <b>${nome}</b> não pode ser maior que o KM atual.`, 'troca-km-' + p.id);
            if (P.baseKm && tk < P.baseKm) return falhar(`O KM da troca do <b>${nome}</b> é menor que o da troca anterior (${fmtKm(P.baseKm)}).`, 'troca-km-' + p.id);
            if (!td) return falhar(`Informe a data da troca do <b>${nome}</b>.`, 'troca-data-' + p.id);
            item.troca = { km: tk, data: td };
        }
        pneus[p.id] = item;
    }
    if (F.tipo === 'CARRO' && !validarPrazoEnvio('rodizio')) return;
    if (F.v.mes_foto !== chaveMesDe(new Date()) && (!b64Lateral || !b64Traseira)) return falhar("Tire as <b>fotos do mês</b> (lateral e traseira).", 'card-fotos');
    if (F.kmBase && km - F.kmBase > SALTO_KM_MAX[F.tipo]) {
        let r = await Swal.fire({ icon: 'warning', title: 'Confira o KM', html: `O KM subiu <b>${fmtKm(km - F.kmBase)} km</b> desde o último registro.<br><br>Último: <b>${fmtKm(F.kmBase)}</b><br>Digitado: <b style="color:#dc2626">${fmtKm(km)}</b>`, showCancelButton: true, confirmButtonText: 'Está certo', cancelButtonText: 'Corrigir', confirmButtonColor: '#1a4d2e', reverseButtons: true });
        if (!r.isConfirmed) { document.getElementById('chk-km').focus(); return; }
    }

    let btn = document.getElementById('btn-enviar-chk'); btn.innerHTML = "<i class='ph ph-spinner ph-spin'></i> Salvando..."; btn.disabled = true;
    let prazo = key => (key === 'oleo' && ehEletrico(F.v)) ? { acao: "nao_se_aplica", km: 0 } : ({ acao: F[key].escolha === 'novo' && kmLivre(key) ? "informado" : (F[key].escolha || "mantido"), km: F[key].escolha === 'novo' ? numKm(F[key].km) : F[key].base });
    let pl = { acao: "salvar_checklist", tipo: F.tipo, placa: F.placa, modelo: F.v.modelo, motorista: mot, km_atual: km, itens: itensMarcados(),
               oleo: prazo('oleo'), pneus, obs: document.getElementById('chk-obs').value.trim(), foto_lateral_b64: b64Lateral, foto_traseira_b64: b64Traseira };
    if (F.tipo === 'CARRO') pl.rodizio = prazo('rodizio');

    // 1º envio (o app espera): só as respostas -> grava na planilha. 2º envio (segundo plano): fotos + PDF na mesma linha
    let plDados = Object.assign({}, pl, { pdf_depois: true, tem_fotos: !!(b64Lateral || b64Traseira) }); delete plDados.foto_lateral_b64; delete plDados.foto_traseira_b64;
    if (!(await adicionarNaFila(plDados))) { btn.innerHTML = "<i class='ph ph-paper-plane-tilt'></i> Enviar Checklist"; btn.disabled = false; return; }
    if (!(await adicionarNaFila(Object.assign({}, pl, { acao: 'anexar_checklist', id_ref: plDados.id_transacao })))) { /* as respostas já estão salvas; o aviso de falta de espaço já apareceu */ }
    pl._localId = plDados._localId;

    // Atualiza o que o celular sabe do veículo (sem esperar o servidor)
    let v = window.frota[F.placa];
    v.km_atual = Math.max(km, numKm(v.km_atual));
    if (['novo', 'informado'].includes(pl.oleo.acao)) v.km_oleo = pl.oleo.km;
    if (pl.rodizio && ['novo', 'informado'].includes(pl.rodizio.acao)) v.km_rodizio = pl.rodizio.km;
    posicoesPneu().forEach(p => { let t = pneus[p.id].troca; if (t) gravarTrocaPneuLocal(v, p.id, { km: t.km, data: t.data }); });
    if (b64Lateral && b64Traseira) v.mes_foto = chaveMesDe(new Date());
    if (!v.motorista) v.motorista = mot;
    let agoraIso = new Date().toISOString();
    v.ultimo = { data: agoraIso, usuario: window.usuarioLogado, km, km_menor: false, itens: pl.itens, obs: pl.obs, motorista: mot, pneus: posicoesPneu().map(p => pneus[p.id].estado) };
    window.historicoChecklist.unshift({ data: agoraIso, placa: F.placa });
    salvarCacheLocal();

    let alertas = [];
    let so = ehEletrico(v) ? { cor: '' } : situacaoPrazo(v.km_oleo, v.km_atual, ALERTA_OLEO_KM[F.tipo]); if (so.cor === 'verm' || so.cor === 'amar') alertas.push(`Óleo: ${so.txt}`);
    if (F.tipo === 'CARRO') { let sr = situacaoPrazo(v.km_rodizio, v.km_atual, ALERTA_RODIZIO_KM); if (sr.cor === 'verm' || sr.cor === 'amar') alertas.push(`Rodízio: ${sr.txt}`); }
    let careca = posicoesPneu().filter(p => pneus[p.id].estado === ESTADOS_PNEU[2].v).map(p => p.n.toLowerCase());
    if (careca.length) alertas.push(`Careca: ${careca.join(', ')}`);

    F = null;
    btn.innerHTML = "<i class='ph ph-paper-plane-tilt'></i> Enviar Checklist"; btn.disabled = false;
    window.moduloAtual = 'Checklist';
    await concluirEnvio(pl._localId, 'Checklist salvo!', alertas.length ? `<br><br><div style="text-align:left; background:#fff7ed; border:1px solid #fed7aa; border-radius:10px; padding:10px; font-size:13px;"><b style="color:#9a3412;">Avise o gestor:</b><br>${alertas.map(escHtml).join('<br>')}</div>` : '', 'checklist');
}

/* =========================================================
   ABASTECIMENTO
   - data e hora: automáticas (momento em que salva)
   - KM: não pode ser menor que o último (KM da ficha ou do último abastecimento)
   - motorista: vem do cadastro (coluna motorista); só escolhe se estiver vazio
   - média km/L: KM rodados desde o abastecimento anterior ÷ litros deste
   ========================================================= */
let A = null, timerRelogioAbast = null;
function dataHoraLocalISO(d = new Date()) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
function dataHoraBR(iso) { let s = String(iso || ""); return s.length >= 16 ? `${dataBR(s.slice(0, 10))} ${s.slice(11, 16)}` : dataBR(s); }
function fmtLitros(n) { return Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 }); }
function fmtMedia(n) { return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }

function abrirAbastecimento(placa) {
    let v = window.frota[placa];
    if (ehEletrico(v)) { Swal.fire("Veículo elétrico", "Este veículo não abastece com combustível.", "info"); return; }
    let ult = v.ult_abast || {};
    A = { placa, v, tipo: v.tipo, kmBase: Math.max(numKm(v.km_atual), numKm(ult.km)), kmUltAbast: numKm(ult.km), combustivel: "", alterado: false };
    document.getElementById('ab-texto-placa').innerText = placa;
    document.getElementById('ab-texto-modelo').innerText = v.modelo ? "· " + v.modelo : "";
    montarFormAbastecimento();
    esconderTodasTelas(); document.getElementById('tela-abastecimento').style.display = 'flex';
    clearInterval(timerRelogioAbast);
    timerRelogioAbast = setInterval(() => { let el = document.getElementById('ab-data-txt'); if (el) el.innerText = dataHoraBR(dataHoraLocalISO()); else clearInterval(timerRelogioAbast); }, 20000);
}

function montarFormAbastecimento() {
    let v = A.v, ult = v.ult_abast || {};
    let motHtml = v.motorista
        ? `<div class="ab-info"><span>Motorista</span><b>${escHtml(v.motorista)}</b></div>`
        : `<label class="info-label">Motorista: <span class="obrig">*</span></label><select id="ab-motorista" class="input-campo" onfocus="this.dataset.anterior=this.value" onchange="verificarNovoMotorista(this)"><option value="">Selecione o Motorista...</option>${(window.listaMotoristas || []).map(m => `<option value="${escHtml(m)}">${escHtml(m)}</option>`).join('')}<option value="NOVO" style="font-weight:bold;">➕ OUTRO (Adicionar Novo)</option></select><p class="dica-campo">Sem motorista no cadastro deste veículo.</p>`;
    document.getElementById('form-abastecimento').innerHTML = `
    <div class="card">
        <h3 class="card-titulo"><i class="ph ph-gas-pump"></i> Novo Abastecimento</h3>
        <div class="ab-info"><span>Data e hora <small>(automático)</small></span><b id="ab-data-txt">${dataHoraBR(dataHoraLocalISO())}</b></div>
        ${motHtml}
        <label class="info-label" style="margin-top:6px;">KM Atual (Painel): <span class="obrig">*</span></label>
        <input type="number" inputmode="numeric" id="ab-km" class="input-campo" placeholder="${A.kmBase ? 'Mínimo ' + fmtKm(A.kmBase) : 'Ex: 45000'}" oninput="A.alterado=true; atualizarPreviaAbast()">
        <p class="dica-campo">Último KM registrado: <b>${A.kmBase ? fmtKm(A.kmBase) : '—'}</b>${ult.data ? ' · último abastecimento em ' + dataBR(String(ult.data).slice(0, 10)) : ''}</p>
        <p class="erro-campo" id="ab-km-erro"></p><p class="aviso-campo" id="ab-km-aviso"></p>
        <label class="info-label">Litros Abastecidos: <span class="obrig">*</span></label>
        <input type="number" inputmode="decimal" step="0.01" id="ab-litros" class="input-campo" placeholder="${v.tipo === 'MOTO' ? 'Ex: 8,5' : 'Ex: 35'}" oninput="A.alterado=true; atualizarPreviaAbast()">
        <p class="aviso-campo" id="ab-litros-aviso"></p>
        <label class="info-label">Preço por Litro (R$): <span class="obrig">*</span>${ult.preco ? ` <small style="font-weight:500;">(último: R$ ${fmtPreco(ult.preco)})</small>` : ''}</label>
        <div class="campo-preco"><span>R$</span><input type="text" inputmode="numeric" id="ab-preco" class="input-campo" placeholder="0,00" autocomplete="off" oninput="mascaraPreco(this); A.alterado=true; atualizarPreviaAbast()"></div>
        <p class="erro-campo" id="ab-preco-erro"></p>
        <p class="dica-campo" id="ab-total"></p>
        <label class="info-label">Combustível: <span class="obrig">*</span>${ult.combustivel ? ` <small style="font-weight:500;">(último: ${escHtml(COMBUSTIVEIS.find(c => c.v === ult.combustivel) ? COMBUSTIVEIS.find(c => c.v === ult.combustivel).t : ult.combustivel)})</small>` : ''}</label>
        <div class="seg seg-2" id="ab-combustivel">${COMBUSTIVEIS.map(c => `<label data-v="${c.v}"><input type="radio" name="ab-comb" value="${c.v}" onchange="escolherCombustivel(this.value)">${c.v === 'ÁLCOOL' ? '<i class="ph ph-plant" style="margin-right:4px;"></i>' : '<i class="ph ph-drop" style="margin-right:4px;"></i>'}${c.t}</label>`).join('')}</div>
        <div class="ab-media" id="ab-media"></div>
        <button class="btn-principal" id="btn-salvar-abast" style="background: linear-gradient(135deg, #1e40af 0%, #1e3a8a 100%); box-shadow: 0 6px 15px rgba(30, 58, 138, 0.25); margin: 12px 0 0;" onclick="salvarAbastecimento()"><i class="ph ph-floppy-disk"></i> Salvar Abastecimento</button>
    </div>`;
    atualizarPreviaAbast();
}
// Preço com vírgula automática: digita 629 -> 6,29 (no máximo 4 dígitos = 99,99)
function fmtPreco(n) { return Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function mascaraPreco(el) { let d = el.value.replace(/\D/g, '').replace(/^0+/, '').slice(0, 4); el.value = d ? (parseInt(d, 10) / 100).toFixed(2).replace('.', ',') : ''; }
function lerPreco() { let el = document.getElementById('ab-preco'); return el && el.value ? parseInt(el.value.replace(/\D/g, ''), 10) / 100 : 0; }
function escolherCombustivel(val) {
    A.combustivel = val; A.alterado = true;
    document.querySelectorAll('#ab-combustivel label').forEach(l => l.className = l.dataset.v === val ? 'sel v-boas' : '');
}
function atualizarPreviaAbast() {
    let km = numKm(document.getElementById('ab-km').value), lt = numKm(document.getElementById('ab-litros').value);
    let er = document.getElementById('ab-km-erro'), av = document.getElementById('ab-km-aviso'), avL = document.getElementById('ab-litros-aviso'), md = document.getElementById('ab-media');
    [er, av, avL].forEach(e => e.style.display = 'none'); document.getElementById('ab-km').classList.remove('invalido');
    if (km && A.kmBase && km < A.kmBase) { er.innerHTML = `<i class="ph ph-x-circle"></i> Não pode ser menor que o último KM (${fmtKm(A.kmBase)}).`; er.style.display = 'block'; document.getElementById('ab-km').classList.add('invalido'); }
    else if (km && A.kmBase && km - A.kmBase > SALTO_KM_MAX[A.tipo]) { av.innerHTML = `<i class="ph ph-warning"></i> Subiu ${fmtKm(km - A.kmBase)} km desde o último registro. Confira.`; av.style.display = 'block'; }
    let pr = lerPreco(), erP = document.getElementById('ab-preco-erro'), tot = document.getElementById('ab-total');
    erP.style.display = 'none'; document.getElementById('ab-preco').classList.remove('invalido');
    if (pr && (pr < PRECO_LITRO_MIN || pr > PRECO_LITRO_MAX)) { erP.innerHTML = `<i class="ph ph-x-circle"></i> Fora do normal. Aceito entre R$ ${fmtPreco(PRECO_LITRO_MIN)} e R$ ${fmtPreco(PRECO_LITRO_MAX)}.`; erP.style.display = 'block'; document.getElementById('ab-preco').classList.add('invalido'); }
    tot.innerHTML = pr && lt && pr >= PRECO_LITRO_MIN && pr <= PRECO_LITRO_MAX ? `Total do abastecimento: <b>R$ ${fmtPreco(pr * lt)}</b>` : '';
    if (lt > LIMITE_LITROS[A.tipo]) { avL.innerHTML = `<i class="ph ph-warning"></i> Acima de ${LIMITE_LITROS[A.tipo]} L para ${A.tipo === 'MOTO' ? 'uma moto' : 'um carro'}. Confira.`; avL.style.display = 'block'; }
    if (km && lt && A.kmUltAbast && km > A.kmUltAbast) md.innerHTML = `<span>Média deste abastecimento</span><b>${fmtMedia((km - A.kmUltAbast) / lt)} km/L</b><small>${fmtKm(km - A.kmUltAbast)} km desde o último abastecimento</small>`;
    else md.innerHTML = A.kmUltAbast ? '' : `<small>A média km/L aparece a partir do 2º abastecimento registrado.</small>`;
}

async function salvarAbastecimento() {
    if (!A) return;
    let mot = A.v.motorista || (document.getElementById('ab-motorista') || {}).value || "";
    let km = numKm(document.getElementById('ab-km').value), litros = numKm(document.getElementById('ab-litros').value), preco = lerPreco();
    if (!mot || mot === 'NOVO') return falhar("Selecione o <b>motorista</b>.", 'ab-motorista');
    if (!km) return falhar("Informe o <b>KM atual</b> do painel.", 'ab-km');
    if (A.kmBase && km < A.kmBase) return falhar(`O KM não pode ser menor que o último registrado (<b>${fmtKm(A.kmBase)}</b>).<br><br><small>Se o último está errado, fale com o gestor da frota.</small>`, 'ab-km');
    if (!litros || litros <= 0) return falhar("Informe os <b>litros abastecidos</b>.", 'ab-litros');
    if (!preco) return falhar("Informe o <b>preço por litro</b>.", 'ab-preco');
    if (preco < PRECO_LITRO_MIN || preco > PRECO_LITRO_MAX) return falhar(`Preço por litro fora do normal: <b>R$ ${fmtPreco(preco)}</b>.<br>Aceito entre R$ ${fmtPreco(PRECO_LITRO_MIN)} e R$ ${fmtPreco(PRECO_LITRO_MAX)}.`, 'ab-preco');
    if (!A.combustivel) return falhar("Escolha o <b>combustível</b>: gasolina ou álcool.", 'ab-combustivel');
    let avisos = [];
    if (A.kmBase && km - A.kmBase > SALTO_KM_MAX[A.tipo]) avisos.push(`O KM subiu <b>${fmtKm(km - A.kmBase)} km</b> desde o último registro.`);
    if (litros > LIMITE_LITROS[A.tipo]) avisos.push(`<b>${fmtLitros(litros)} L</b> é mais do que cabe no tanque de ${A.tipo === 'MOTO' ? 'uma moto' : 'um carro'}.`);
    if (A.kmUltAbast && km === A.kmUltAbast) avisos.push(`Já existe um abastecimento com o KM <b>${fmtKm(km)}</b>. Não é repetido?`);
    let media = A.kmUltAbast && km > A.kmUltAbast ? (km - A.kmUltAbast) / litros : null;
    let r = await Swal.fire({ title: 'Confirme o abastecimento', icon: avisos.length ? 'warning' : 'question', confirmButtonText: 'Confirmar', cancelButtonText: 'Corrigir', showCancelButton: true, confirmButtonColor: '#1a4d2e', reverseButtons: true,
        html: `<div class="modal-body" style="text-align:left;">${avisos.length ? `<div style="background:#fff7ed; border:1px solid #fed7aa; border-radius:10px; padding:8px 10px; font-size:13px; margin-bottom:10px;">${avisos.join('<br>')}</div>` : ''}<p><b>Placa:</b> ${escHtml(A.placa)}</p><p><b>Data:</b> ${dataHoraBR(dataHoraLocalISO())}</p><p><b>KM:</b> ${fmtKm(km)}</p><p><b>Litros:</b> ${fmtLitros(litros)} L</p><p><b>Preço por litro:</b> R$ ${fmtPreco(preco)}</p><p><b>Total:</b> R$ ${fmtPreco(litros * preco)}</p><p><b>Combustível:</b> ${COMBUSTIVEIS.find(c => c.v === A.combustivel).t}</p><p><b>Motorista:</b> ${escHtml(mot)}</p>${media ? `<p><b>Média:</b> ${fmtMedia(media)} km/L</p>` : ''}</div>` });
    if (!r.isConfirmed) return;

    let btn = document.getElementById('btn-salvar-abast'); btn.disabled = true; btn.innerHTML = "<i class='ph ph-spinner ph-spin'></i> Salvando...";
    let data = dataHoraLocalISO();
    let pl = { acao: "salvar_abastecimento", tipo: A.tipo, placa: A.placa, data, km, litros, combustivel: A.combustivel, motorista: mot, preco };
    if (!(await adicionarNaFila(pl))) { btn.disabled = false; btn.innerHTML = "<i class='ph ph-floppy-disk'></i> Salvar Abastecimento"; return; }

    let v = window.frota[A.placa];
    v.km_atual = Math.max(km, numKm(v.km_atual));
    v.ult_abast = { km, data, combustivel: A.combustivel, litros, preco, media: media ? Math.round(media * 100) / 100 : null };
    if (!v.motorista) v.motorista = mot;
    salvarCacheLocal();
    A = null; clearInterval(timerRelogioAbast);
    window.moduloAtual = 'Abastecimento';
    await concluirEnvio(pl._localId, 'Abastecimento salvo!', media ? `<br><br>Média deste abastecimento: <b>${fmtMedia(media)} km/L</b>` : '', 'abastecimento');
}

async function sairDoAbastecimento(destino) {
    if (A && A.alterado) {
        let r = await Swal.fire({ icon: 'question', title: 'Sair sem salvar?', text: 'O abastecimento digitado será perdido.', showCancelButton: true, confirmButtonText: 'Sair', cancelButtonText: 'Continuar', confirmButtonColor: '#dc2626' });
        if (!r.isConfirmed) return;
    }
    A = null; clearInterval(timerRelogioAbast); destino();
}

/* =========================================================
   PAINEL DO GESTOR (perfis ADMIN e GERENTE)
   ========================================================= */
const PERFIS_PAINEL = ['ADMIN', 'GERENTE'];
const CHAVE_PAINEL = 'lince_cm_painel';
const NOMES_MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
let mesGestor = '', filtroGestor = 'todos', buscaGestor = '';

function podeVerPainel() { let s = lerSessao(); return !!s && PERFIS_PAINEL.includes(String(s.perfil || '').trim().toUpperCase()); }
function atualizarTileGestor() { ['tile-gestor', 'tile-ficha', 'tile-docs', 'tile-problemas'].forEach(id => { let t = document.getElementById(id); if (t) t.style.display = podeVerPainel() ? 'flex' : 'none'; }); }
function nomeMes(k) { let [a, m] = k.split('-'); return `${NOMES_MES[+m - 1]}/${a}`; }
function mesAnteriorDe(k) { let [a, m] = k.split('-').map(Number); m--; if (!m) { m = 12; a--; } return `${a}-${String(m).padStart(2, '0')}`; }
const fmtKmL = v => v ? v.toFixed(2).replace('.', ',') : '—';
function variacao(atual, anterior, maiorEhRuim) {
    if (!anterior || !atual) return '<span class="var neutro">—</span>';
    let pct = Math.round((atual - anterior) / anterior * 100);
    if (pct === 0) return '<span class="var neutro">= mês ant.</span>';
    let ruim = maiorEhRuim ? pct > 0 : pct < 0;
    return `<span class="var ${ruim ? 'sobe-ruim' : 'bom'}">${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%</span>`;
}

async function abrirPainelGestor() {
    if (!podeVerPainel()) return;
    esconderTodasTelas(); document.getElementById('tela-gestor').style.display = 'flex';
    let cache = null; try { cache = JSON.parse(localStorage.getItem(CHAVE_PAINEL)); } catch (e) {}
    window.painelGestor = cache;
    renderizarPainelGestor(!cache);
    if (!navigator.onLine) { if (!cache) document.getElementById('conteudo-gestor').innerHTML = '<p class="sem-resultado"><i class="ph ph-wifi-x"></i> Sem internet. Abra o painel com internet pelo menos uma vez.</p>'; return; }
    try {
        let r = await chamarAPI({ acao: 'painel' });
        if (r.sucesso) { window.painelGestor = r; try { localStorage.setItem(CHAVE_PAINEL, JSON.stringify(r)); } catch (e) {} if (document.getElementById('tela-gestor').style.display === 'flex') renderizarPainelGestor(false); }
        else if (r.erro && !r.sessao_invalida) Swal.fire('Painel do Gestor', escHtml(r.erro), 'warning');
    } catch (e) { if (!cache) document.getElementById('conteudo-gestor').innerHTML = '<p class="sem-resultado"><i class="ph ph-wifi-x"></i> Não foi possível carregar o painel. Tente de novo.</p>'; }
}
function mudarMesGestor(m) { mesGestor = m; renderizarPainelGestor(false); }
function filtrarTipoGestor(f) { filtroGestor = f; renderizarPainelGestor(false); }
function filtrarPlacaGestor(v) {
    buscaGestor = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    let n = 0; document.querySelectorAll('#tabela-consumo-gestor tbody tr').forEach(tr => { let ok = !buscaGestor || tr.dataset.placa.includes(buscaGestor); tr.style.display = ok ? '' : 'none'; if (ok) n++; });
    let av = document.getElementById('busca-gestor-vazio'); if (av) av.style.display = n ? 'none' : 'block';
}
function fazerChecklistDe(placa) { window.moduloAtual = 'Checklist'; selecionarPlaca(placa); }

// Placas que ainda não fizeram o checklist nesta semana (domingo a sábado)
function pendentesSemana() { return Object.keys(window.frota).sort().filter(p => !feitoNaSemana(p)); }

function calcPainelGestor() {
    let P = window.painelGestor || { mensal: {} }, M = P.mensal || {};
    let atual = chaveMesDe(new Date());
    let meses = [...new Set(Object.keys(M).concat([atual]))].sort().reverse();
    let sel = mesGestor && meses.includes(mesGestor) ? mesGestor : atual, ant = mesAnteriorDe(sel), ehAtual = sel === atual;
    let vazio = { grupos: { MOTO: { gasolina: 0, alcool: 0, km: 0, lp: 0, placas: [] }, CARRO: { gasolina: 0, alcool: 0, km: 0, lp: 0, placas: [] } }, veiculos: {}, checklists: {} };
    let D = M[sel] || vazio, A = M[ant] || vazio;
    let ativos = Object.keys(window.frota).sort();
    let pend = pendentesSemana(), feitos = ativos.length - pend.length, pct = ativos.length ? Math.round(feitos / ativos.length * 100) : 0;
    let porTipo = t => { let l = ativos.filter(p => window.frota[p].tipo === t); return { total: l.length, feitos: l.filter(p => !pend.includes(p)).length }; };
    let hoje = new Date(), diaMes = hoje.getDate();
    let totChk = ativos.reduce((t, p) => t + (D.checklists[p] || 0), 0), semChkMes = ativos.filter(p => !D.checklists[p]);
    let semanas = ehAtual ? Math.max(1, Math.ceil(diaMes / 7)) : Math.round(new Date(+sel.slice(0, 4), +sel.slice(5), 0).getDate() / 7);
    let esperado = ativos.length * semanas, pctMes = esperado ? Math.min(100, Math.round(totChk / esperado * 100)) : 0;
    let linhas = [...new Set(Object.keys(D.veiculos).concat(Object.keys(A.veiculos)))].map(p => {
        let v = D.veiculos[p] || { gasolina: 0, alcool: 0, km: 0, lp: 0, n: 0 }, va = A.veiculos[p] || { km: 0, lp: 0, n: 0 }, f = window.frota[p] || {};
        let media = v.lp ? v.km / v.lp : 0, mediaA = va.lp ? va.km / va.lp : 0, comparavel = v.n >= 2 && va.n >= 2;
        return { placa: p, tipo: f.tipo || '', modelo: f.modelo || '', mot: nomeMotorista(f.motorista), media, mediaAnt: comparavel ? mediaA : 0, km: v.km, gas: v.gasolina, alc: v.alcool, litros: v.gasolina + v.alcool, queda: comparavel && media && mediaA ? (media - mediaA) / mediaA : 0 };
    }).filter(l => l.litros && (filtroGestor === 'todos' || (filtroGestor === 'motos' ? l.tipo === 'MOTO' : l.tipo === 'CARRO')))
      .sort((a, b) => ((a.queda <= -0.2) === (b.queda <= -0.2) ? 0 : (a.queda <= -0.2 ? -1 : 1)) || (b.litros - a.litros));
    return { P, atual, meses, sel, ant, ehAtual, D, A, ativos, pend, feitos, pct, porTipo, totChk, semChkMes, esperado, pctMes, linhas };
}

function renderizarPainelGestor(carregando) {
    let alvo = document.getElementById('conteudo-gestor'); if (!alvo) return;
    if (carregando) { alvo.innerHTML = '<p class="sem-resultado"><i class="ph ph-spinner ph-spin"></i> Carregando painel...</p>'; document.getElementById('gestor-atualizado').textContent = ''; return; }
    let { P, atual, meses, sel, ant, ehAtual, D, A, ativos, pend, feitos, pct, porTipo, totChk, semChkMes, esperado, pctMes, linhas } = calcPainelGestor();
    let ger = P.gerado_em ? new Date(P.gerado_em) : null;
    document.getElementById('gestor-atualizado').textContent = ger && !isNaN(ger) ? `Dados de ${dataBR(dataHoraLocalISO(ger).slice(0, 10))} às ${dataHoraLocalISO(ger).slice(11, 16)}` : '';
    let pm = porTipo('MOTO'), pc = porTipo('CARRO');
    let blocoTipo = t => {
        let G = D.grupos[t], Ga = A.grupos[t], media = G.lp ? G.km / G.lp : 0, mediaA = Ga.lp ? Ga.km / Ga.lp : 0;
        return `<div class="bloco-op">
        <div class="bloco-op-nome"><i class="ph ${t === 'MOTO' ? 'ph-motorcycle' : 'ph-car'}"></i> ${t === 'MOTO' ? 'Motos' : 'Carros'} <small>${G.placas.length} placa${G.placas.length === 1 ? '' : 's'} abasteceram · KM rodado ${fmtKm(G.km)}</small></div>
        <div class="kpis">
          <div class="kpi"><small>Gasolina</small><b>${fmtLitros(G.gasolina)} L</b>${variacao(G.gasolina, Ga.gasolina, true)}</div>
          <div class="kpi"><small>Álcool</small><b>${fmtLitros(G.alcool)} L</b>${variacao(G.alcool, Ga.alcool, true)}</div>
          <div class="kpi"><small>Média km/L</small><b>${fmtKmL(media)}</b>${variacao(media, mediaA, false)}</div>
        </div>${G.placas.length ? `<details class="seg-det" style="margin:0 2px 8px;"><summary>Ver placas</summary><div>${G.placas.join(', ')}</div></details>` : ''}</div>`;
    };
    let tabela = linhas.length ? `<table class="tabela-consumo" id="tabela-consumo-gestor"><thead><tr><th>Veículo</th><th class="num">km/L</th><th class="num">Litros</th><th class="num">KM</th></tr></thead><tbody>${linhas.map(l => `
        <tr data-placa="${escHtml(l.placa)}" class="${l.queda <= -0.2 ? 'alerta-consumo' : ''}"><td><b>${escHtml(l.placa)}</b><small>${escHtml(l.modelo)}${l.mot ? ' · ' + escHtml(l.mot) : ''}</small></td>
        <td class="num"><b>${fmtKmL(l.media)}</b><small>${variacao(l.media, l.mediaAnt, false)}</small></td>
        <td class="num">${fmtLitros(l.litros)}<small>${l.gas && l.alc ? `G ${fmtLitros(l.gas)} · A ${fmtLitros(l.alc)}` : (l.alc ? 'álcool' : 'gasolina')}</small></td>
        <td class="num">${l.km ? fmtKm(l.km) : '—'}</td></tr>`).join('')}</tbody></table>` : '<p class="lista-alertas-vazia">Nenhum abastecimento neste mês.</p>';

    alvo.innerHTML = `
      <div class="filtro-mes"><label class="info-label" style="margin:0;"><i class="ph ph-calendar-blank"></i> Mês:</label>
        <select class="input-campo" style="margin:0;" onchange="mudarMesGestor(this.value)">${meses.map(m => `<option value="${m}" ${m === sel ? 'selected' : ''}>${nomeMes(m)}${m === atual ? ' (atual)' : ''}</option>`).join('')}</select></div>
      ${blocoTipo('MOTO')}${blocoTipo('CARRO')}
      ${ehAtual ? `<div class="card">
        <h3 class="card-titulo"><i class="ph ph-check-square"></i> Checklists da semana</h3>
        <div style="display:flex; justify-content:space-between; font-size:13px; font-weight:600;"><span>${feitos} de ${ativos.length} feitos</span><span style="color:${pct === 100 ? 'var(--sem-verde)' : 'var(--text-muted)'}">${pct}%</span></div>
        <div class="barra-prog"><span style="width:${pct}%"></span></div>
        <p class="nota-gerente" style="margin:-4px 0 10px;"><i class="ph ph-motorcycle"></i> Motos ${pm.feitos}/${pm.total} · <i class="ph ph-car"></i> Carros ${pc.feitos}/${pc.total}</p>
        ${pend.length ? `<p class="info-label" style="margin:0 0 8px;">Faltam (toque para fazer):</p><div class="chips-pend">${pend.map(p => `<button type="button" class="chip-pend" onclick="fazerChecklistDe('${escHtml(p)}')">${escHtml(p)}</button>`).join('')}</div>
        <button type="button" class="btn-whats" onclick="abrirLembreteWhats()"><i class="ph ph-whatsapp-logo"></i> Enviar lembrete no grupo</button>` : '<div class="chips-pend"><span class="chip-pend ok">✓ Todos os veículos fizeram o checklist</span></div>'}
        <p class="nota-gerente">A semana começa no domingo.</p>
      </div>` : ''}
      <div class="card">
        <h3 class="card-titulo"><i class="ph ph-calendar-check"></i> Checklists em ${nomeMes(sel)}</h3>
        <div style="display:flex; justify-content:space-between; font-size:13px; font-weight:600;"><span>${totChk} feitos (esperado ≈ ${esperado}: 1 por veículo por semana)</span><span>${pctMes}%</span></div>
        <div class="barra-prog"><span style="width:${pctMes}%"></span></div>
        ${semChkMes.length ? `<p class="info-label" style="margin:0 0 8px;">Sem nenhum checklist no mês:</p><div class="chips-pend">${semChkMes.map(p => `<span class="chip-pend">${escHtml(p)}</span>`).join('')}</div>` : '<div class="chips-pend"><span class="chip-pend ok">✓ Todos os veículos têm checklist no mês</span></div>'}
      </div>
      <div class="card">
        <h3 class="card-titulo"><i class="ph ph-gas-pump"></i> Consumo por veículo</h3>
        <div class="filtro-grupos">${[['todos', 'Todos'], ['motos', 'Motos'], ['carros', 'Carros']].map(([k, n]) => `<button type="button" class="${k === filtroGestor ? 'ativo' : ''}" onclick="filtrarTipoGestor('${k}')">${n}</button>`).join('')}</div>
        <input type="search" class="input-campo" placeholder="Buscar placa..." value="${escHtml(buscaGestor)}" oninput="filtrarPlacaGestor(this.value)" style="margin:0 0 10px;">
        ${tabela}
        <p class="lista-alertas-vazia" id="busca-gestor-vazio" style="display:none;">Nenhuma placa encontrada.</p>
        <p class="nota-gerente">Comparado com ${nomeMes(ant)}. km/L = KM rodado entre abastecimentos seguidos ÷ litros (gasolina e álcool juntos; o álcool rende menos). Linhas em vermelho: média caiu 20% ou mais (só compara com 2+ abastecimentos em cada mês). Saltos acima de ${fmtKm(SALTO_KM_MAX.MOTO)} km (moto) e ${fmtKm(SALTO_KM_MAX.CARRO)} km (carro) são ignorados.</p>
      </div>
      <button type="button" class="btn-principal btn-pdf-rel" onclick="gerarPdfGerenteApp()"><i class="ph ph-file-pdf"></i> Relatório PDF de ${nomeMes(sel)}</button>
      <p class="nota-gerente" style="text-align:center;">Salvo no Drive em Painel Gerente > ano > mês. Todo dia 1º o do mês que fechou é gerado sozinho.</p>`;
    if (buscaGestor) filtrarPlacaGestor(buscaGestor);
}

/* ---------- Lembrete do checklist para o grupo do WhatsApp ---------- */
function montarLembreteWhats() {
    let pend = pendentesSemana(), h = new Date().getHours();
    let saud = h < 12 ? 'Bom dia' : (h < 18 ? 'Boa tarde' : 'Boa noite');
    let ini = inicioDaSemana(), fim = new Date(ini); fim.setDate(ini.getDate() + 6);
    let dm = d => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
    let linha = p => { let v = window.frota[p], n = nomeMotorista(v.motorista); return `• ${p}${n ? ' – ' + n : ''}`; };
    let motos = pend.filter(p => window.frota[p].tipo === 'MOTO'), carros = pend.filter(p => window.frota[p].tipo === 'CARRO');
    return [`🔔 *Lembrete do checklist semanal*`, ``,
        `${saud}, pessoal! 👋`,
        `Passando para lembrar do checklist desta semana (${dm(ini)} a ${dm(fim)}). Ainda não apareceu no sistema o checklist destes veículos:`,
        ...(motos.length ? [``, `🏍️ *Motos*`, ...motos.map(linha)] : []),
        ...(carros.length ? [``, `🚗 *Carros*`, ...carros.map(linha)] : []),
        ``, `É rapidinho: abra o app *Lince Carros e Motos* › *Checklist* e escolha a placa. Se você já fez e o veículo está na lista, é só abrir o app com internet que ele envia sozinho. 😉`,
        ``, `Obrigado! 🙏`].join('\n');
}
async function abrirLembreteWhats() {
    let r = await Swal.fire({ title: 'Lembrete para o grupo', confirmButtonText: '<i class="ph ph-whatsapp-logo"></i> Abrir WhatsApp', denyButtonText: '<i class="ph ph-copy"></i> Copiar', cancelButtonText: 'Fechar',
        showDenyButton: true, showCancelButton: true, confirmButtonColor: '#16a34a', denyButtonColor: '#374151',
        html: `<p style="font-size:12px; color:#6b7280; margin:0 0 8px;">Pode ajustar o texto antes de enviar. No WhatsApp, escolha o grupo do checklist.</p><textarea id="txt-lembrete" class="input-campo txt-lembrete" rows="14">${escHtml(montarLembreteWhats())}</textarea>`,
        preConfirm: () => document.getElementById('txt-lembrete').value, preDeny: () => document.getElementById('txt-lembrete').value });
    if (r.isConfirmed) window.open('https://wa.me/?text=' + encodeURIComponent(r.value), '_blank');
    else if (r.isDenied) {
        let ok = false; try { await navigator.clipboard.writeText(r.value); ok = true; } catch (e) {}
        if (!ok) { let t = document.createElement('textarea'); t.value = r.value; document.body.appendChild(t); t.select(); try { ok = document.execCommand('copy'); } catch (e) {} t.remove(); }
        mostrarToast(ok ? "<i class='ph ph-check-circle'></i> Mensagem copiada: cole no grupo" : "<i class='ph ph-warning'></i> Não deu para copiar", ok ? "#059669" : "#dc2626");
    }
}

/* =========================================================
   FICHA TÉCNICA (ADMIN e GERENTE)
   Semáforos: óleo e rodízio por KM que falta; kit relação e pneus pelo % da vida
   (verde < 60%, amarelo 60–85%, vermelho a partir de 85%). Pneu marcado CARECA no
   último checklist fica vermelho mesmo com pouco KM.
   ========================================================= */
const VIDA_RELACAO_KM = 20000; // vida estimada do kit relação da moto
const ORDEM_COR = { cinza: 0, verde: 1, amar: 2, verm: 3 };
function corPct(pct) { return pct >= 85 ? 'verm' : (pct >= 60 ? 'amar' : 'verde'); }
function piorCor(cores) { return cores.reduce((a, c) => ORDEM_COR[c] > ORDEM_COR[a] ? c : a, 'cinza'); }
function vidaPneuKm(tipo, pos) { return tipo === 'MOTO' ? VIDA_PNEU_MOTO_KM[pos] : VIDA_PNEU_CARRO_KM; }

// Situação de cada pneu: KM rodado desde a troca + estado do último checklist
function pneusDoVeiculo(v) {
    let k = numKm(v.km_atual);
    return posicoesPneu(v.tipo).map((p, i) => {
        let b = baseTrocaPneu(v, p.id), kmT = numKm(b.km), estado = (v.ultimo && v.ultimo.pneus && v.ultimo.pneus[i]) || '';
        let rodado = kmT && k >= kmT ? k - kmT : null, pct = rodado !== null ? Math.round(rodado / vidaPneuKm(v.tipo, p.id) * 100) : null;
        let cor = pct !== null ? corPct(pct) : 'cinza';
        if (/CARECA/.test(estado)) cor = 'verm'; else if (cor === 'cinza' && estado) cor = /NOVO|BOAS/.test(estado) ? 'verde' : 'cinza';
        return { id: p.id, nome: p.n, kmTroca: kmT, data: b.data || '', estado, rodado, pct, cor };
    });
}
function statusVeiculo(v) {
    let k = numKm(v.km_atual), st = {};
    st.oleo = ehEletrico(v) ? null : situacaoPrazo(numKm(v.km_oleo), k, ALERTA_OLEO_KM[v.tipo]);
    if (v.tipo === 'MOTO') {
        let kr = numKm(v.km_relacao), rod = kr && k >= kr ? k - kr : null, pct = rod !== null ? Math.round(rod / VIDA_RELACAO_KM * 100) : null;
        st.relacao = { cor: pct !== null ? corPct(pct) : 'cinza', rodado: rod, pct, km: kr, txt: rod !== null ? `Rodando ${fmtKm(rod)} km` : 'Sem KM da última troca' };
    } else st.rodizio = situacaoPrazo(numKm(v.km_rodizio), k, ALERTA_RODIZIO_KM);
    st.pneusLista = pneusDoVeiculo(v);
    st.pneus = { cor: piorCor(st.pneusLista.map(p => p.cor)) };
    return st;
}
function pill(cor, txt) { return `<span class="pill ${cor}">${escHtml(txt)}</span>`; }
function barraVida(pct) { if (pct === null || pct === undefined) return ''; let c = { verde: 'var(--sem-verde)', amar: 'var(--sem-amar)', verm: 'var(--sem-verm)' }[corPct(pct)]; return `<div class="barra-vida"><span style="width:${Math.min(pct, 100)}%; background:${c};"></span></div>`; }
function linhaFi(rot, val) { return `<div class="fi-linha"><span>${rot}</span><b>${val}</b></div>`; }
function idDrive(url) { let m = String(url || '').match(/\/d\/([\w-]{10,})/) || String(url || '').match(/[?&]id=([\w-]{10,})/); return m ? m[1] : ''; }

let FI = null; // placa aberta na ficha
async function garantirPainel() {
    if (window.painelGestor) return;
    try { window.painelGestor = JSON.parse(localStorage.getItem(CHAVE_PAINEL)); } catch (e) {}
    if (navigator.onLine) { try { let r = await chamarAPI({ acao: 'painel' }); if (r.sucesso) { window.painelGestor = r; try { localStorage.setItem(CHAVE_PAINEL, JSON.stringify(r)); } catch (e) {} } } catch (e) {} }
}
function abrirFicha(placa) {
    if (!podeVerPainel() || !window.frota[placa]) return;
    FI = placa; let v = window.frota[placa];
    document.getElementById('fi-texto-placa').innerText = placa;
    document.getElementById('fi-texto-modelo').innerText = v.modelo ? '· ' + v.modelo : '';
    renderizarFicha();
    esconderTodasTelas(); document.getElementById('tela-ficha').style.display = 'flex';
    if (!window.painelGestor) garantirPainel().then(() => { if (FI === placa && document.getElementById('tela-ficha').style.display === 'flex') renderizarFicha(); });
}

function renderizarFicha() {
    let v = window.frota[FI]; if (!v) return;
    let st = statusVeiculo(v), k = numKm(v.km_atual), moto = v.tipo === 'MOTO', ed = id => `<button type="button" id="btn-editar-${id}" onclick="editarFicha('${id}')"><i class="ph ph-pencil-simple"></i> Editar</button>`;
    let cab = (ic, tit, id) => `<div class="fi-cab"><h3 class="card-titulo"><i class="ph ${ic}"></i> ${tit}</h3>${id ? ed(id) : ''}</div>`;
    let ult = v.ultimo && v.ultimo.data ? `${dataBR(String(v.ultimo.data).slice(0, 10))}${v.ultimo.usuario ? ' · ' + escHtml(v.ultimo.usuario) : ''}` : 'nenhum ainda';
    let ua = v.ult_abast || {}, mesAt = chaveMesDe(new Date());
    let M = (window.painelGestor && window.painelGestor.mensal) || null, vm = M && M[mesAt] && M[mesAt].veiculos[FI];

    // Óleo
    let oleo = ehEletrico(v) ? `${cab('ph-drop', 'Óleo')}<p class="nota-gerente" style="margin:0;">Veículo elétrico: não tem troca de óleo.</p>`
        : `${cab('ph-drop', 'Óleo', 'oleo')}${linhaFi('KM atual', fmtKm(k) + ' km')}${linhaFi('Próxima troca', v.km_oleo ? fmtKm(v.km_oleo) + ' km' : '—')}${linhaFi('Status troca', pill(st.oleo.cor, st.oleo.txt))}`;
    // Kit relação
    let rel = moto ? `<div class="card">${cab('ph-link-simple', 'Kit Relação', 'relacao')}${linhaFi('KM última troca', st.relacao.km ? fmtKm(st.relacao.km) + ' km' : '—')}${linhaFi('Status troca', pill(st.relacao.cor, st.relacao.txt))}${barraVida(st.relacao.pct)}${st.relacao.pct !== null ? `<p class="nota-gerente" style="margin:4px 0 0;">${st.relacao.pct}% da vida estimada (${fmtKm(VIDA_RELACAO_KM)} km)</p>` : ''}</div>` : '';
    // Pneus
    const ROT_COR = { verde: 'Em dia', amar: 'Atenção', verm: 'Perto do fim', cinza: 'Sem dados' };
    let pneus = st.pneusLista.map(p => `<div class="fi-pneu"><div class="fi-pneu-tit"><b>${p.nome}</b>${pill(p.cor, /CARECA/.test(p.estado) ? 'Careca' : ROT_COR[p.cor])}</div>
        ${linhaFi('Estado (último checklist)', p.estado ? (ESTADOS_PNEU.find(e => e.v === p.estado) || { t: p.estado }).t : '—')}${linhaFi('Data troca', p.data ? dataBR(p.data) : '—')}${linhaFi('KM troca', p.kmTroca ? fmtKm(p.kmTroca) + ' km' : '—')}${linhaFi('Status', p.rodado !== null ? `${fmtKm(p.rodado)} km rodados` : '—')}${barraVida(p.pct)}</div>`).join('');
    let rod = !moto ? `<div class="fi-pneu fi-rodizio"><div class="fi-pneu-tit"><b><i class="ph ph-arrows-clockwise"></i> Rodízio</b>${pill(st.rodizio.cor, st.rodizio.falta > 0 ? `Falta ${fmtKm(st.rodizio.falta)} km` : st.rodizio.txt)}</div>${linhaFi('Próximo rodízio (KM)', v.km_rodizio ? fmtKm(v.km_rodizio) + ' km' : '—')}</div>` : '';
    // Média por mês (últimos 6)
    let mediaMes = '<p class="nota-gerente" style="margin:0;"><i class="ph ph-spinner ph-spin"></i> Carregando...</p>';
    if (M) {
        let meses = []; let m = mesAt; for (let i = 0; i < 6; i++) { meses.push(m); m = mesAnteriorDe(m); }
        let linhas = meses.map(mm => { let x = M[mm] && M[mm].veiculos[FI]; return x ? { mm, lt: x.gasolina + x.alcool, gas: x.gasolina, alc: x.alcool, km: x.km, media: x.lp ? x.km / x.lp : 0 } : null; }).filter(Boolean);
        mediaMes = linhas.length ? `<table class="tabela-consumo"><thead><tr><th>Mês</th><th class="num">Litros</th><th class="num">KM</th><th class="num">km/L</th></tr></thead><tbody>${linhas.map((l, i) => `<tr><td><b>${nomeMes(l.mm)}</b>${l.gas && l.alc ? `<small>G ${fmtLitros(l.gas)} · A ${fmtLitros(l.alc)}</small>` : `<small>${l.alc ? 'álcool' : 'gasolina'}</small>`}</td><td class="num">${fmtLitros(l.lt)}</td><td class="num">${l.km ? fmtKm(l.km) : '—'}</td><td class="num"><b>${fmtKmL(l.media)}</b>${linhas[i + 1] ? `<small>${variacao(l.media, linhas[i + 1].media, false)}</small>` : ''}</td></tr>`).join('')}</tbody></table>`
            : '<p class="nota-gerente" style="margin:0;">Sem abastecimentos nos últimos 6 meses.</p>';
    }
    // Fotos
    let foto = (url, rot) => { let id = idDrive(url); return `<div class="fi-foto"><span>${rot}</span>${id ? `<a href="${escHtml(url)}" target="_blank" rel="noopener"><img src="https://drive.google.com/thumbnail?id=${id}&sz=w600" alt="${rot}" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'foto-placeholder',textContent:'Abrir foto'}))"></a>` : '<div class="foto-placeholder">Aguardando foto...</div>'}</div>`; };
    let mesFoto = v.mes_foto ? (v.mes_foto === mesAt ? 'deste mês' : 'de ' + nomeMes(v.mes_foto)) : '';

    document.getElementById('conteudo-ficha').innerHTML = `
    <div class="card">${cab('ph-clipboard-text', 'Dados Básicos', 'dados')}
        ${linhaFi('Tipo', moto ? 'Moto' : 'Carro')}${linhaFi('Modelo', escHtml(v.modelo || '—'))}${linhaFi('Motorista', escHtml(v.motorista || '—'))}${linhaFi('KM atual', k ? fmtKm(k) + ' km' : '—')}${linhaFi('Último checklist', ult)}</div>
    <div class="card">${oleo}</div>
    ${rel}
    <div class="card">${cab('ph-tire', 'Pneus', 'pneus')}${pneus}${rod}</div>
    <div class="card">${cab('ph-gas-pump', 'Abastecimento')}
        ${ua.data ? `${linhaFi('Último', dataHoraBR(ua.data))}${linhaFi('KM', fmtKm(ua.km))}${ua.litros ? linhaFi('Litros', fmtLitros(ua.litros) + ' L · ' + ((COMBUSTIVEIS.find(c => c.v === ua.combustivel) || {}).t || ua.combustivel || '')) : ''}${ua.media ? linhaFi('Média', fmtMedia(ua.media) + ' km/L') : ''}` : '<p class="nota-gerente" style="margin:0 0 8px;">Nenhum abastecimento registrado.</p>'}
        ${vm ? `<div class="fi-mes">${linhaFi('Gasto no mês', `${fmtLitros(vm.gasolina + vm.alcool)} L`)}${vm.gasolina && vm.alcool ? linhaFi('', `G ${fmtLitros(vm.gasolina)} · A ${fmtLitros(vm.alcool)}`) : ''}${linhaFi('Média do mês', fmtKmL(vm.lp ? vm.km / vm.lp : 0) + ' km/L')}</div>` : ''}</div>
    <div class="card">${cab('ph-chart-bar', 'Média de combustível por mês')}${mediaMes}</div>
    <div class="card">${cab('ph-camera', 'Fotos do Mês')}${mesFoto ? `<p class="nota-gerente" style="margin:-6px 0 8px;">Fotos ${mesFoto}</p>` : ''}<div class="fi-fotos">${foto(v.foto_lateral, 'Lateral')}${foto(v.foto_traseira, 'Traseira')}</div></div>
    <div class="card">${cab('ph-file-pdf', 'Documentação')}${v.link_documento ? `<a class="btn-principal fi-doc" href="${escHtml(v.link_documento)}" target="_blank" rel="noopener"><i class="ph ph-download-simple"></i> Abrir PDF do Documento</a>` : '<p class="nota-gerente" style="margin:0;">Sem documento cadastrado (coluna link_documento).</p>'}</div>`;
}

/* ---------- Edição (ADMIN e GERENTE) ---------- */
function campoSw(id, rot, tipo, valor, extra) { return `<label class="swal-campo-label">${rot}</label><input id="${id}" type="${tipo}" ${tipo === 'number' ? 'inputmode="numeric"' : ''} class="swal2-input swal-campo" value="${escHtml(valor == null ? '' : valor)}" ${extra || ''}>`; }
async function editarFicha(secao) {
    let v = window.frota[FI], k = numKm(v.km_atual), html = '', titulo = '', pre;
    let erro = m => { Swal.showValidationMessage(m); return false; };
    if (secao === 'dados') {
        titulo = 'Dados Básicos';
        html = `${campoSw('ed-mot', 'Motorista', 'text', v.motorista, 'list="lista-mot-ed" placeholder="Ex: 216 - Elder"')}<datalist id="lista-mot-ed">${(window.listaMotoristas || []).map(m => `<option value="${escHtml(m)}">`).join('')}</datalist>${campoSw('ed-km', 'KM atual', 'number', k || '')}<p class="nota-gerente" style="text-align:left;">Diminuir o KM só para corrigir erro de digitação.</p>`;
        pre = () => { let mot = document.getElementById('ed-mot').value.replace(/["<>]/g, '').trim(), km = numKm(document.getElementById('ed-km').value); if (!km) return erro('Informe o KM atual.'); return { motorista: mot, km_atual: km }; };
    } else if (secao === 'oleo') {
        titulo = 'Óleo'; html = `${campoSw('ed-oleo', 'Próxima troca (KM)', 'number', numKm(v.km_oleo) || '')}<p class="nota-gerente" style="text-align:left;">KM atual: ${fmtKm(k)}. Pode ser menor (fica vencido).</p>`;
        pre = () => ({ km_oleo: numKm(document.getElementById('ed-oleo').value) });
    } else if (secao === 'relacao') {
        titulo = 'Kit Relação'; html = `${campoSw('ed-rel', 'KM da última troca', 'number', numKm(v.km_relacao) || '')}<p class="nota-gerente" style="text-align:left;">KM atual: ${fmtKm(k)}.</p>`;
        pre = () => { let n = numKm(document.getElementById('ed-rel').value); if (k && n > k) return erro(`Não pode ser maior que o KM atual (${fmtKm(k)}).`); return { km_relacao: n }; };
    } else if (secao === 'pneus') {
        titulo = 'Pneus';
        html = posicoesPneu(v.tipo).map(p => { let b = baseTrocaPneu(v, p.id); return `<p class="ed-sub">${p.n}</p><div class="ed-duas"><div>${campoSw('ed-km-' + p.id, 'KM troca', 'number', numKm(b.km) || '')}</div><div>${campoSw('ed-dt-' + p.id, 'Data troca', 'date', b.data || '', `max="${hojeISO()}"`)}</div></div>`; }).join('')
            + (v.tipo === 'CARRO' ? `<p class="ed-sub">Rodízio</p>${campoSw('ed-rod', 'Próximo rodízio (KM)', 'number', numKm(v.km_rodizio) || '')}` : '');
        pre = () => {
            let pneus = {};
            for (let p of posicoesPneu(v.tipo)) {
                let km = numKm(document.getElementById('ed-km-' + p.id).value), dt = document.getElementById('ed-dt-' + p.id).value;
                if (k && km > k) return erro(`${p.n}: KM da troca maior que o KM atual (${fmtKm(k)}).`);
                pneus[p.id] = { km, data: dt };
            }
            let r = { pneus }; if (v.tipo === 'CARRO') r.km_rodizio = numKm(document.getElementById('ed-rod').value);
            return r;
        };
    }
    let r = await Swal.fire({ title: `Editar ${titulo}`, html: `<div class="ed-form">${html}</div>`, showCancelButton: true, confirmButtonText: 'Salvar', cancelButtonText: 'Cancelar', confirmButtonColor: '#1a4d2e', focusConfirm: false, preConfirm: pre });
    if (!r.isConfirmed) return;
    let campos = r.value;
    if (secao === 'dados' && k && campos.km_atual < k) {
        let c = await Swal.fire({ icon: 'warning', title: 'Diminuir o KM?', html: `De <b>${fmtKm(k)}</b> para <b style="color:#dc2626">${fmtKm(campos.km_atual)}</b>.<br>Use só para corrigir erro de digitação.`, showCancelButton: true, confirmButtonText: 'Corrigir mesmo', cancelButtonText: 'Cancelar', confirmButtonColor: '#dc2626' });
        if (!c.isConfirmed) return;
    }
    let pl = { acao: 'salvar_ficha', tipo: v.tipo, placa: FI, campos };
    if (!(await adicionarNaFila(pl))) return;
    // aplica no celular na hora
    if ('motorista' in campos) v.motorista = campos.motorista;
    if ('km_atual' in campos) v.km_atual = campos.km_atual;
    if ('km_oleo' in campos) v.km_oleo = campos.km_oleo;
    if ('km_relacao' in campos) v.km_relacao = campos.km_relacao;
    if ('km_rodizio' in campos) v.km_rodizio = campos.km_rodizio;
    for (let pos in (campos.pneus || {})) gravarTrocaPneuLocal(v, pos, { km: campos.pneus[pos].km, data: campos.pneus[pos].data });
    salvarCacheLocal();
    if (document.getElementById('tela-ficha').style.display === 'flex') renderizarFicha();
    if (document.getElementById('tela-problemas').style.display === 'flex') renderizarProblemas();
    renderizarTileProblemas();
    let res = await aguardarEnvio(pl._localId, 'ficha');
    if (res === 'enviado') { Swal.close(); mostrarToast("<i class='ph ph-check-circle'></i> Ficha atualizada na planilha", "#059669"); }
    else Swal.fire({ icon: res === 'segundo_plano' ? 'info' : 'warning', title: 'Alteração guardada', html: res === 'offline' ? 'Sem internet: vai para a planilha quando o sinal voltar.' : (res === 'segundo_plano' ? 'Sinal lento: o envio continua em segundo plano (veja o aviso no topo).' : 'Ainda não confirmada. O app continua tentando (veja o aviso no topo).'), confirmButtonColor: '#1a4d2e' });
}

/* =========================================================
   ALERTAS DA FROTA (menu, ADMIN e GERENTE) — igual ao app de caminhões
   Óleos e Rodízio: pelo KM que falta. Kit Relação e Pneus: pelo % da vida
   (amarelo a partir de 60%, vermelho a partir de 85%; pneu CARECA no último checklist = vermelho).
   ========================================================= */
const ALERTAS = {
    oleo: { nome: 'Óleos', icone: 'ph-drop', secao: 'oleo', verbo: ['vencido', 'vencidos', 'a vencer'] },
    relacao: { nome: 'Kit Relação', icone: 'ph-link-simple', secao: 'relacao', verbo: ['para trocar', 'para trocar', 'em atenção'] },
    pneus: { nome: 'Pneus', icone: 'ph-tire', secao: 'pneus', verbo: ['para trocar', 'para trocar', 'em atenção'] },
    rodizio: { nome: 'Rodízio', icone: 'ph-arrows-clockwise', secao: 'pneus', verbo: ['vencido', 'vencidos', 'a vencer'] },
    documentos: { nome: 'Licenc. e IPVA', icone: 'ph-identification-card', secao: 'documentos', verbo: ['vencido', 'vencidos', 'a vencer'] }
};
const NIVEL_DA_COR = { verm: 'vencido', amar: 'alerta', verde: 'ok', cinza: 'sem' };
let alertaAberto = null, filtroAlertaAtual = 'atencao';

function itensDoAlerta(tipo) {
    const peso = { vencido: 0, alerta: 1, ok: 2, sem: 3 };
    if (tipo === 'documentos') return itensDocumentos();
    let itens = [];
    Object.keys(window.frota).forEach(p => {
        let v = window.frota[p], k = numKm(v.km_atual), st = statusVeiculo(v);
        if (tipo === 'oleo' && st.oleo) {
            let s = st.oleo; itens.push({ placa: p, nivel: NIVEL_DA_COR[s.cor], ordem: s.falta === null ? 0 : s.falta, texto: s.falta === null ? 'Sem KM da próxima troca' : (s.falta > 0 ? (s.cor === 'verde' ? 'Em dia · faltam ' : 'Faltam ') + fmtKm(s.falta) + ' km' : s.txt), detalhe: `KM atual ${fmtKm(k)}${v.km_oleo ? ' · Troca em ' + fmtKm(v.km_oleo) : ''}` });
        }
        if (tipo === 'relacao' && st.relacao) {
            let r = st.relacao; itens.push({ placa: p, nivel: NIVEL_DA_COR[r.cor], ordem: -(r.pct || 0), texto: r.rodado === null ? 'Sem KM da última troca' : `Rodando ${fmtKm(r.rodado)} km · ${r.pct}% da vida`, detalhe: r.km ? `Trocado com ${fmtKm(r.km)} km · KM atual ${fmtKm(k)}` : '' });
        }
        if (tipo === 'pneus') st.pneusLista.forEach(pn => itens.push({ placa: p, sub: pn.nome.replace('Pneu ', ''), nivel: NIVEL_DA_COR[pn.cor], ordem: -(pn.pct || 0),
            texto: /CARECA/.test(pn.estado) ? 'Marcado CARECA no último checklist' : (pn.rodado === null ? (pn.estado ? 'Sem KM da troca · último checklist: ' + ((ESTADOS_PNEU.find(e => e.v === pn.estado) || {}).t || pn.estado) : 'Sem KM da troca') : `${fmtKm(pn.rodado)} km rodados · ${pn.pct}% da vida`),
            detalhe: pn.kmTroca ? `Trocado ${pn.data ? 'em ' + dataBR(pn.data) + ' ' : ''}com ${fmtKm(pn.kmTroca)} km` : '' }));
        if (tipo === 'rodizio' && st.rodizio) {
            let s = st.rodizio; itens.push({ placa: p, nivel: NIVEL_DA_COR[s.cor], ordem: s.falta === null ? 0 : s.falta, texto: s.falta === null ? 'Sem KM do próximo rodízio' : (s.falta > 0 ? (s.cor === 'verde' ? 'Em dia · faltam ' : 'Faltam ') + fmtKm(s.falta) + ' km' : s.txt), detalhe: `KM atual ${fmtKm(k)}${v.km_rodizio ? ' · Rodízio em ' + fmtKm(v.km_rodizio) : ''}` });
        }
    });
    return itens.sort((a, b) => (peso[a.nivel] - peso[b.nivel]) || (a.ordem - b.ordem) || a.placa.localeCompare(b.placa));
}

function renderizarAlertas() {
    let painel = document.getElementById('painel-alertas'), grid = document.getElementById('grid-alertas'); if (!painel) return;
    painel.style.display = podeVerPainel() ? 'block' : 'none'; if (!podeVerPainel()) return;
    if (!Object.keys(window.frota).length) { grid.innerHTML = `<p class="lista-alertas-vazia" style="grid-column:1/-1;">Sincronize para carregar os alertas.</p>`; document.getElementById('alertas-resumo').textContent = ''; return; }
    let totV = 0, totA = 0;
    grid.innerHTML = Object.keys(ALERTAS).map(tipo => {
        let a = ALERTAS[tipo], it = itensDoAlerta(tipo), c = { vencido: 0, alerta: 0, ok: 0, sem: 0 }; it.forEach(i => c[i.nivel]++);
        totV += c.vencido; totA += c.alerta;
        let nivel = c.vencido ? 'vencido' : (c.alerta ? 'alerta' : (c.ok ? 'ok' : 'sem'));
        let status = c.vencido ? `${c.vencido} ${c.vencido > 1 ? a.verbo[1] : a.verbo[0]}` : (c.alerta ? `${c.alerta} ${a.verbo[2]}` : (c.ok ? 'Tudo em dia' : 'Sem registros'));
        return `<button type="button" class="card-alerta nivel-${nivel}" onclick="abrirModalAlertas('${tipo}')">
            <div class="card-alerta-topo"><span class="card-alerta-icone"><i class="ph ${a.icone}"></i></span><div><div class="card-alerta-nome">${a.nome}</div><div class="card-alerta-status">${status}</div></div></div>
            <div class="semaforo" aria-label="Vermelho ${c.vencido}, amarelo ${c.alerta}, verde ${c.ok}">
                <div class="semaforo-luz verm${c.vencido ? ' acesa' : ''}"><span></span><b>${c.vencido}</b></div>
                <div class="semaforo-luz amar${c.alerta ? ' acesa' : ''}"><span></span><b>${c.alerta}</b></div>
                <div class="semaforo-luz verde${c.ok ? ' acesa' : ''}"><span></span><b>${c.ok}</b></div>
            </div>
            ${c.sem ? `<div class="card-alerta-sem">${c.sem} sem registro</div>` : ''}
        </button>`;
    }).join('');
    document.getElementById('alertas-resumo').innerHTML = (totV || totA) ? `<span style="color:var(--sem-verm)">${totV} vermelho${totV !== 1 ? 's' : ''}</span> · <span style="color:#b45309">${totA} em atenção</span>` : '<span style="color:var(--sem-verde)">Tudo em dia</span>';
}

function abrirModalAlertas(tipo) {
    alertaAberto = tipo;
    let it = itensDoAlerta(tipo);
    filtroAlertaAtual = it.some(i => i.nivel === 'vencido' || i.nivel === 'alerta') ? 'atencao' : 'todos';
    document.getElementById('modal-alertas-titulo').innerHTML = `<i class="ph ${ALERTAS[tipo].icone}"></i> ${ALERTAS[tipo].nome}`;
    renderizarListaAlertas();
    document.getElementById('modal-alertas').style.display = 'flex';
}
function fecharModalAlertas() { document.getElementById('modal-alertas').style.display = 'none'; alertaAberto = null; }
function filtrarAlertas(f) { filtroAlertaAtual = f; renderizarListaAlertas(); }
function renderizarListaAlertas() {
    if (!alertaAberto) return;
    let a = ALERTAS[alertaAberto], it = itensDoAlerta(alertaAberto), c = { vencido: 0, alerta: 0, ok: 0, sem: 0 }; it.forEach(i => c[i.nivel]++);
    let verm = a.verbo[0] === 'vencido' ? 'Vencidos' : 'Para trocar', amar = a.verbo[2] === 'a vencer' ? 'A vencer' : 'Atenção';
    let filtros = [['atencao', `Atenção (${c.vencido + c.alerta})`], ['vencido', `${verm} (${c.vencido})`], ['alerta', `${amar} (${c.alerta})`], ['ok', `Em dia (${c.ok})`], ['sem', `Sem registro (${c.sem})`], ['todos', `Todos (${it.length})`]]
        .filter(f => f[0] === 'todos' || f[0] === 'atencao' || c[f[0]] > 0);
    document.getElementById('filtro-alertas').innerHTML = filtros.map(f => `<button type="button" class="${f[0] === filtroAlertaAtual ? 'ativo' : ''}" onclick="filtrarAlertas('${f[0]}')">${f[1]}</button>`).join('');
    let vis = it.filter(i => filtroAlertaAtual === 'todos' || (filtroAlertaAtual === 'atencao' ? (i.nivel === 'vencido' || i.nivel === 'alerta') : i.nivel === filtroAlertaAtual));
    let lista = document.getElementById('lista-alertas');
    if (!vis.length) { lista.innerHTML = `<div class="lista-alertas-vazia"><i class="ph-fill ph-check-circle" style="color:var(--sem-verde); font-size:28px; display:block; margin:0 auto 6px;"></i>Nenhum veículo nesta lista.</div>`; return; }
    lista.innerHTML = vis.map(i => {
        let v = window.frota[i.placa] || {}, sub = [v.modelo, nomeMotorista(v.motorista)].filter(Boolean).map(escHtml).join(' · ');
        return `<div class="item-alerta ${i.nivel}"><span class="bolinha"></span><div class="item-alerta-info"><b>${escHtml(i.placa)}${i.sub ? ` <span class="tag-oleo">${escHtml(i.sub)}</span>` : ''}</b><small class="txt-status">${escHtml(i.texto)}</small>${i.detalhe ? `<small>${escHtml(i.detalhe)}</small>` : ''}${sub ? `<small>${sub}</small>` : ''}</div><button type="button" class="btn-atualizar-alerta" onclick="atualizarItemAlerta('${escHtml(i.placa)}')"><i class="ph ph-pencil-simple"></i>${i.nivel === 'sem' ? 'Cadastrar' : 'Atualizar'}</button></div>`;
    }).join('');
}
// "Atualizar" abre a mesma edição da Ficha Técnica (fica registrada no Log_Edicoes_Ficha)
async function atualizarItemAlerta(placa) {
    let tipo = alertaAberto; if (!tipo || !window.frota[placa]) return;
    document.getElementById('modal-alertas').style.display = 'none'; // o pop-up de edição fica por cima
    FI = placa;
    if (tipo === 'documentos') await editarDocumento(placa); else await editarFicha(ALERTAS[tipo].secao);
    alertaAberto = tipo; renderizarAlertas(); renderizarListaAlertas();
    document.getElementById('modal-alertas').style.display = 'flex';
}

/* =========================================================
   LICENCIAMENTO E IPVA (aba "Documentos")
   licenciamento_ano / ipva_ano = ano do último pago. Vencimento do próximo pelo FINAL DA PLACA
   (calendário de SP, carros e motos). Semáforo: vermelho = vencido · amarelo = até 30 dias · verde = em dia.
   Todos veem; só ADMIN e GERENTE atualizam.
   ========================================================= */
const LIMITE_DOC_DIAS = 30;
const DOC_SUBS = { licenciamento: 'Licenciamento', ipva: 'IPVA' };
const LIC_MES = { 1: 7, 2: 7, 3: 8, 4: 8, 5: 9, 6: 9, 7: 10, 8: 10, 9: 11, 0: 12 };              // licenciamento: mês pelo final (paga até o último dia)
const IPVA_DIA_JAN = { 1: 12, 2: 13, 3: 14, 4: 15, 5: 16, 6: 19, 7: 20, 8: 21, 9: 22, 0: 23 };  // IPVA: dia de janeiro pelo final (confira todo ano na Sefaz-SP)
let filtroDocs = 'atencao', buscaDocs = '';
function finalPlaca(p) { let m = String(p || '').match(/(\d)[^\d]*$/); return m ? +m[1] : null; }
function diasAte(d) { let h = new Date(); h.setHours(0, 0, 0, 0); return Math.round((d.getTime() - h.getTime()) / 86400000); }
function txtDias(n) { return n === 1 ? '1 dia' : n + ' dias'; }
function fmtDataCurta(d) { return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`; }
function vencimentoDoc(sub, placa, ano) {
    let f = finalPlaca(placa); if (f === null || !ano) return null;
    return sub === 'licenciamento' ? new Date(ano, LIC_MES[f], 0) : new Date(ano, 0, IPVA_DIA_JAN[f]);
}
function statusDoc(placa, sub) {
    let d = (window.documentos || {})[placa] || {}, ult = sub === 'licenciamento' ? d.lic_ano : d.ipva_ano;
    if (!ult) return { nivel: 'sem', ordem: 0, nome: DOC_SUBS[sub], texto: 'sem o ano do último pago', detalhe: '' };
    let prox = ult + 1, v = vencimentoDoc(sub, placa, prox);
    if (!v) return { nivel: 'sem', ordem: 0, nome: DOC_SUBS[sub], texto: 'placa sem número final', detalhe: '' };
    let n = diasAte(v), base = { nome: `${DOC_SUBS[sub]} ${prox}`, ordem: n, detalhe: `Vence ${fmtDataCurta(v)} (final ${finalPlaca(placa)})` };
    if (n < 0) return Object.assign(base, { nivel: 'vencido', texto: `vencido há ${txtDias(-n)}` });
    if (n <= LIMITE_DOC_DIAS) return Object.assign(base, { nivel: 'alerta', texto: n === 0 ? 'vence hoje' : `faltam ${txtDias(n)}` });
    return Object.assign(base, { nivel: 'ok', texto: `faltam ${txtDias(n)}` });
}
function placasDocs() { return [...new Set(Object.keys(window.documentos || {}).concat(Object.keys(window.frota || {})))].filter(p => window.frota[p] || (window.documentos || {})[p]).sort(); }
// usado também pelo card "Licenc. e IPVA" dos Alertas da Frota
function itensDocumentos() {
    const peso = { vencido: 0, alerta: 1, ok: 2, sem: 3 };
    return placasDocs().flatMap(p => Object.keys(DOC_SUBS).map(sub => { let s = statusDoc(p, sub); return { placa: p, sub: s.nome, nivel: s.nivel, ordem: s.ordem, texto: s.texto.charAt(0).toUpperCase() + s.texto.slice(1), detalhe: s.detalhe }; }))
        .sort((a, b) => (peso[a.nivel] - peso[b.nivel]) || (a.ordem - b.ordem) || a.placa.localeCompare(b.placa));
}
function piorDoc(p) { let s = Object.keys(DOC_SUBS).map(sub => statusDoc(p, sub).nivel); return s.includes('vencido') ? 'vencido' : s.includes('alerta') ? 'alerta' : s.includes('sem') ? 'sem' : 'ok'; }

function abrirDocumentos() { if (!podeVerPainel()) return; esconderTodasTelas(); document.getElementById('tela-documentos').style.display = 'flex'; renderizarDocumentos(); window.scrollTo(0, 0); }
function filtrarDocs(f) { filtroDocs = f; renderizarDocumentos(); }
function buscarDocs(v) { buscaDocs = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); document.querySelectorAll('#lista-docs .card-doc').forEach(el => { el.style.display = !buscaDocs || el.dataset.placa.includes(buscaDocs) ? '' : 'none'; }); }
function renderizarDocumentos() {
    let alvo = document.getElementById('conteudo-documentos'); if (!alvo) return;
    let placas = placasDocs();
    if (!placas.length) { alvo.innerHTML = `<div class="card"><p class="lista-alertas-vazia">Sincronize para carregar os veículos.</p></div>`; return; }
    let c = { vencido: 0, alerta: 0, ok: 0, sem: 0 }; itensDocumentos().forEach(i => c[i.nivel]++);
    const peso = { vencido: 0, alerta: 1, sem: 2, ok: 3 };
    let lista = placas.map(p => ({ p, n: piorDoc(p), ordem: Math.min(...Object.keys(DOC_SUBS).map(sub => { let s = statusDoc(p, sub); return s.nivel === 'sem' ? 99999 : s.ordem; })) }))
        .filter(x => filtroDocs === 'todos' || (filtroDocs === 'atencao' ? (x.n === 'vencido' || x.n === 'alerta') : x.n === filtroDocs))
        .sort((a, b) => (peso[a.n] - peso[b.n]) || (a.ordem - b.ordem) || a.p.localeCompare(b.p));
    let filtros = [['atencao', `Atenção (${placas.filter(p => ['vencido', 'alerta'].includes(piorDoc(p))).length})`], ['todos', `Todos (${placas.length})`], ['sem', `Sem ano (${placas.filter(p => piorDoc(p) === 'sem').length})`]];
    alvo.innerHTML = `
      <div class="kpis">
        <div class="kpi"><small>Vencidos</small><b style="color:var(--sem-verm)">${c.vencido}</b><span class="var neutro">&nbsp;</span></div>
        <div class="kpi"><small>Vencem em 30 dias</small><b style="color:#b45309">${c.alerta}</b><span class="var neutro">&nbsp;</span></div>
        <div class="kpi"><small>Em dia</small><b style="color:var(--sem-verde)">${c.ok}</b><span class="var neutro">${c.sem ? c.sem + ' sem ano' : '&nbsp;'}</span></div>
      </div>
      <div class="filtro-grupos">${filtros.map(f => `<button type="button" class="${f[0] === filtroDocs ? 'ativo' : ''}" onclick="filtrarDocs('${f[0]}')">${f[1]}</button>`).join('')}</div>
      <input type="search" class="input-campo" placeholder="Buscar placa..." value="${escHtml(buscaDocs)}" oninput="buscarDocs(this.value)" style="margin-bottom:12px;">
      <div id="lista-docs">${lista.length ? lista.map(x => htmlCardDoc(x.p)).join('') : `<div class="card"><p class="lista-alertas-vazia"><i class="ph-fill ph-check-circle" style="color:var(--sem-verde); font-size:28px; display:block; margin:0 auto 6px;"></i>Nenhum veículo nesta lista.</p></div>`}</div>
      <p class="nota-gerente">Vencimento pelo final da placa (calendário de SP). Licenciamento: julho (final 1-2) a dezembro (final 0). IPVA: janeiro, dia conforme o final. Amarelo = vence em até ${LIMITE_DOC_DIAS} dias.</p>`;
    if (buscaDocs) buscarDocs(buscaDocs);
}
function htmlCardDoc(p) {
    let v = (window.frota || {})[p] || {}, f = finalPlaca(p);
    let linha = sub => { let s = statusDoc(p, sub); return `<div class="doc-linha ${s.nivel}"><span class="bolinha"></span><div><b>${s.nome}</b><span class="txt-status">: ${s.texto}</span></div></div>`; };
    return `<div class="card card-doc" data-placa="${escHtml(p)}">
        <div class="card-doc-topo"><div><b class="card-doc-placa">${escHtml(p)}</b><small>${escHtml(v.modelo || '')}${v.modelo ? ' · ' : ''}final ${f ?? '?'}</small></div>
        ${podeVerPainel() ? `<button type="button" class="btn-atualizar-alerta" onclick="editarDocumento('${escHtml(p)}')"><i class="ph ph-pencil-simple"></i>Atualizar</button>` : ''}</div>
        ${linha('licenciamento')}${linha('ipva')}</div>`;
}

async function editarDocumento(placa) {
    if (!podeVerPainel()) return false;
    let d = Object.assign({}, (window.documentos || {})[placa] || {}), anoAtual = new Date().getFullYear();
    const campo = (id, rot, val) => `<label class="swal-campo-label">${rot}</label>
        <input id="${id}" type="number" inputmode="numeric" min="2000" max="2100" class="swal2-input swal-campo" value="${val || ''}" placeholder="Ex: ${anoAtual}">
        <button type="button" class="btn-sugestao-km" onclick="let e=document.getElementById('${id}'); e.value=(parseInt(e.value,10)||${anoAtual - 1})+1;">Paguei o próximo (+1 ano)</button>`;
    let r = await Swal.fire({
        title: `${escHtml(placa)} · Licenciamento e IPVA`, showCancelButton: true, confirmButtonText: 'Salvar', cancelButtonText: 'Cancelar', confirmButtonColor: '#1a4d2e', focusConfirm: false,
        html: `<div style="text-align:left"><p style="font-size:13px; color:#6b7280; margin:0 0 6px;">Informe só o <b>ano</b> do último pagamento. O vencimento vem pelo final da placa (<b>${finalPlaca(placa) ?? '?'}</b>).</p>
          ${campo('sw-lic', 'Ano do último licenciamento', d.lic_ano)}<div style="height:10px"></div>${campo('sw-ipva', 'Ano do último IPVA pago', d.ipva_ano)}</div>`,
        preConfirm: () => {
            let la = parseInt(document.getElementById('sw-lic').value, 10) || 0, ia = parseInt(document.getElementById('sw-ipva').value, 10) || 0;
            if ((la && (la < 2000 || la > anoAtual + 1)) || (ia && (ia < 2000 || ia > anoAtual + 1))) { Swal.showValidationMessage('Ano inválido'); return false; }
            return { lic_ano: la, ipva_ano: ia };
        }
    });
    if (!r.isConfirmed || !r.value) return false;
    let pl = Object.assign({ acao: 'salvar_documento', placa, modelo: (window.frota[placa] || {}).modelo || '' }, r.value);
    if (!(await adicionarNaFila(pl))) return false;
    window.documentos = window.documentos || {}; window.documentos[placa] = r.value;
    salvarCacheLocal();
    if (document.getElementById('tela-problemas').style.display === 'flex') renderizarProblemas();
    renderizarTileProblemas();
    if (document.getElementById('tela-documentos').style.display === 'flex') renderizarDocumentos();
    renderizarAlertas();
    mostrarToast(`<i class='ph ph-check-circle'></i> Licenciamento/IPVA de ${escHtml(placa)} atualizado`, "#059669");
    return true;
}


/* =========================================================
   PROBLEMAS ENCONTRADOS + PLANO DE AÇÃO (ADMIN e GERENTE) — igual ao app de caminhões
   Agrupado por placa. Vem do último checklist (itens e observação), da ficha (óleo, relação,
   pneus, rodízio), do Licenc. e IPVA e de KM com cara de erro (para o gestor corrigir).
   O plano de ação fica na aba "Plano_Acao": Data, Solução / plano de ação, Prioridade, Status e Prazo.
   ========================================================= */
const CAT_PROB = { km: 'KM com erro', itens: 'Itens do checklist', oleo: 'Troca de óleo', relacao: 'Kit relação', pneus: 'Pneus', rodizio: 'Rodízio', documentos: 'Licenciamento e IPVA', obs: 'Observações' };
const ICONE_PROB = { km: 'ph-gauge', itens: 'ph-list-checks', oleo: 'ph-drop', relacao: 'ph-link-simple', pneus: 'ph-tire', rodizio: 'ph-arrows-clockwise', documentos: 'ph-identification-card', obs: 'ph-chat-text' };
const SUGESTAO_PROB = {
    km: 'Conferir o KM no painel do veículo e corrigir na ficha técnica.',
    itens: 'Providenciar o reparo/reposição do item e conferir no próximo checklist.',
    oleo: 'Agendar a troca de óleo e, depois de trocar, atualizar o KM da próxima troca.',
    relacao: 'Agendar a troca do kit relação e registrar o KM da troca na ficha.',
    pneus: 'Programar a troca do pneu e registrar KM e data da troca na ficha.',
    rodizio: 'Fazer o rodízio dos pneus e atualizar o KM do próximo rodízio.',
    documentos: 'Emitir a guia e pagar antes do vencimento; depois marcar como pago em Licenc. e IPVA.',
    obs: 'Conversar com o motorista, avaliar o ponto relatado e definir a solução.'
};
const SECAO_FICHA_PROB = { oleo: 'oleo', relacao: 'relacao', pneus: 'pneus', rodizio: 'pneus' }; // botão "Corrigir" abre esta parte da ficha
const CATS_CONDICAO = ['km', 'oleo', 'relacao', 'pneus', 'rodizio', 'documentos']; // somem sozinhos quando o dado é corrigido
const ITENS_ALTA = /FREIO|CINTO|RETROVISOR/;
const OLEO_LONGE_KM = { MOTO: 3000, CARRO: 15000 }, RODIZIO_LONGE_KM = 15000;
const PRAZO_SEM_DEF = 'Sem definição';
let filtroProblemas = 'abertos', filtroPlacaProb = '';

function chkItensOk(v) { v = String(v || '').trim().toUpperCase(); return !v || v.indexOf('TODOS OS ITENS') >= 0; }
function obsVazia(v) { v = String(v == null ? '' : v).trim(); return !v || /^(ok|okay|nada|nenhum[a]?( observa[cç][aã]o)?( informada)?\.?|sem obs.*|-+|n\/a|tudo (ok|certo|bem)\.?)$/i.test(v); }
function isoMais(dias) { let d = new Date(); d.setDate(d.getDate() + dias); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
function fmtPrazo(d) { return d === PRAZO_SEM_DEF ? PRAZO_SEM_DEF : dataBR(d); }

function coletarProblemas() {
    let lista = [];
    let add = (placa, cat, chave, titulo, detalhe, prioridade, ts, secao) => lista.push({ id: placa + '|' + chave, placa, cat, categoria: CAT_PROB[cat], titulo, detalhe: detalhe || '', prioridade, ts: ts || 0, secao: secao || SECAO_FICHA_PROB[cat] || '' });
    Object.keys(window.frota || {}).sort().forEach(p => {
        let v = window.frota[p], k = numKm(v.km_atual), st = statusVeiculo(v), c = v.ultimo || null, ts = c && c.data ? (lerData(c.data) || 0) : 0;
        // 1) KM com cara de erro (o gestor corrige pela ficha)
        if (!k) add(p, 'km', 'km_atual', 'Sem KM atual na base', 'Informe o KM do painel do veículo', 'Alta', 0, 'dados');
        if (c && c.km_menor && numKm(c.km) < k) add(p, 'km', 'km_checklist', `Checklist informou KM menor que o da base`, `Checklist: ${fmtKm(c.km)} km · base: ${fmtKm(k)} km. Confira qual está certo.`, 'Média', ts, 'dados');
        if (k && !ehEletrico(v) && numKm(v.km_oleo) - k > OLEO_LONGE_KM[v.tipo]) add(p, 'km', 'km_oleo', 'Próxima troca de óleo muito à frente', `Troca em ${fmtKm(v.km_oleo)} km · KM atual ${fmtKm(k)} (faltam ${fmtKm(numKm(v.km_oleo) - k)} km, o normal é até ${fmtKm(OLEO_LONGE_KM[v.tipo])})`, 'Média', 0, 'oleo');
        if (v.tipo === 'MOTO' && k && numKm(v.km_relacao) > k) add(p, 'km', 'km_relacao', 'KM da troca da relação maior que o KM atual', `Troca com ${fmtKm(v.km_relacao)} km · KM atual ${fmtKm(k)}`, 'Média', 0, 'relacao');
        if (v.tipo === 'CARRO' && k && numKm(v.km_rodizio) - k > RODIZIO_LONGE_KM) add(p, 'km', 'km_rodizio', 'Próximo rodízio muito à frente', `Rodízio em ${fmtKm(v.km_rodizio)} km · KM atual ${fmtKm(k)}`, 'Baixa', 0, 'pneus');
        posicoesPneu(v.tipo).forEach(pp => { let b = baseTrocaPneu(v, pp.id); if (k && numKm(b.km) > k) add(p, 'km', 'km_pneu_' + pp.id, `${pp.n}: KM da troca maior que o KM atual`, `Troca com ${fmtKm(b.km)} km · KM atual ${fmtKm(k)}`, 'Média', 0, 'pneus'); });
        // 2) Óleo, relação, pneus e rodízio (vermelho = Alta, amarelo = Média)
        let pri = cor => cor === 'verm' ? 'Alta' : 'Média';
        if (st.oleo && (st.oleo.cor === 'verm' || st.oleo.cor === 'amar') && st.oleo.falta !== null) add(p, 'oleo', 'oleo', `Óleo: ${st.oleo.falta > 0 ? 'faltam ' + fmtKm(st.oleo.falta) + ' km' : st.oleo.txt}`, `Troca em ${fmtKm(v.km_oleo)} km · KM atual ${fmtKm(k)}`, pri(st.oleo.cor));
        if (st.relacao && (st.relacao.cor === 'verm' || st.relacao.cor === 'amar')) add(p, 'relacao', 'relacao', `Kit relação: ${st.relacao.pct}% da vida`, `Rodando ${fmtKm(st.relacao.rodado)} km desde a troca (vida ~${fmtKm(VIDA_RELACAO_KM)} km)`, pri(st.relacao.cor));
        st.pneusLista.forEach(pn => { if (pn.cor === 'verm' || pn.cor === 'amar') add(p, 'pneus', 'pneu_' + pn.id, `${pn.nome}: ${/CARECA/.test(pn.estado) ? 'careca no último checklist' : pn.pct + '% da vida'}`, pn.rodado !== null ? `${fmtKm(pn.rodado)} km rodados desde a troca` : '', pri(pn.cor)); });
        if (st.rodizio && (st.rodizio.cor === 'verm' || st.rodizio.cor === 'amar') && st.rodizio.falta !== null) add(p, 'rodizio', 'rodizio', `Rodízio: ${st.rodizio.falta > 0 ? 'faltam ' + fmtKm(st.rodizio.falta) + ' km' : st.rodizio.txt}`, `Rodízio em ${fmtKm(v.km_rodizio)} km · KM atual ${fmtKm(k)}`, pri(st.rodizio.cor));
        // 3) Último checklist: itens e observação
        if (c) {
            let origem = `Checklist de ${dataBR(String(c.data).slice(0, 10))}${c.motorista ? ' · ' + nomeMotorista(c.motorista) : ''}`;
            if (!chkItensOk(c.itens)) { let t = String(c.itens).replace(/ \| /g, ', ').replace(/OUTROS: /, ''); add(p, 'itens', 'itens', `Itens: ${t}`, origem, ITENS_ALTA.test(t.toUpperCase()) ? 'Alta' : 'Média', ts); }
            if (!obsVazia(c.obs)) add(p, 'obs', 'obs', 'Observação do motorista', `"${c.obs}" · ${origem}`, 'Baixa', ts);
        }
    });
    // 4) Licenciamento e IPVA
    placasDocs().forEach(p => Object.keys(DOC_SUBS).forEach(sub => {
        let s = statusDoc(p, sub);
        if (s.nivel === 'vencido' || s.nivel === 'alerta') add(p, 'documentos', 'doc_' + sub, `${s.nome}: ${s.texto}`, s.detalhe || '', s.nivel === 'vencido' ? 'Alta' : 'Média', 0, 'documentos');
    }));
    // Junta com os planos salvos
    let hoje = hojeISO();
    lista.forEach(i => {
        let pl = (window.planos || {})[i.id] || null; i.plano = pl; i.prioridadeAuto = i.prioridade;
        if (pl && String(pl.prioridade_definida) === 'SIM' && ['Alta', 'Média', 'Baixa'].includes(pl.prioridade)) i.prioridade = pl.prioridade;
        i.status = pl ? (pl.status || 'Pendente') : 'Sem plano';
        let atual = pl && pl.atualizado_em ? new Date(pl.atualizado_em).getTime() : 0;
        if (pl && pl.status === 'Concluído' && i.ts && atual && i.ts > atual) i.status = 'Reaberto'; // apareceu de novo num checklist depois
        if (pl && pl.status === 'Concluído' && CATS_CONDICAO.includes(i.cat) && !/\|km_checklist$/.test(i.id) && atual && Date.now() - atual > 2 * 86400000) i.status = 'Reaberto'; // dado continua errado 2 dias depois
        i.atrasado = !!(pl && pl.prazo && pl.prazo !== PRAZO_SEM_DEF && pl.prazo < hoje && i.status !== 'Concluído');
        i.aberto = i.status !== 'Concluído';
    });
    return lista;
}

function pontosDeMelhoria(lista) {
    let ab = lista.filter(i => i.aberto), d = [], por = c => ab.filter(i => i.cat === c).length;
    let altas = ab.filter(i => i.prioridade === 'Alta').length, sem = ab.filter(i => i.status === 'Sem plano').length, atr = ab.filter(i => i.atrasado).length;
    if (altas) d.push(`Resolva primeiro os ${altas} problema(s) de prioridade ALTA (vencidos, freios, cinto, pneus no limite).`);
    if (sem) d.push(`${sem} problema(s) ainda sem plano de ação: defina a solução e o prazo.`);
    if (atr) d.push(`${atr} plano(s) com o prazo vencido: cobre ou remarque o prazo.`);
    if (por('km')) d.push(`${por('km')} KM com cara de erro: corrija pela própria lista (botão Corrigir) para os alertas ficarem certos.`);
    if (por('oleo') >= 2) d.push('Várias trocas de óleo pendentes: agende em lote com a oficina.');
    if (por('pneus') + por('relacao') >= 3) d.push('Muitos pneus/kits relação no fim da vida: programe as compras do mês.');
    let porPlaca = {}; ab.forEach(i => porPlaca[i.placa] = (porPlaca[i.placa] || 0) + 1);
    let top = Object.entries(porPlaca).sort((a, b) => b[1] - a[1]).slice(0, 3).filter(x => x[1] >= 3);
    if (top.length) d.push('Veículos com mais problemas: ' + top.map(x => `${x[0]} (${x[1]})`).join(', ') + '. Avalie uma revisão geral.');
    let semChk = pendentesSemana().length; if (semChk) d.push(`${semChk} veículo(s) sem checklist nesta semana: os problemas deles podem não aparecer aqui.`);
    if (!d.length) d.push('Nenhum ponto crítico. Continue com os checklists semanais em dia.');
    return d;
}

function renderizarTileProblemas() {
    let t = document.getElementById('tile-problemas-qtd'); if (!t) return;
    if (!podeVerPainel() || !Object.keys(window.frota || {}).length) { t.textContent = ''; return; }
    let ab = coletarProblemas().filter(i => i.aberto), altas = ab.filter(i => i.prioridade === 'Alta').length;
    t.innerHTML = ab.length ? `<span class="badge-prob">${ab.length} aberto${ab.length > 1 ? 's' : ''}</span>${altas ? `<span class="badge-prob alta">${altas} alta</span>` : ''}` : '<span class="badge-prob ok">Nenhum problema</span>';
}
function abrirProblemas() { if (!podeVerPainel()) return; esconderTodasTelas(); document.getElementById('tela-problemas').style.display = 'flex'; renderizarProblemas(); }
function filtrarProblemas(f) { filtroProblemas = f; renderizarProblemas(); }
function filtrarPlacaProblemas(p) { filtroPlacaProb = p; renderizarProblemas(); }
function problemasFiltrados(lista) {
    return lista.filter(i => (!filtroPlacaProb || i.placa === filtroPlacaProb) && (
        filtroProblemas === 'todos' ? true : filtroProblemas === 'concluidos' ? !i.aberto : !i.aberto ? false :
        filtroProblemas === 'alta' ? i.prioridade === 'Alta' : filtroProblemas === 'semplano' ? i.status === 'Sem plano' :
        filtroProblemas === 'atrasados' ? i.atrasado : filtroProblemas === 'km' ? i.cat === 'km' : true));
}
const PESO_PRI = { Alta: 0, 'Média': 1, Baixa: 2 };
function classePri(p) { return p === 'Alta' ? 'alta' : (p === 'Média' ? 'media' : 'baixa'); }

function renderizarProblemas() {
    let alvo = document.getElementById('conteudo-problemas'); if (!alvo) return;
    let lista = coletarProblemas(), ab = lista.filter(i => i.aberto), vis = problemasFiltrados(lista);
    let k = { total: ab.length, alta: ab.filter(i => i.prioridade === 'Alta').length, sem: ab.filter(i => i.status === 'Sem plano').length, atr: ab.filter(i => i.atrasado).length, km: ab.filter(i => i.cat === 'km').length };
    let filtros = [['abertos', `Abertos (${k.total})`], ['alta', `Alta (${k.alta})`], ['semplano', `Sem plano (${k.sem})`], ['atrasados', `Atrasados (${k.atr})`], ['km', `KM com erro (${k.km})`], ['concluidos', `Concluídos (${lista.length - ab.length})`], ['todos', `Todos (${lista.length})`]];
    let placas = [...new Set(lista.map(i => i.placa))].sort(), porPlaca = {};
    vis.forEach(i => (porPlaca[i.placa] = porPlaca[i.placa] || []).push(i));
    let ordemCat = Object.keys(CAT_PROB);
    let corpo = Object.keys(porPlaca).sort().map(p => {
        let its = porPlaca[p].sort((a, b) => (PESO_PRI[a.prioridade] - PESO_PRI[b.prioridade]) || ordemCat.indexOf(a.cat) - ordemCat.indexOf(b.cat));
        let v = window.frota[p] || {}, nA = its.filter(i => i.prioridade === 'Alta').length, nS = its.filter(i => i.status === 'Sem plano').length, nT = its.filter(i => i.atrasado).length;
        return `<div class="card grupo-prob card-placa-prob" data-placa="${escHtml(p)}">
          <div class="placa-prob-cab"><div><b class="placa-tag" style="font-size:15px;">${escHtml(p)}</b> <small>${escHtml(v.modelo || '')}${v.motorista ? ' · ' + escHtml(nomeMotorista(v.motorista)) : ''}</small></div>
            <div class="placa-prob-cont">${its.length} problema${its.length > 1 ? 's' : ''}${nA ? ` · <b style="color:var(--sem-verm)">${nA} alta</b>` : ''}${nS ? ` · <b style="color:#b45309">${nS} sem plano</b>` : ''}${nT ? ` · <b style="color:var(--sem-verm)">${nT} atrasado${nT > 1 ? 's' : ''}</b>` : ''}</div></div>
          ${its.map(i => {
            let pl = i.plano, stCls = i.status === 'Concluído' ? 'ok' : (i.status === 'Sem plano' ? 'sem' : (i.status === 'Reaberto' ? 'reaberto' : 'and'));
            return `<div class="item-prob pri-${classePri(i.prioridade)}" onclick="editarPlanoAcao('${escHtml(i.id)}')" style="cursor:pointer;">
                <div class="item-prob-topo"><i class="ph ${ICONE_PROB[i.cat] || 'ph-warning'}" style="color:#6b7280;"></i><span class="pri-tag">${i.prioridade}</span><span class="st-tag st-${stCls}">${i.status}</span>${i.atrasado ? '<span class="st-tag st-atrasado">Atrasado</span>' : ''}<small style="color:#9ca3af; margin-left:auto;">${escHtml(i.categoria)}</small></div>
                <div class="item-prob-titulo">${escHtml(i.titulo)}</div>
                ${i.detalhe ? `<div class="item-prob-det">${escHtml(i.detalhe)}</div>` : ''}
                ${pl && pl.plano_acao ? `<div class="item-prob-plano"><b>Solução:</b> ${escHtml(pl.plano_acao)}<br><small>${pl.data ? 'Data ' + dataBR(pl.data) + ' · ' : ''}${pl.prazo ? 'Prazo: ' + fmtPrazo(pl.prazo) : 'Sem prazo'}${pl.data_conclusao ? ' · Concluído em ' + dataBR(pl.data_conclusao) : ''}</small></div>` : ''}
                ${i.secao && i.aberto ? `<button type="button" class="btn-corrigir-km" onclick="event.stopPropagation(); corrigirPelaFicha('${escHtml(i.placa)}','${i.secao}')"><i class="ph ph-pencil-simple"></i> ${i.cat === 'km' ? 'Corrigir KM' : (i.cat === 'documentos' ? 'Atualizar Licenc./IPVA' : 'Atualizar na ficha')}</button>` : ''}
            </div>`; }).join('')}
          <button type="button" class="btn-plano" onclick="editarPlanoPlaca('${escHtml(p)}')"><i class="ph ph-clipboard-text"></i> ${its.some(i => !i.plano) ? 'Criar plano de ação da placa' : 'Editar plano de ação da placa'} (${its.length})</button>
        </div>`;
    }).join('');
    alvo.innerHTML = `
      <div class="kpis">
        <div class="kpi"><small>Abertos</small><b>${k.total}</b><span class="var neutro">${new Set(ab.map(i => i.placa)).size} veículos</span></div>
        <div class="kpi"><small>Prioridade alta</small><b style="color:var(--sem-verm)">${k.alta}</b><span class="var neutro">resolver primeiro</span></div>
        <div class="kpi"><small>Sem plano</small><b style="color:#b45309">${k.sem}</b><span class="var ${k.atr ? 'sobe-ruim' : 'neutro'}">${k.atr} atrasado(s)</span></div>
      </div>
      <div class="card card-pontos"><h3 class="card-titulo"><i class="ph ph-lightbulb"></i> Pontos de melhoria</h3><ul>${pontosDeMelhoria(lista).map(d => `<li>${escHtml(d)}</li>`).join('')}</ul></div>
      <button type="button" class="btn-principal btn-pdf-rel" style="margin:0 0 6px;" onclick="gerarPdfProblemasApp()"><i class="ph ph-file-pdf"></i> Gerar PDF desta lista</button>
      <p class="nota-gerente" style="margin:0 0 12px;"><i class="ph ph-clock"></i> Salvo no Drive em Problemas > ano > mês. Toda sexta ~11h o PDF dos problemas abertos é gerado sozinho.</p>
      <div class="filtro-grupos">${filtros.map(f => `<button type="button" class="${f[0] === filtroProblemas ? 'ativo' : ''}" onclick="filtrarProblemas('${f[0]}')">${f[1]}</button>`).join('')}</div>
      <select class="input-campo" style="margin-bottom:14px;" onchange="filtrarPlacaProblemas(this.value)"><option value="">Todos os veículos</option>${placas.map(p => `<option value="${p}" ${p === filtroPlacaProb ? 'selected' : ''}>${p}</option>`).join('')}</select>
      ${corpo || `<div class="card"><p class="lista-alertas-vazia"><i class="ph-fill ph-check-circle" style="color:var(--sem-verde); font-size:30px; display:block; margin:0 auto 6px;"></i>Nenhum problema nesta lista.</p></div>`}
      <p class="nota-gerente">Os problemas vêm do último checklist de cada veículo, da ficha técnica (óleo, relação, pneus, rodízio), do Licenc. e IPVA e de KM que parecem errados. Quando o dado é corrigido, o problema sai sozinho daqui.</p>`;
}

// Corrigir KM / dados direto da lista: abre a parte certa da ficha técnica
function corrigirPelaFicha(placa, secao) { if (secao === 'documentos') return editarDocumento(placa); FI = placa; editarFicha(secao); }

function htmlCamposPlano(n, i, pl) {
    let sd = pl.prazo === PRAZO_SEM_DEF, prazo = pl.prazo && !sd ? pl.prazo : isoMais(i.prioridade === 'Alta' ? 2 : 7);
    return `<label class="swal-campo-label">Solução / plano de ação</label>
      <textarea id="pp-plano-${n}" class="swal2-textarea swal-campo" rows="2" placeholder="${escHtml(SUGESTAO_PROB[i.cat] || '')}">${escHtml(pl.plano_acao || (n === 'u' ? '' : SUGESTAO_PROB[i.cat] || ''))}</textarea>
      ${n === 'u' ? `<button type="button" class="btn-sugestao-km" onclick="document.getElementById('pp-plano-u').value = ${escHtml(JSON.stringify(SUGESTAO_PROB[i.cat] || ''))};">Usar sugestão</button>` : ''}
      <div class="pp-linha">
        <div><label class="swal-campo-label">Data</label><input id="pp-data-${n}" type="date" class="swal2-input swal-campo" value="${pl.data || hojeISO()}" max="${hojeISO()}"></div>
        <div><label class="swal-campo-label">Prazo</label><input id="pp-prazo-${n}" type="date" class="swal2-input swal-campo pp-prazo" value="${prazo}" ${sd ? 'disabled style="opacity:.4"' : ''}></div>
      </div>
      <label style="display:flex; align-items:center; gap:8px; font-size:12px; margin:4px 0 0;"><input id="pp-sd-${n}" class="pp-semdef" type="checkbox" ${sd ? 'checked' : ''} onchange="let d=document.getElementById('pp-prazo-${n}'); d.disabled=this.checked; d.style.opacity=this.checked?'.4':'1';"> Prazo sem definição (ex.: aguardando peças)</label>
      <div class="pp-linha">
        <div><label class="swal-campo-label">Prioridade</label><select id="pp-pri-${n}" class="swal2-select swal-campo">${['Alta', 'Média', 'Baixa'].map(p => `<option ${i.prioridade === p ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
        <div><label class="swal-campo-label">Status</label><select id="pp-st-${n}" class="swal2-select swal-campo">${['Pendente', 'Em andamento', 'Concluído'].map(s => `<option ${((pl.status || 'Pendente') === s) ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      </div>`;
}
function lerCamposPlano(n, i) {
    let txt = document.getElementById('pp-plano-' + n).value.trim(); if (!txt) return null;
    let pri = document.getElementById('pp-pri-' + n).value, sd = document.getElementById('pp-sd-' + n).checked, prazo = document.getElementById('pp-prazo-' + n).value;
    return { data: document.getElementById('pp-data-' + n).value || hojeISO(), plano_acao: txt, prioridade: pri, prioridade_definida: pri !== i.prioridadeAuto ? 'SIM' : '',
             status: document.getElementById('pp-st-' + n).value, prazo: sd ? PRAZO_SEM_DEF : prazo };
}
async function gravarPlanos(pares) {
    window.planos = window.planos || {}; let ok = 0, ultimo = null;
    for (const { i, v } of pares) {
        let pl = i.plano || {}, novo = Object.assign({ id: i.id, placa: i.placa, tipo: (window.frota[i.placa] || {}).tipo || '', categoria: i.categoria, problema: i.titulo + (i.detalhe ? ' - ' + i.detalhe : '') }, v);
        let item = Object.assign({ acao: 'salvar_plano_acao' }, novo);
        if (!(await adicionarNaFila(item))) continue;
        window.planos[i.id] = Object.assign({}, pl, novo, { atualizado_em: new Date().toISOString(), data_conclusao: novo.status === 'Concluído' ? (pl.data_conclusao || hojeISO()) : '' });
        ok++; ultimo = item;
    }
    salvarCacheLocal(); renderizarProblemas(); renderizarTileProblemas();
    if (ultimo) { let res = await aguardarEnvio(ultimo._localId, 'plano'); Swal.close(); mostrarToast(res === 'enviado' ? `<i class='ph ph-check-circle'></i> ${ok} plano(s) salvo(s) na planilha` : `<i class='ph ph-cloud-arrow-up'></i> ${ok} plano(s) guardado(s): envio em segundo plano`, res === 'enviado' ? "#059669" : "#b45309"); }
    return ok;
}

async function editarPlanoAcao(id) {
    let i = coletarProblemas().find(x => x.id === id); if (!i) return;
    let pl = i.plano || {};
    let r = await Swal.fire({
        title: `${i.placa} · Plano de ação`, width: 560, focusConfirm: false, showCancelButton: true, showDenyButton: !!i.secao, denyButtonText: i.cat === 'km' ? 'Corrigir KM' : (i.cat === 'documentos' ? 'Atualizar Licenc./IPVA' : 'Atualizar na ficha'), denyButtonColor: '#1e40af',
        confirmButtonText: 'Salvar', cancelButtonText: 'Cancelar', confirmButtonColor: '#1a4d2e',
        html: `<div style="text-align:left"><div class="pp-tit" style="background:#f9fafb; border:1px solid #e5e7eb; border-radius:10px; padding:10px; margin-bottom:6px;"><b>${escHtml(i.titulo)}</b>${i.detalhe ? `<small>${escHtml(i.detalhe)}</small>` : ''}<span style="color:${i.prioridade === 'Alta' ? '#dc2626' : '#b45309'}; font-weight:700; font-size:12px;">Prioridade automática: ${i.prioridadeAuto}</span></div>
            ${htmlCamposPlano('u', i, pl)}
            ${CATS_CONDICAO.includes(i.cat) ? '<p style="font-size:11px; color:#6b7280; margin:8px 0 0;">Depois de resolver, corrija/atualize o dado (botão azul): assim o problema sai sozinho.</p>' : ''}</div>`,
        preConfirm: () => { let v = lerCamposPlano('u', i); if (!v) { Swal.showValidationMessage('Escreva a solução / plano de ação (ou toque em "Usar sugestão")'); return false; } return v; }
    });
    if (r.isDenied) return corrigirPelaFicha(i.placa, i.secao);
    if (!r.isConfirmed) return;
    await gravarPlanos([{ i, v: r.value }]);
}

async function editarPlanoPlaca(placa) {
    let its = problemasFiltrados(coletarProblemas()).filter(i => i.placa === placa).sort((a, b) => PESO_PRI[a.prioridade] - PESO_PRI[b.prioridade]);
    if (!its.length) return;
    let html = `<div style="text-align:left">
      <div class="pp-comum"><label class="swal-campo-label">Prazo para todos</label>
        <div style="display:flex; gap:6px; align-items:center;"><input id="pp-prazo-todos" type="date" class="swal2-input swal-campo" style="margin:0; flex:1;">
        <button type="button" class="btn-sugestao-km" style="margin:0;" onclick="let v=document.getElementById('pp-prazo-todos').value; if(v) document.querySelectorAll('.pp-prazo').forEach(e=>{e.value=v; e.disabled=false; e.style.opacity=1;}); document.querySelectorAll('.pp-semdef').forEach(e=>e.checked=false);">Aplicar</button></div></div>
      ${its.map((i, n) => `<div class="pp-item pri-${classePri(i.prioridade)}"><div class="pp-tit"><b>${n + 1}. ${escHtml(i.titulo)}</b>${i.detalhe ? `<small>${escHtml(i.detalhe)}</small>` : ''}</div>${htmlCamposPlano(n, i, i.plano || {})}</div>`).join('')}
      <p style="font-size:11px; color:#6b7280; margin:8px 0 0;">A solução já vem sugerida: ajuste o que precisar. Apague o texto de um item para não salvar o plano dele. KM errado: corrija pelo botão "Corrigir KM" na lista.</p></div>`;
    let r = await Swal.fire({ title: `${placa} · Plano de ação (${its.length})`, html, width: 640, showCancelButton: true, confirmButtonText: 'Salvar todos', cancelButtonText: 'Cancelar', confirmButtonColor: '#1a4d2e', focusConfirm: false,
        preConfirm: () => { let out = []; its.forEach((i, n) => { let v = lerCamposPlano(n, i); if (v) out.push({ i, v }); }); if (!out.length) { Swal.showValidationMessage('Escreva ao menos uma solução / plano de ação'); return false; } return out; } });
    if (!r.isConfirmed || !r.value) return;
    await gravarPlanos(r.value);
}


/* =========================================================
   RELATÓRIOS EM PDF (iguais aos da logística) — gerados no servidor e salvos no Drive (ano > mês)
   ========================================================= */
async function abrirPdfGerado(dados, titulo, aviso) {
    if (!navigator.onLine) { Swal.fire('Sem internet', 'Para gerar o PDF é preciso internet.', 'warning'); return; }
    let janela = window.open('', '_blank');
    if (janela) janela.document.write(`<p style="font-family:sans-serif;padding:20px">${aviso}</p>`);
    Swal.fire({ title: titulo, html: 'Montando o PDF e salvando no Drive...', allowOutsideClick: false, didOpen: () => Swal.showLoading && Swal.showLoading() });
    try {
        let r = await chamarAPI(dados);
        if (!r || !r.sucesso) throw new Error((r && r.erro) || 'Falha ao gerar');
        Swal.close();
        if (janela) janela.location.href = r.link_pdf;
        else Swal.fire({ icon: 'success', title: 'PDF pronto', html: `Salvo em <b>${escHtml(r.pasta || '')}</b> como <b>${escHtml(r.nome || '')}</b>.<br><br><a href="${r.link_pdf}" target="_blank" style="font-weight:700">Abrir o PDF</a>`, confirmButtonColor: '#1a4d2e' });
        mostrarToast(`<i class='ph ph-check-circle'></i> ${escHtml(r.nome || 'PDF')} salvo no Drive`, "#059669");
    } catch (e) {
        if (janela) janela.close();
        let m = String((e && e.message) || e);
        Swal.fire('Não foi possível gerar', escHtml(/não encontrada/.test(m) ? 'O Apps Script ainda está na versão antiga: cole os arquivos novos e publique uma Nova versão.' : m), 'error');
    }
}
function gerarPdfProblemasApp() {
    let lista = coletarProblemas(), vis = problemasFiltrados(lista);
    if (!vis.length) { Swal.fire('Nada para gerar', 'Não há problemas nesta lista.', 'info'); return; }
    let nomes = { abertos: 'Problemas abertos', alta: 'Prioridade alta', semplano: 'Sem plano de ação', atrasados: 'Planos atrasados', km: 'KM com erro', concluidos: 'Concluídos', todos: 'Todos' };
    let dados = { acao: 'pdf_problemas', filtro: nomes[filtroProblemas] + (filtroPlacaProb ? ' · ' + filtroPlacaProb : ''),
        resumo: { total: vis.length, alta: vis.filter(i => i.prioridade === 'Alta').length, veiculos: new Set(vis.map(i => i.placa)).size, semPlano: vis.filter(i => i.status === 'Sem plano').length, atrasados: vis.filter(i => i.atrasado).length },
        pontos: pontosDeMelhoria(lista),
        itens: vis.map(i => { let v = window.frota[i.placa] || {}, pl = i.plano || {};
            return { placa: i.placa, modelo: v.modelo || '', motorista: nomeMotorista(v.motorista), categoria: i.categoria, titulo: i.titulo, detalhe: i.detalhe, prioridade: i.prioridade,
                     plano: pl.plano_acao || '', data: pl.data || '', prazo: pl.prazo || '', status: i.status, atrasado: i.atrasado }; }) };
    abrirPdfGerado(dados, 'Gerando PDF dos problemas...', 'Gerando o PDF dos problemas...');
}
function gerarPdfGerenteApp() {
    let { sel } = calcPainelGestor();
    abrirPdfGerado({ acao: 'pdf_gerente', mes: sel }, 'Gerando relatório do painel...', 'Gerando o relatório do Painel do Gerente...');
}
