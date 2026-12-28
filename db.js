"use strict";
/* Camada de dados: SQLite (sql.js) a correr no browser, guardada no localStorage.
   Todas as consultas à base de dados estão neste ficheiro. */

const DB_KEY = "rede-historias-db-v1";

const SCHEMA = `
CREATE TABLE utilizadores (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  username  TEXT NOT NULL UNIQUE CHECK (length(username) BETWEEN 3 AND 20),
  nome      TEXT NOT NULL CHECK (length(nome) BETWEEN 1 AND 40),
  bio       TEXT NOT NULL DEFAULT '' CHECK (length(bio) <= 160),
  avatar    TEXT NOT NULL DEFAULT '🙂',
  criado    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE publicacoes (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  autor_id       INTEGER NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
  tipo           TEXT NOT NULL CHECK (tipo IN ('post','conto','curta')),
  titulo         TEXT NOT NULL DEFAULT '',
  texto          TEXT NOT NULL DEFAULT '',
  video_src      TEXT,
  ia             INTEGER NOT NULL DEFAULT 0 CHECK (ia IN (0,1)),
  ia_ferramenta  TEXT,
  criado         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  -- Regra da plataforma: todo o vídeo é criado com IA e tem de ser identificado como tal.
  CHECK (tipo <> 'curta' OR (video_src IS NOT NULL AND ia = 1
                             AND ia_ferramenta IS NOT NULL AND length(trim(ia_ferramenta)) > 0)),
  CHECK (tipo = 'curta' OR video_src IS NULL),
  CHECK (tipo = 'post'  OR length(trim(titulo)) > 0),
  CHECK (tipo = 'curta' OR length(trim(texto)) > 0)
);

CREATE TABLE gostos (
  utilizador_id  INTEGER NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
  publicacao_id  INTEGER NOT NULL REFERENCES publicacoes(id)  ON DELETE CASCADE,
  criado         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (utilizador_id, publicacao_id)
);

CREATE TABLE comentarios (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  publicacao_id  INTEGER NOT NULL REFERENCES publicacoes(id)  ON DELETE CASCADE,
  autor_id       INTEGER NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
  texto          TEXT NOT NULL CHECK (length(trim(texto)) BETWEEN 1 AND 300),
  criado         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE seguidores (
  seguidor_id  INTEGER NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
  seguido_id   INTEGER NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
  PRIMARY KEY (seguidor_id, seguido_id),
  CHECK (seguidor_id <> seguido_id)
);

CREATE INDEX idx_pub_autor   ON publicacoes (autor_id, criado);
CREATE INDEX idx_pub_criado  ON publicacoes (criado);
CREATE INDEX idx_com_pub     ON comentarios (publicacao_id);
CREATE INDEX idx_gostos_pub  ON gostos (publicacao_id);
`;

let db = null;
let guardadoOk = true;

/* ---------- Abrir, guardar, reiniciar ---------- */
async function abrirBD() {
  const SQL = await initSqlJs();
  let bytes = null;
  try {
    const b64 = localStorage.getItem(DB_KEY);
    if (b64) bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  } catch { /* sem localStorage: arranca com dados de demonstração */ }

  if (bytes) {
    try {
      db = new SQL.Database(bytes);
      db.exec("SELECT count(*) FROM publicacoes");      // confirma que o ficheiro é válido
    } catch { db = null; }
  }
  if (!db) {
    db = new SQL.Database();
    db.run("PRAGMA foreign_keys = ON");
    db.run(SCHEMA);
    semear();
    guardarBD();
  }
  db.run("PRAGMA foreign_keys = ON");
}

function guardarBD() {
  const bytes = db.export();               // export() reabre a ligação e perde os PRAGMA
  db.run("PRAGMA foreign_keys = ON");
  try {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    localStorage.setItem(DB_KEY, btoa(bin));
    guardadoOk = true;
  } catch { guardadoOk = false; }          // armazenamento cheio ou bloqueado
}

function reiniciarBD() {
  try { localStorage.removeItem(DB_KEY); localStorage.removeItem("rede-historias-eu"); } catch { /* ignora */ }
}

/* ---------- Auxiliares SQL ---------- */
function todas(sql, params = {}) {
  const st = db.prepare(sql);
  try {
    st.bind(params);
    const linhas = [];
    while (st.step()) linhas.push(st.getAsObject());
    return linhas;
  } finally { st.free(); }
}
const uma = (sql, params) => todas(sql, params)[0] || null;
function executar(sql, params = {}) {
  db.run(sql, params);
  const id = db.exec("SELECT last_insert_rowid()")[0].values[0][0];
  const alt = db.getRowsModified();
  guardarBD();
  return { id, alteradas: alt };
}

/* ---------- Utilizadores ---------- */
const listarUtilizadores = () => todas("SELECT * FROM utilizadores ORDER BY nome");
const utilizadorPorId = id => uma("SELECT * FROM utilizadores WHERE id = :id", { ":id": id });
const utilizadorPorUsername = u => uma("SELECT * FROM utilizadores WHERE username = :u", { ":u": u });

function criarUtilizador({ username, nome, bio, avatar }) {
  return executar(
    "INSERT INTO utilizadores (username, nome, bio, avatar) VALUES (:u, :n, :b, :a)",
    { ":u": username, ":n": nome, ":b": bio, ":a": avatar }).id;
}

function estatisticasPerfil(id, eu) {
  return uma(`
    SELECT
      (SELECT COUNT(*) FROM publicacoes WHERE autor_id = :id)       AS publicacoes,
      (SELECT COUNT(*) FROM seguidores  WHERE seguido_id = :id)     AS seguidores,
      (SELECT COUNT(*) FROM seguidores  WHERE seguidor_id = :id)    AS a_seguir,
      EXISTS (SELECT 1 FROM seguidores WHERE seguidor_id = :eu AND seguido_id = :id) AS sigo
  `, { ":id": id, ":eu": eu || 0 });
}

function alternarSeguir(eu, outro) {
  const ja = uma("SELECT 1 AS x FROM seguidores WHERE seguidor_id = :a AND seguido_id = :b", { ":a": eu, ":b": outro });
  if (ja) executar("DELETE FROM seguidores WHERE seguidor_id = :a AND seguido_id = :b", { ":a": eu, ":b": outro });
  else executar("INSERT INTO seguidores (seguidor_id, seguido_id) VALUES (:a, :b)", { ":a": eu, ":b": outro });
  return !ja;
}

/* ---------- Publicações ---------- */
const SELECT_PUB = `
  SELECT p.*, u.username, u.nome, u.avatar,
    (SELECT COUNT(*) FROM gostos g WHERE g.publicacao_id = p.id)        AS n_gostos,
    (SELECT COUNT(*) FROM comentarios c WHERE c.publicacao_id = p.id)   AS n_comentarios,
    EXISTS (SELECT 1 FROM gostos g WHERE g.publicacao_id = p.id AND g.utilizador_id = :eu) AS gostei
  FROM publicacoes p JOIN utilizadores u ON u.id = p.autor_id`;

/** tipo: ''|'post'|'conto'|'curta'. autor: 0 = todos. seguir: só quem sigo (e eu). */
function feed({ tipo = "", autor = 0, seguir = false, eu = 0 } = {}) {
  return todas(`${SELECT_PUB}
    WHERE (:tipo = '' OR p.tipo = :tipo)
      AND (:autor = 0 OR p.autor_id = :autor)
      AND (:seguir = 0 OR p.autor_id = :eu
           OR p.autor_id IN (SELECT seguido_id FROM seguidores WHERE seguidor_id = :eu))
    ORDER BY p.criado DESC, p.id DESC`,
    { ":tipo": tipo, ":autor": autor, ":seguir": seguir ? 1 : 0, ":eu": eu || 0 });
}

function publicar({ autor, tipo, titulo = "", texto = "", video_src = null, ia_ferramenta = null }) {
  return executar(`
    INSERT INTO publicacoes (autor_id, tipo, titulo, texto, video_src, ia, ia_ferramenta)
    VALUES (:a, :t, :ti, :tx, :v, :ia, :f)`,
    { ":a": autor, ":t": tipo, ":ti": titulo.trim(), ":tx": texto.trim(), ":v": video_src,
      ":ia": tipo === "curta" ? 1 : 0, ":f": ia_ferramenta ? ia_ferramenta.trim() : null }).id;
}

/** Só o autor pode apagar. Devolve a publicação apagada (para limpar o vídeo) ou null. */
function apagarPublicacao(id, eu) {
  const p = uma("SELECT * FROM publicacoes WHERE id = :id AND autor_id = :eu", { ":id": id, ":eu": eu });
  if (!p) return null;
  executar("DELETE FROM publicacoes WHERE id = :id", { ":id": id });
  return p;
}

function alternarGosto(pub, eu) {
  const ja = uma("SELECT 1 AS x FROM gostos WHERE utilizador_id = :u AND publicacao_id = :p", { ":u": eu, ":p": pub });
  if (ja) executar("DELETE FROM gostos WHERE utilizador_id = :u AND publicacao_id = :p", { ":u": eu, ":p": pub });
  else executar("INSERT INTO gostos (utilizador_id, publicacao_id) VALUES (:u, :p)", { ":u": eu, ":p": pub });
  const n = uma("SELECT COUNT(*) AS n FROM gostos WHERE publicacao_id = :p", { ":p": pub }).n;
  return { gostei: !ja, n };
}

/* ---------- Comentários ---------- */
const comentariosDe = pub => todas(`
  SELECT c.*, u.username, u.nome, u.avatar
  FROM comentarios c JOIN utilizadores u ON u.id = c.autor_id
  WHERE c.publicacao_id = :p ORDER BY c.criado, c.id`, { ":p": pub });

const comentar = (pub, eu, texto) =>
  executar("INSERT INTO comentarios (publicacao_id, autor_id, texto) VALUES (:p, :a, :t)",
           { ":p": pub, ":a": eu, ":t": texto.trim() }).id;

const apagarComentario = (id, eu) =>
  executar("DELETE FROM comentarios WHERE id = :id AND autor_id = :eu", { ":id": id, ":eu": eu }).alteradas > 0;

/* ---------- Dados de demonstração (todos fictícios) ---------- */
function semear() {
  const quando = min => new Date(Date.now() - min * 60000).toISOString().replace(/\.\d+Z$/, "Z");
  const U = [
    ["ines_contos", "Inês Contadora", "Escrevo contos pequenos para ler num café.", "🦉"],
    ["tomas_curtas", "Tomás Pixel", "Curtas feitas com IA. Experimentar é o método.", "🎬"],
    ["luz_diaria", "Luz Marques", "Palavras do dia a dia, sem pressa.", "🌿"],
    ["rui_noites", "Rui das Noites", "Histórias de insónia.", "🌙"],
    ["sara_mare", "Sara Maré", "Mar, escrita e fotografias de telemóvel.", "🌊"],
    ["bruno_ficcao", "Bruno Ficção", "Ficção científica curta e imagens geradas por IA.", "🚀"],
  ];
  for (const [u, n, b, a] of U)
    db.run("INSERT INTO utilizadores (username, nome, bio, avatar, criado) VALUES (?,?,?,?,?)", [u, n, b, a, quando(60 * 24 * 30)]);

  const IA = "Animação gerada por código escrito com IA";
  const P = [ // autor, tipo, título, texto, video, ferramenta, minutos atrás
    [2, "curta", "Aurora Silenciosa", "Uma aurora que nunca chega ao fim. Loop de 6 segundos.", "videos/aurora-silenciosa", IA, 25],
    [1, "conto", "O Relojoeiro do Último Andar",
      "No último andar do prédio, atrás de uma porta sem campainha, vivia um relojoeiro que só consertava relógios parados. Os vizinhos achavam-no esquisito: nunca vendia nada e nunca saía.\n\nNuma terça-feira de chuva, bateu-lhe à porta uma menina com o relógio de pulso do avô. «Não anda desde que ele partiu», disse. O relojoeiro abriu a caixa, olhou durante muito tempo e devolveu-lho tal como estava. «Está certo», explicou. «Parou à hora em que mais precisavas de a guardar.»\n\nA menina voltou a fechar o relógio e, pela primeira vez em meses, sorriu. Desceu as escadas devagar, a contar os degraus, sem pressa nenhuma.",
      null, null, 95],
    [3, "post", "", "Dica de escrita: escreve a primeira frase do conto só no fim. Ajuda a perceber o que a história realmente é.", null, null, 150],
    [6, "curta", "Viagem entre Estrelas", "Ficção científica em 6 segundos. Sem som, só velocidade.", "videos/viagem-estrelas", IA, 210],
    [4, "conto", "A Carta que Chegou Cedo Demais",
      "A carta chegou numa quarta-feira, com o selo de um ano que ainda não tinha começado. A Amélia pensou que fosse engano do carteiro e quase a deitou fora. Mas a letra era a dela.\n\n«Querida eu», começava. «Se estás a ler isto, já tomaste a decisão. Não te vou dizer qual foi, nem se foi a certa. Só queria avisar que a casa nova cheira a pão às sextas-feiras e que a vizinha do primeiro, a que parece zangada, vai ser a tua melhor amiga.»\n\nA Amélia leu duas vezes. Depois dobrou o papel, vestiu o casaco e foi ver o anúncio da casa nova que tinha deixado em cima da mesa durante semanas.",
      null, null, 330],
    [5, "post", "", "Maré cheia às 18h. Quem quiser ouvir uma história, traga um casaco.", null, null, 420],
    [5, "curta", "Mares de Vidro", "Quatro camadas de mar e um sol que não se decide.", "videos/mares-de-vidro", IA, 600],
    [5, "conto", "Faróis",
      "A minha avó dizia que cada farol tem feitio. O da nossa costa era teimoso: acendia sempre um minuto depois da hora, como quem quer ver mais um bocado do pôr do sol.\n\nPassei o verão dos meus dez anos a cronometrá-lo, caderno na mão, sentada no muro. Registei quarenta e uma noites. Quarenta e uma vezes, sessenta segundos de atraso.\n\nNo fim do verão, perguntei ao faroleiro porquê. Encolheu os ombros: «Ninguém se queixa. Quem navega gosta de ter um minuto para se despedir da luz do dia.» Guardei o caderno. Ainda hoje, quando me atraso, digo que estou a ser um farol.",
      null, null, 900],
    [2, "curta", "Túnel Neon", "Um túnel que não vai dar a lado nenhum. Perfeito para fazer pausas.", "videos/tunel-neon", IA, 1300],
    [4, "post", "", "São 3h14 e o gato decidiu que é hora de brincar. As melhores ideias vêm sempre a esta hora.", null, null, 1500],
    [6, "conto", "O Último Comboio das Estrelas",
      "O último comboio da Estação Lua partia às 23h59 e levava um único passageiro: a Dália, engenheira de manutenção, na última viagem antes da reforma.\n\nDurante anos reparara cada carruagem, cada cabo, cada janela. Agora, sentada junto a uma delas, via pela primeira vez a Terra, pequenina, azul e frágil, a afastar-se.\n\nO comboio travou numa plataforma deserta. A Dália saiu, encostou a mão ao metal frio da locomotiva e murmurou: «Obrigada.» Dizem que, ao amanhecer, a máquina acendeu os faróis sozinha, uma única vez, em resposta.",
      null, null, 2000],
    [1, "post", "", "A ler hoje no café: a ideia não é acabar o capítulo, é chegar ao fim da chávena.", null, null, 2600],
  ];
  P.forEach(([a, t, ti, tx, v, f, m]) =>
    db.run("INSERT INTO publicacoes (autor_id, tipo, titulo, texto, video_src, ia, ia_ferramenta, criado) VALUES (?,?,?,?,?,?,?,?)",
           [a, t, ti, tx, v, t === "curta" ? 1 : 0, f, quando(m)]));

  const G = [[1,1],[3,1],[4,1],[5,1],[1,2],[2,2],[5,2],[6,2],[1,3],[4,4],[2,4],[3,4],[1,5],[6,5],[3,5],[2,6],[1,7],[3,7],
             [6,7],[2,8],[4,8],[1,9],[5,9],[3,10],[1,11],[2,11],[5,11],[3,12],[6,12]];
  G.forEach(([u, p]) => db.run("INSERT INTO gostos (utilizador_id, publicacao_id) VALUES (?,?)", [u, p]));

  // [autor, publicação, texto, minutos atrás]
  const COM = [[3,1,"Parece música sem som. Lindo!",20],[2,2,"Este conto fica comigo o dia todo.",90],
               [2,5,"A vizinha zangada é sempre a melhor personagem.",300],[1,5,"Adorei o final, tão calmo.",260],
               [6,2,"A escrita desta história é um abraço. Obrigado!",100],[4,2,"O relógio parado é uma imagem lindíssima.",70],
               [5,10,"Faz-me lembrar as noites de verão no campo.",1400],[3,8,"Ainda hoje me rio dos sessenta segundos.",800],
               [4,3,"Vou experimentar este conselho já hoje!",110]];
  COM.forEach(([a, p, t, m]) => db.run("INSERT INTO comentarios (publicacao_id, autor_id, texto, criado) VALUES (?,?,?,?)", [p, a, t, quando(m)]));

  [[1,2],[1,5],[2,6],[3,1],[3,5],[4,1],[5,1],[5,6],[6,2],[6,5],[2,1],[4,5]]
    .forEach(([a, b]) => db.run("INSERT INTO seguidores (seguidor_id, seguido_id) VALUES (?,?)", [a, b]));
}
