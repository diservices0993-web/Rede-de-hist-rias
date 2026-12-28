"use strict";
/* Interface: feed, perfis, gostos, comentários e publicação. Usa as funções de db.js. */

const $ = (s, r = document) => r.querySelector(s);
const AVATARES = ["🦊", "🐱", "🦉", "🌿", "🌙", "🌊", "🚀", "🎬", "🎨", "📚", "🔥", "🌸"];
const FILTROS = [["tudo", "Tudo"], ["seguir", "A seguir"], ["conto", "Contos"], ["curta", "Curtas"], ["post", "Posts"]];
const MAX_VIDEO = 15 * 1024 * 1024;
const EU_KEY = "rede-historias-eu";

let eu = null;          // utilizador com perfil escolhido (ou null = visitante)
let filtro = "tudo";

/* ---------- Auxiliares de interface ---------- */
function h(tag, props = {}, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const f of filhos.flat()) if (f != null && f !== false) el.append(f);   // texto sempre como texto: sem HTML injetado
  return el;
}

let tAviso;
function aviso(msg) {
  const el = $("#aviso"); el.textContent = msg; el.classList.add("on");
  clearTimeout(tAviso); tAviso = setTimeout(() => el.classList.remove("on"), 2800);
}

function matiz(texto) { let x = 0; for (const c of texto) x = (x * 31 + c.charCodeAt(0)) % 360; return x; }
function avatar(u, tamanho = 40) {
  return h("span", { class: "avatar", style: `--s:${tamanho}px;--h:${matiz(u.username)}`, "aria-hidden": "true" }, u.avatar);
}

function tempo(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "agora";
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  if (s < 86400 * 7) return `há ${Math.floor(s / 86400)} d`;
  return new Date(iso).toLocaleDateString("pt-PT", { day: "numeric", month: "short", year: "numeric" });
}

/* ---------- Vídeos enviados pelos utilizadores (IndexedDB) ---------- */
function abrirIDB() {
  return new Promise((res, rej) => {
    if (!window.indexedDB) return rej(new Error("IndexedDB indisponível"));
    const r = indexedDB.open("rede-historias-videos", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("videos", { autoIncrement: true });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idb(modo, fn) {
  const conn = await abrirIDB();
  return new Promise((res, rej) => {
    const tx = conn.transaction("videos", modo);
    const req = fn(tx.objectStore("videos"));
    tx.oncomplete = () => { conn.close(); res(req.result); };
    tx.onerror = tx.onabort = () => { conn.close(); rej(tx.error); };
  });
}
const guardarVideo = blob => idb("readwrite", s => s.add(blob));
const obterVideo = chave => idb("readonly", s => s.get(chave));
const apagarVideo = chave => idb("readwrite", s => s.delete(chave)).catch(() => {});

/* ---------- Reprodução automática (mudo) quando o vídeo está visível ---------- */
const observador = "IntersectionObserver" in window
  ? new IntersectionObserver(es => es.forEach(e => {
      const v = e.target;
      if (e.isIntersecting) v.play().catch(() => {}); else v.pause();
    }), { threshold: 0.6 })
  : null;

function criarVideo(p) {
  const v = h("video", { controls: true, loop: true, muted: true, playsinline: true, preload: "metadata",
                         "aria-label": `Vídeo «${p.titulo}», criado com IA` });
  v.muted = true;
  if (p.video_src.startsWith("idb:")) {
    obterVideo(Number(p.video_src.slice(4)))
      .then(blob => { if (blob) v.src = URL.createObjectURL(blob); else throw new Error("sem vídeo"); })
      .catch(() => v.replaceWith(h("p", { class: "vazio" }, "Não foi possível carregar este vídeo.")));
  } else {
    v.poster = p.video_src + ".jpg";
    v.append(h("source", { src: p.video_src + ".webm", type: "video/webm" }),
             h("source", { src: p.video_src + ".mp4", type: "video/mp4" }));
  }
  if (observador) observador.observe(v);
  return v;
}

/* ---------- Cartão de publicação ---------- */
function cartao(p) {
  const meu = eu && eu.id === p.autor_id;
  const art = h("article", { class: "pub", "data-id": p.id });

  const pilula = h("span", { class: `pilula t-${p.tipo}` }, { post: "Post", conto: "Conto", curta: "Curta" }[p.tipo]);
  const apagar = meu ? h("button", { class: "apagar", type: "button", "aria-label": "Apagar publicação" }, "🗑") : null;
  if (apagar) {
    let pendente = null;
    apagar.addEventListener("click", () => {
      if (!pendente) {
        apagar.textContent = "Apagar?";
        pendente = setTimeout(() => { apagar.textContent = "🗑"; pendente = null; }, 3000);
        return;
      }
      clearTimeout(pendente);
      const apagada = apagarPublicacao(p.id, eu.id);
      if (apagada && apagada.video_src && apagada.video_src.startsWith("idb:")) apagarVideo(Number(apagada.video_src.slice(4)));
      art.remove(); aviso("Publicação apagada.");
      if (location.hash.startsWith("#/perfil/")) renderPagina();
    });
  }
  art.append(h("div", { class: "cab" },
    h("a", { href: `#/perfil/${p.username}`, "aria-label": `Perfil de ${p.nome}` }, avatar(p)),
    h("div", { class: "quem" }, h("a", { href: `#/perfil/${p.username}` }, h("strong", {}, p.nome)),
      h("span", { class: "mut" }, `@${p.username} · ${tempo(p.criado)}`)),
    pilula, apagar));

  if (p.titulo) art.append(h("h3", {}, p.titulo));

  if (p.tipo === "curta") {
    art.append(h("div", { class: "media" }, h("span", { class: "selo" }, "🤖 Criado com IA"), criarVideo(p)),
               h("p", { class: "ferramenta" }, `Vídeo criado com IA · ${p.ia_ferramenta}`));
  }
  if (p.texto) {
    const longo = p.tipo === "conto" && p.texto.length > 330;
    const corpo = h("div", { class: `texto t-${p.tipo}${longo ? " clamp" : ""}` },
      p.tipo === "conto" ? p.texto.split(/\n\n+/).map(par => h("p", {}, par)) : h("p", {}, p.texto));
    art.append(corpo);
    if (longo) {
      const ler = h("button", { class: "link", type: "button", "aria-expanded": "false" }, "Ler mais");
      ler.addEventListener("click", () => {
        const aberto = corpo.classList.toggle("clamp") === false;
        ler.textContent = aberto ? "Ler menos" : "Ler mais"; ler.setAttribute("aria-expanded", String(aberto));
      });
      art.append(ler);
    }
  }

  // Gostos e comentários
  const nGostos = h("span", {}, String(p.n_gostos));
  const icone = h("span", { "aria-hidden": "true" }, p.gostei ? "♥" : "♡");
  const bGosto = h("button", { class: "gosto", type: "button", "aria-pressed": String(!!p.gostei), "aria-label": "Gosto" }, icone, nGostos);
  bGosto.addEventListener("click", () => {
    if (!exigirPerfil("Escolhe um perfil para dar gosto.")) return;
    const r = alternarGosto(p.id, eu.id);
    bGosto.setAttribute("aria-pressed", String(r.gostei)); icone.textContent = r.gostei ? "♥" : "♡"; nGostos.textContent = String(r.n);
  });
  const nCom = h("span", {}, String(p.n_comentarios));
  const bCom = h("button", { type: "button", "aria-expanded": "false", "aria-label": "Comentários" }, h("span", { "aria-hidden": "true" }, "💬"), nCom);
  const painel = h("div", { class: "coments", hidden: true });
  bCom.addEventListener("click", () => {
    const abrir = painel.hidden;
    painel.hidden = !abrir; bCom.setAttribute("aria-expanded", String(abrir));
    if (abrir) desenharComentarios(painel, p.id, nCom);
  });
  art.append(h("div", { class: "acoes" }, bGosto, bCom), painel);
  return art;
}

function desenharComentarios(painel, pubId, nCom) {
  const lista = h("ul");
  for (const c of comentariosDe(pubId)) {
    const meu = eu && eu.id === c.autor_id;
    const apagar = meu ? h("button", { class: "apagar", type: "button", "aria-label": "Apagar comentário" }, "✕") : null;
    if (apagar) apagar.addEventListener("click", () => { apagarComentario(c.id, eu.id); desenharComentarios(painel, pubId, nCom); });
    lista.append(h("li", {}, avatar(c, 28),
      h("div", { class: "corpo" }, h("a", { href: `#/perfil/${c.username}` }, h("strong", {}, c.nome)), " ", c.texto,
        " ", h("span", { class: "mut" }, tempo(c.criado))), apagar));
  }
  nCom.textContent = String(lista.children.length);
  painel.replaceChildren(lista);
  if (!eu) { painel.append(h("p", { class: "mut" }, "Escolhe um perfil para comentar.")); return; }
  const campo = h("input", { name: "comentario", maxlength: "300", placeholder: "Escreve um comentário…", "aria-label": "Comentário", autocomplete: "off" });
  const form = h("form", {}, campo, h("button", { type: "submit" }, "Enviar"));
  form.addEventListener("submit", e => {
    e.preventDefault();
    if (!campo.value.trim()) return;
    comentar(pubId, eu.id, campo.value);
    desenharComentarios(painel, pubId, nCom);
    painel.querySelector("input").focus();
  });
  painel.append(form);
}

/* ---------- Páginas ---------- */
function renderPagina() {
  const rota = location.hash.replace(/^#\/?/, "");
  const app = $("#app");
  if (rota.startsWith("perfil/")) return renderPerfil(decodeURIComponent(rota.slice(7)));
  const barra = h("div", { class: "filtros", role: "group", "aria-label": "Filtrar publicações" },
    FILTROS.map(([id, nome]) => {
      const b = h("button", { type: "button", "aria-pressed": String(filtro === id) }, nome);
      b.addEventListener("click", () => { filtro = id; renderPagina(); });
      return b;
    }));
  const lista = h("section", { id: "lista", "aria-label": "Publicações" });
  app.replaceChildren(barra, lista);
  if (filtro === "seguir" && !eu) {
    lista.append(h("p", { class: "vazio" }, "Escolhe um perfil para ver as publicações de quem segues."));
    return;
  }
  desenharLista(lista, feed({ tipo: ["conto", "curta", "post"].includes(filtro) ? filtro : "", seguir: filtro === "seguir", eu: eu?.id }),
    filtro === "seguir" ? "Ainda não segues ninguém com publicações." : "Ainda não há publicações.");
}

function desenharLista(lista, posts, vazio) {
  if (!posts.length) lista.append(h("p", { class: "vazio" }, vazio));
  for (const p of posts) lista.append(cartao(p));
}

function renderPerfil(username) {
  const app = $("#app");
  const u = utilizadorPorUsername(username);
  if (!u) { app.replaceChildren(h("p", { class: "vazio" }, "Este perfil não existe. ", h("a", { href: "#/" }, "Voltar ao início"))); return; }
  const st = estatisticasPerfil(u.id, eu?.id);
  const cab = h("section", { class: "perfil" }, avatar(u, 84), h("h2", {}, u.nome), h("p", { class: "mut" }, `@${u.username}`),
    u.bio ? h("p", {}, u.bio) : null,
    h("div", { class: "nums" },
      h("div", {}, h("b", {}, String(st.publicacoes)), "publicações"),
      h("div", {}, h("b", {}, String(st.seguidores)), "seguidores"),
      h("div", {}, h("b", {}, String(st.a_seguir)), "a seguir")));
  if (!eu || eu.id !== u.id) {
    const seg = h("button", { class: "seg", type: "button", "aria-pressed": String(!!st.sigo) }, st.sigo ? "A seguir" : "Seguir");
    seg.addEventListener("click", () => {
      if (!exigirPerfil("Escolhe um perfil para seguir.")) return;
      alternarSeguir(eu.id, u.id); renderPerfil(username);
    });
    cab.append(seg);
  } else cab.append(h("p", { class: "mut" }, "Este é o teu perfil."));
  const lista = h("section", { "aria-label": `Publicações de ${u.nome}` });
  app.replaceChildren(h("a", { href: "#/" }, "← Voltar"), cab, lista);
  desenharLista(lista, feed({ autor: u.id, eu: eu?.id }), "Ainda não publicou nada.");
}

/* ---------- Conta (escolher / criar perfil) ---------- */
function exigirPerfil(msg) {
  if (eu) return true;
  aviso(msg); abrirConta(); return false;
}

function atualizarBotaoConta() {
  const b = $("#btnConta");
  b.replaceChildren();
  b.classList.toggle("sem", !eu);
  if (eu) b.append(avatar(eu, 30), h("span", {}, eu.nome));
  else b.append("Entrar");
  b.setAttribute("aria-label", eu ? `Perfil atual: ${eu.nome}. Mudar de perfil` : "Escolher perfil");
}

function definirEu(id) {
  eu = id ? utilizadorPorId(id) : null;
  try { eu ? localStorage.setItem(EU_KEY, String(eu.id)) : localStorage.removeItem(EU_KEY); } catch { /* ignora */ }
  atualizarBotaoConta(); renderPagina();
}

function abrirConta() {
  const ul = $("#listaPerfis"); ul.replaceChildren();
  for (const u of listarUtilizadores()) {
    const b = h("button", { type: "button", "aria-current": String(eu?.id === u.id) }, avatar(u, 32),
      h("span", {}, h("strong", {}, u.nome), " ", h("span", { class: "mut" }, `@${u.username}`)));
    b.addEventListener("click", () => { $("#dlgConta").close(); definirEu(u.id); aviso(`Perfil: ${u.nome}`); });
    ul.append(h("li", {}, b));
  }
  $("#btnSair").hidden = !eu;
  $("#erroPerfil").textContent = "";
  $("#dlgConta").showModal();
}

function iniciarConta() {
  $("#btnConta").addEventListener("click", abrirConta);
  $("#btnSair").addEventListener("click", () => { $("#dlgConta").close(); definirEu(null); aviso("Saíste do perfil."); });
  const escolha = $("#escolhaAvatar");
  AVATARES.forEach((a, i) => escolha.append(h("label", {}, h("input", { type: "radio", name: "avatar", value: a, checked: i === 0 }), h("span", {}, a))));
  $("#formPerfil").addEventListener("submit", e => {
    e.preventDefault();
    const f = e.target, d = new FormData(f);
    const username = String(d.get("username")).trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(username)) { $("#erroPerfil").textContent = "O nome de utilizador deve ter 3 a 20 caracteres: letras minúsculas, números e _."; return; }
    if (utilizadorPorUsername(username)) { $("#erroPerfil").textContent = "Esse nome de utilizador já existe."; return; }
    try {
      const id = criarUtilizador({ username, nome: String(d.get("nome")).trim(), bio: String(d.get("bio")).trim(), avatar: String(d.get("avatar")) });
      f.reset(); $("#dlgConta").close(); definirEu(id); aviso("Perfil criado. Bem-vindo(a)!");
    } catch { $("#erroPerfil").textContent = "Não foi possível criar o perfil. Confirma os dados."; }
  });
}

/* ---------- Publicar ---------- */
function iniciarPublicar() {
  const dlg = $("#dlgPublicar"), f = $("#formPublicar");
  const tipoAtual = () => f.elements.tipo.value;
  function ajustar() {
    const t = tipoAtual(), max = t === "post" ? 500 : 3000;
    $("#campoTitulo").hidden = t === "post"; f.elements.titulo.required = t !== "post";
    $("#camposCurta").hidden = t !== "curta";
    f.elements.video.required = f.elements.ferramenta.required = f.elements.confirmaIA.required = t === "curta";
    f.elements.texto.required = t !== "curta"; f.elements.texto.maxLength = max;
    $("#campoTexto").firstChild.textContent = t === "curta" ? "Legenda (opcional)" : "Texto";
    contar();
  }
  const contar = () => { $("#contador").textContent = `${f.elements.texto.value.length}/${f.elements.texto.maxLength}`; };
  f.addEventListener("change", e => { if (e.target.name === "tipo") ajustar(); });
  f.elements.texto.addEventListener("input", contar);
  ajustar();

  $("#btnPublicar").hidden = false;
  $("#btnPublicar").addEventListener("click", () => {
    if (!exigirPerfil("Escolhe um perfil para publicar.")) return;
    $("#erroPublicar").textContent = ""; dlg.showModal();
  });

  f.addEventListener("submit", async e => {
    e.preventDefault();
    const erro = $("#erroPublicar"), btn = $("#btnEnviar");
    erro.textContent = "";
    const tipo = tipoAtual(), d = f.elements;
    let chave = null;
    btn.disabled = true;
    try {
      const dados = { autor: eu.id, tipo, titulo: tipo === "post" ? "" : d.titulo.value, texto: d.texto.value };
      if (tipo !== "curta" && !d.texto.value.trim()) throw new Error("Escreve algum texto.");
      if (tipo !== "post" && !d.titulo.value.trim()) throw new Error("Falta o título.");
      if (tipo === "curta") {
        const ficheiro = d.video.files[0];
        if (!ficheiro) throw new Error("Escolhe um vídeo.");
        if (!ficheiro.type.startsWith("video/")) throw new Error("O ficheiro tem de ser um vídeo.");
        if (ficheiro.size > MAX_VIDEO) throw new Error("O vídeo tem mais de 15 MB.");
        if (!d.ferramenta.value.trim()) throw new Error("Indica a ferramenta de IA usada.");
        if (!d.confirmaIA.checked) throw new Error("Tens de confirmar que o vídeo foi criado com IA.");
        try { chave = await guardarVideo(ficheiro); } catch { throw new Error("Este browser não conseguiu guardar o vídeo."); }
        dados.video_src = `idb:${chave}`; dados.ia_ferramenta = d.ferramenta.value;
      }
      publicar(dados);
      f.reset(); ajustar(); dlg.close();
      aviso("Publicado!");
      filtro = "tudo";
      if (location.hash && location.hash !== "#/") location.hash = "#/"; else renderPagina();
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (chave != null) apagarVideo(chave);
      erro.textContent = err.message || "Não foi possível publicar.";
    } finally { btn.disabled = false; }
  });
}

/* ---------- Arranque ---------- */
async function iniciar() {
  try { await abrirBD(); }
  catch (e) { $("#carregar").textContent = "Não foi possível abrir a base de dados neste browser."; console.error(e); return; }
  let id = 0;
  try { id = Number(localStorage.getItem(EU_KEY)) || 0; } catch { /* ignora */ }
  eu = id ? utilizadorPorId(id) : null;
  atualizarBotaoConta(); iniciarConta(); iniciarPublicar();
  $("#btnReiniciar").addEventListener("click", async () => {
    reiniciarBD();
    try { await idb("readwrite", s => s.clear()); } catch { /* ignora */ }
    location.hash = "#/"; location.reload();
  });
  window.addEventListener("hashchange", () => { renderPagina(); window.scrollTo({ top: 0 }); });
  renderPagina();
  if (!guardadoOk) aviso("Atenção: o armazenamento do browser está cheio ou bloqueado; as alterações não ficam guardadas.");
}
iniciar();
