import type { DesktopFileExt, DesktopFileNode } from "./desktopTypes";

const STAMP = "14/12/2026 09:48";

const ROADMAP = "# Feuille de route · Forma\n\n## Ce trimestre\n- Explorateur Windows 11 fidèle au pixel\n- Fenêtres déplaçables et onglets continus\n- Thèmes clair et sombre vérifiés\n\n## Ensuite\n- Espaces de travail enregistrés\n- Export PDF des projets\n- Raccourcis clavier complets\n";
const ARCHITECTURE = "# Architecture du bureau\n\n## Couches\n1. Bureau Windows — icônes et fond\n2. Fenêtres — déplacement, ancrage, focus\n3. Applications — Explorateur et Chrome\n\n## Règles\n- Animations GPU uniquement\n- Aucune boucle au repos\n- Contraste AA en clair et sombre\n";
const CHECKLIST = "# Checklist de lancement\n\n- [x] Explorateur Windows 11\n- [x] Navigateur Chrome\n- [x] Onglets et historique\n- [ ] Vérification 320 px\n- [ ] Captures clair et sombre\n- [ ] Revue finale à 95/100\n";
const BUDGET = "Budget Q4 · Forma\n\nHébergement     120 €\nDesign          480 €\nPolice           90 €\nDivers           60 €\n---------------------\nTotal           750 €\n\nReste à valider : licences et sauvegardes.\n";
const IDEAS = "Idées du matin\n\n- Étiquettes de couleur sur les dossiers\n- Aperçu rapide au clavier (Espace)\n- Glisser-déposer entre deux onglets\n- Historique de recherche\n";
const SHORTCUTS = "# Raccourcis Windows\n\nCtrl + N  Nouvelle fenêtre\nCtrl + T  Nouvel onglet\nCtrl + L  Barre d'adresse\nAlt + ←   Précédent\nAlt + ↑   Dossier parent\nF2        Renommer\nSuppr     Corbeille\n";
const ARCHIVE = "Archive de notes\n\nSeptembre — refonte du bureau.\nOctobre — explorateur et onglets.\nNovembre — thèmes clair et sombre.\nDécembre — revue finale et captures.\n";
const README = "Bienvenue sur le Bureau Forma.\n\n- Double-cliquez sur un dossier pour l'ouvrir.\n- Les fichiers Markdown s'ouvrent dans l'aperçu.\n- Les raccourcis Internet s'ouvrent dans Chrome.\n\nTout reste local et réversible.\n";
const QA_COURSES = "- Pommes Gala\n- Lait demi-écrémé\n- Pâtes complètes\n- Tomates cerises\n- Pain de campagne\n- Avocats\n";
const QA_CREPES = "# Crêpes légères\nPour 4 personnes\n- 250 g de farine\n- 3 oeufs\n- 500 ml de lait\n- 30 g de beurre fondu\n- 1 pincée de sel\n";
const QA_ABOS = "Service;Jour;Prix\nNuage Fichiers;5;9,99\nMusique Atelier;12;10,99\nPresse Matin;19;7,50\n";
const QA_PRETS = '[{"item":"Perceuse","person":"Alex","days":12,"dir":"out"},{"item":"Roman polar","person":"Sam","days":5,"dir":"in"},{"item":"Cable USB-C","person":"Camille","days":20,"dir":"out"}]';
const BUDGET_CSV = "Catégorie,Prévu (€),Réel (€),Écart\nHébergement,120,118,-2\nDesign,480,520,+40\nPolices,90,90,0\nOutils,140,135,-5\nDivers,60,42,-18\nTotal,890,905,+15";
const INSTALLER_PDF = "Forma pour Windows 11\nGuide d'installation · Version 1.4\n\n1. Prérequis\nWindows 11 (22H2 ou ultérieur) · 4 Go de RAM · 180 Mo libres\n\n2. Installation\nLancez Forma_Setup.exe et suivez l'assistant, puis validez.\n\n3. Premier lancement\nConnectez-vous ou continuez en mode local, chiffré sur cet appareil.\n\n4. Désinstallation\nParamètres › Applications › Forma › Désinstaller.";
const PORTFOLIO_HTML = [
  `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Portfolio Forma — Carnet de projets</title><style>`,
  `*{box-sizing:border-box}body{margin:0;font-family:"Segoe UI",system-ui,sans-serif;color:#17202a;background:#f4f6f8}.page{min-height:100vh;padding:24px 26px;background:linear-gradient(180deg,#fff 0,transparent 42%)}header{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;border-bottom:1px solid #dde3ea;padding-bottom:14px}.kicker{font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#0f6cbd;font-weight:700}h1{margin:6px 0 0;font-family:Georgia,"Times New Roman",serif;font-size:34px;font-weight:500;letter-spacing:-.02em}.tabs{display:flex;gap:6px}.tabs button{cursor:pointer;border:0;border-radius:999px;padding:7px 12px;font:600 11px/1 inherit;color:#54606e;background:#e9eef3}.tabs button.on{background:#16212c;color:#fff}.grid{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:18px}article{background:#fff;border:1px solid #e1e6ec;border-radius:14px;overflow:hidden;box-shadow:0 14px 30px -24px rgba(20,40,60,.4)}.art{height:96px;position:relative;overflow:hidden}.a1{background:radial-gradient(circle at 28% 30%,#fff 0 12%,transparent 13%),linear-gradient(135deg,#0f6cbd,#7cc4f5)}.a2{background:radial-gradient(circle at 70% 34%,#ffd66b 0 16%,transparent 17%),linear-gradient(135deg,#1c2430,#43566b)}.a3{background:repeating-linear-gradient(90deg,#b45309 0 14px,#f0b25c 14px 28px)}.body{padding:10px 12px 12px}.body b{display:block;font-size:12px;letter-spacing:-.01em}.body span{display:block;margin-top:3px;font-size:10.5px;color:#65707d}.tag{display:inline-block;margin-top:7px;font-size:9px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#0f6cbd;background:#e7f1fb;border-radius:999px;padding:3px 7px}article[hidden]{display:none}@media(max-width:520px){.page{padding:16px}h1{font-size:26px}.grid{grid-template-columns:1fr}header{flex-direction:column;align-items:flex-start}}`,
  `</style></head><body><div class="page"><header><div><span class="kicker">Sélection 2026</span><h1>Carnet de projets</h1></div><div class="tabs"><button class="on" data-f="all">Tous</button><button data-f="produit">Produit</button><button data-f="marque">Marque</button></div></header>`,
  `<main class="grid"><article data-k="produit"><div class="art a1"></div><div class="body"><b>Forma — Bureau vivant</b><span>Fenêtres, explorateur et navigateur local.</span><i class="tag">Produit</i></div></article><article data-k="marque"><div class="art a2"></div><div class="body"><b>Lueur — Identité</b><span>Direction artistique et système typographique.</span><i class="tag">Marque</i></div></article><article data-k="produit"><div class="art a3"></div><div class="body"><b>Atelier — Modèles</b><span>Documents et présentations réutilisables.</span><i class="tag">Produit</i></div></article><article data-k="marque"><div class="art a1" style="filter:hue-rotate(150deg)"></div><div class="body"><b>Récit — Édition</b><span>Mise en page et carnet de lancement.</span><i class="tag">Marque</i></div></article></main></div>`,
  `<script>document.querySelectorAll(".tabs button").forEach(function(b){b.addEventListener("click",function(){document.querySelectorAll(".tabs button").forEach(function(x){x.classList.remove("on")});b.classList.add("on");var f=b.dataset.f;document.querySelectorAll("article").forEach(function(c){c.hidden=f!=="all"&&c.dataset.k!==f;});});});</script></body></html>`,
].join("");
const LANDING_HTML = [
  `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Forma — Vos décisions, en clair</title><style>`,
  `*{box-sizing:border-box}body{margin:0;font-family:"Segoe UI",system-ui,-apple-system,sans-serif;color:#1b1b1b;background:#f7f5f0}.page{min-height:100vh;padding:22px 26px;background:radial-gradient(520px 300px at 88% -4%,#dbeafe,transparent 72%),#f7f5f0}nav{display:flex;align-items:center;justify-content:space-between;font-size:13px}.logo{display:flex;align-items:center;gap:8px;font-weight:700;letter-spacing:-.02em}.dot{width:18px;height:18px;border-radius:6px;background:#141414}.links{display:flex;gap:15px;color:#6b655d}.links b{color:#141414;font-weight:600}.hero{display:grid;grid-template-columns:1.08fr .92fr;gap:24px;align-items:center;margin-top:30px}.eyebrow{font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:#b45309;font-weight:700}h1{margin:8px 0 10px;font-size:40px;line-height:1.02;letter-spacing:-.04em}h1 em{font-style:normal;color:#b45309}p{margin:0;color:#5c564e;font-size:13px;line-height:1.55;max-width:34ch}.actions{display:flex;gap:8px;margin-top:18px}button{cursor:pointer;border:0;border-radius:999px;padding:10px 17px;font:600 12px/1 inherit;transition:transform .18s ease,background .18s ease}button:active{transform:scale(.96)}.go{background:#141414;color:#fff}.go.done{background:#b45309}.ghost{background:#fff;color:#141414;box-shadow:inset 0 0 0 1px #ded8cc}.card{background:#fff;border:1px solid #e8e2d7;border-radius:18px;padding:15px;box-shadow:0 24px 48px -28px rgba(46,36,20,.4)}.card-top{display:flex;justify-content:space-between;align-items:center;font-size:10px;color:#8a8175;margin-bottom:6px}.pill{background:#f4efe6;color:#8a5a12;border-radius:999px;padding:3px 8px;font-weight:600}.bars{display:flex;align-items:flex-end;gap:7px;height:92px;padding:6px 4px 0}.bars i{flex:1;border-radius:6px 6px 3px 3px;background:#1c1c1c}.bars i:nth-child(2){background:#b45309}.bars i:nth-child(4){background:#3b82f6}.rows{display:grid;gap:6px;margin-top:12px}.row{display:flex;justify-content:space-between;font-size:11px;color:#5c564e;background:#f7f5f0;border-radius:9px;padding:8px 10px}.row b{color:#141414}.steps{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:24px}.steps article{background:#fff;border:1px solid #e8e2d7;border-radius:13px;padding:11px 12px}.steps small{display:block;font-size:10px;color:#b45309;font-weight:700;margin-bottom:4px}.steps strong{font-size:12px;letter-spacing:-.01em}@media(max-width:520px){.page{padding:16px}.links span:not(:first-child){display:none}.hero{grid-template-columns:1fr;gap:18px;margin-top:18px}h1{font-size:29px}.steps{gap:7px}.steps article{padding:9px}.bars{height:68px}}`,
  `</style></head><body><div class="page"><nav><span class="logo"><i class="dot"></i>Forma</span><span class="links"><b>Produit</b><span>Méthode</span><span>Tarifs</span><span>Journal</span></span></nav>`,
  `<section class="hero"><div><span class="eyebrow">Espace de décision</span><h1>Vos décisions,<br><em>en clair.</em></h1><p>Comparez, ajustez et partagez un plan lisible en quelques secondes. Sans tableur, sans mur de texte.</p><div class="actions"><button class="go" id="go">Essayer</button><button class="ghost">Voir la démo</button></div></div>`,
  `<div class="card"><div class="card-top"><span>Scénario · Aujourd'hui</span><span class="pill" id="pill">Brouillon</span></div><div class="bars"><i style="height:42%"></i><i style="height:74%"></i><i style="height:56%"></i><i style="height:90%"></i><i style="height:64%"></i><i style="height:48%"></i></div><div class="rows"><span class="row"><span>Scénario A</span><b>4 250 € / mois</b></span><span class="row"><span>Scénario B</span><b>3 890 € / mois</b></span><span class="row" id="status"><span>Verdict</span><b>Plan B retenu</b></span></div></div></section>`,
  `<section class="steps"><article><small>01</small><strong>Décrire</strong></article><article><small>02</small><strong>Comparer</strong></article><article><small>03</small><strong>Décider</strong></article></section></div>`,
  `<script>document.getElementById("go").addEventListener("click",function(){this.textContent="Prêt ✓";this.classList.add("done");document.getElementById("pill").textContent="Validé";document.getElementById("status").lastElementChild.textContent="Plan B signé";});</script></body></html>`,
].join("");

const folder = (id: string, name: string, parentId: string | null, modified: string): DesktopFileNode =>
  ({ id, name, kind: "folder", parentId, modified });

const file = (
  id: string,
  name: string,
  parentId: string,
  ext: DesktopFileExt,
  sizeLabel: string,
  modified: string,
  extra: Partial<DesktopFileNode> = {},
): DesktopFileNode => ({ id, name, kind: "file", parentId, ext, sizeLabel, modified, ...extra });

export function getNodeById(nodes: DesktopFileNode[], id: string): DesktopFileNode | undefined {
  return nodes.find((node) => node.id === id);
}

export function createInitialFs(lang: "fr" | "en"): DesktopFileNode[] {
  const fr = lang === "fr";
  return [
    folder("thispc", fr ? "Ce PC" : "This PC", null, STAMP),
    folder("home", fr ? "Accueil" : "Home", null, STAMP),
    { id: "drive-c", name: fr ? "Disque local (C:)" : "Local Disk (C:)", kind: "folder", parentId: "thispc", modified: "", sizeLabel: "476 Go" },
    folder("desktop", fr ? "Bureau" : "Desktop", "thispc", "14/12/2026 08:12"),
    folder("downloads", fr ? "Téléchargements" : "Downloads", "thispc", "13/12/2026 18:04"),
    folder("documents", "Documents", "thispc", "14/12/2026 09:42"),
    folder("pictures", fr ? "Images" : "Pictures", "thispc", "12/12/2026 20:15"),
    folder("trash", fr ? "Corbeille" : "Recycle Bin", null, STAMP),
    folder("doc-projets", "Projets", "documents", "14/12/2026 09:10"),
    folder("doc-notes", "Notes", "documents", "13/12/2026 22:48"),
    file("doc-roadmap", "Roadmap_Forma.md", "documents", "md", "2 Ko", "14/12/2026 09:42", { content: ROADMAP }),
    file("doc-budget", "Budget_Q4.txt", "documents", "txt", "1 Ko", "13/12/2026 16:20", { content: BUDGET }),
    file("doc-wiki", "Wikipédia_Favori.url", "documents", "url", "1 Ko", "11/12/2026 11:05", { url: "https://fr.wikipedia.org/wiki/Wikip%C3%A9dia:Accueil_principal" }),
    file("doc-portfolio", "Portfolio_Forma.html", "documents", "html", "4 Ko", "14/12/2026 09:36", { content: PORTFOLIO_HTML }),
    file("doc-budget-csv", "Budget_Q4.csv", "documents", "csv", "1 Ko", "14/12/2026 09:38", { content: BUDGET_CSV }),
    file("doc-map", "Carte_Paris.url", "documents", "url", "1 Ko", "11/12/2026 11:08", { url: "https://www.openstreetmap.org/export/embed.html?bbox=2.26%2C48.815%2C2.415%2C48.902&layer=mapnik" }),
    file("proj-landing", "Landing_Forma.html", "doc-projets", "html", "5 Ko", "14/12/2026 09:10", { content: LANDING_HTML }),
    file("proj-architecture", "Architecture_Desktop.md", "doc-projets", "md", "3 Ko", "14/12/2026 08:55", { content: ARCHITECTURE }),
    file("proj-checklist", "Checklist_Lancement.md", "doc-projets", "md", "2 Ko", "13/12/2026 19:30", { content: CHECKLIST }),
    file("proj-example", "Example_Site.url", "doc-projets", "url", "1 Ko", "10/12/2026 14:12", { url: "https://example.com" }),
    file("note-ideas", "Idées_Matin.txt", "doc-notes", "txt", "1 Ko", "13/12/2026 07:41", { content: IDEAS }),
    file("note-shortcuts", "Raccourcis_Windows.md", "doc-notes", "md", "2 Ko", "12/12/2026 17:26", { content: SHORTCUTS }),
    file("pic-bloom-light", "Forma_Bloom_Clair.png", "pictures", "png", "248 Ko", "12/12/2026 20:15", { accent: "#8CC7F2", art: "bloom-light" }),
    file("pic-bloom-dark", "Forma_Bloom_Sombre.png", "pictures", "png", "232 Ko", "12/12/2026 20:16", { accent: "#2C6E9B", art: "bloom-dark" }),
    file("pic-wireframe", "Wireframe_Bureau.png", "pictures", "png", "186 Ko", "12/12/2026 20:18", { accent: "#AFC0CE", art: "wireframe" }),
    file("dl-installer", "Installer_Forma_Win11.pdf", "downloads", "pdf", "1,8 Mo", "13/12/2026 18:04", { content: INSTALLER_PDF }),
    file("dl-archive", "Archive_Notes.txt", "downloads", "txt", "4 Ko", "11/12/2026 09:32", { content: ARCHIVE }),
    file("desk-readme", "Lisez-moi.txt", "desktop", "txt", "1 Ko", "14/12/2026 08:12", { content: README }),
    folder("desk-forma-qa", "Forma-QA", "desktop", STAMP),
    file("qa-courses", "Courses_Semaine.txt", "desk-forma-qa", "txt", "1 Ko", STAMP, { content: QA_COURSES }),
    file("qa-crepes", "Recette_Crepes.md", "desk-forma-qa", "md", "1 Ko", STAMP, { content: QA_CREPES }),
    file("qa-abos", "Abonnements.csv", "desk-forma-qa", "csv", "1 Ko", STAMP, { content: QA_ABOS }),
    file("qa-prets", "Prets.json", "desk-forma-qa", "txt", "1 Ko", STAMP, { content: QA_PRETS }),
  ];
}

function descendants(nodes: DesktopFileNode[], rootId: string): DesktopFileNode[] {
  const found: DesktopFileNode[] = [];
  const queue: string[] = [rootId];
  for (let depth = 0; depth < 24 && queue.length > 0; depth += 1) {
    const current = queue.shift();
    if (!current) break;
    for (const node of nodes) {
      if (node.parentId === current) {
        found.push(node);
        if (node.kind === "folder") queue.push(node.id);
      }
    }
  }
  return found;
}

function isTrashed(nodes: DesktopFileNode[], node: DesktopFileNode): boolean {
  let current: DesktopFileNode | undefined = node;
  for (let depth = 0; current && depth < 24; depth += 1) {
    if (current.parentId === "trash") return true;
    current = current.parentId ? getNodeById(nodes, current.parentId) : undefined;
  }
  return false;
}

export function getFolderChildren(nodes: DesktopFileNode[], folderId: string, query = ""): DesktopFileNode[] {
  const q = query.trim().toLocaleLowerCase("fr");
  let items: DesktopFileNode[];
  if (folderId === "home") {
    const pinned = ["desktop", "documents", "downloads", "pictures"]
      .map((id) => getNodeById(nodes, id))
      .filter((node): node is DesktopFileNode => Boolean(node));
    items = [...pinned, ...nodes.filter((node) => node.kind === "file" && !isTrashed(nodes, node)).slice(0, 5)];
  } else if (folderId === "thispc") {
    items = nodes.filter((node) => node.parentId === "thispc");
  } else if (folderId === "drive-c") {
    items = nodes.filter((node) => node.parentId === "thispc" && node.id !== "drive-c");
  } else {
    items = q ? descendants(nodes, folderId) : nodes.filter((node) => node.parentId === folderId);
  }
  const filtered = items.filter((node) => !q || node.name.toLocaleLowerCase("fr").includes(q));
  if (folderId === "home" || folderId === "thispc" || folderId === "drive-c") return filtered;
  return [...filtered].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, "fr") : a.kind === "folder" ? -1 : 1));
}

export function getBreadcrumbs(nodes: DesktopFileNode[], folderId: string): { id: string; name: string }[] {
  const chain: DesktopFileNode[] = [];
  let current = getNodeById(nodes, folderId);
  for (let depth = 0; current && depth < 16; depth += 1) {
    chain.unshift(current);
    current = current.parentId ? getNodeById(nodes, current.parentId) : undefined;
  }
  return chain.map((node) => ({ id: node.id, name: node.name }));
}

function uniqueId(nodes: DesktopFileNode[], prefix: string): string {
  for (let index = 1; index < 1000; index += 1) {
    const id = `${prefix}-${index}`;
    if (!nodes.some((node) => node.id === id)) return id;
  }
  return `${prefix}-x`;
}

function uniqueName(nodes: DesktopFileNode[], parentId: string, base: string): string {
  if (!nodes.some((node) => node.parentId === parentId && node.name === base)) return base;
  const dot = base.lastIndexOf(".");
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const tail = dot > 0 ? base.slice(dot) : "";
  for (let index = 2; index < 100; index += 1) {
    const candidate = `${stem} (${index})${tail}`;
    if (!nodes.some((node) => node.parentId === parentId && node.name === candidate)) return candidate;
  }
  return base;
}

export function createNewNode(
  nodes: DesktopFileNode[],
  parentId: string,
  kind: "folder" | "file",
  lang: "fr" | "en",
  ext: "txt" | "md" = "txt",
): { nodes: DesktopFileNode[]; created: DesktopFileNode } {
  const fr = lang === "fr";
  const base = kind === "folder"
    ? (fr ? "Nouveau dossier" : "New folder")
    : ext === "md" ? (fr ? "Nouvelle note.md" : "New note.md") : `${fr ? "Nouveau document" : "New document"}.txt`;
  const created: DesktopFileNode = kind === "folder"
    ? { id: uniqueId(nodes, "folder"), name: uniqueName(nodes, parentId, base), kind, parentId, modified: STAMP }
    : { id: uniqueId(nodes, "file"), name: uniqueName(nodes, parentId, base), kind, parentId, ext, modified: STAMP, sizeLabel: fr ? "0 octet" : "0 bytes", content: "" };
  return { nodes: [...nodes, created], created };
}

export function renameFsNode(nodes: DesktopFileNode[], id: string, nextName: string): DesktopFileNode[] {
  const name = nextName.trim();
  if (!name) return nodes;
  return nodes.map((node) => (node.id === id ? { ...node, name } : node));
}

export function deleteFsNode(nodes: DesktopFileNode[], id: string): DesktopFileNode[] {
  const target = getNodeById(nodes, id);
  if (!target || !target.parentId || target.parentId === "thispc" || target.id === "trash") return nodes;
  if (target.parentId !== "trash") {
    const originalParentId = target.parentId;
    return nodes.map((node) => (node.id === id ? { ...node, parentId: "trash", originalParentId } : node));
  }
  const doomed = new Set([id]);
  for (let pass = 0; pass < 24; pass += 1) {
    for (const node of nodes) if (node.parentId && doomed.has(node.parentId)) doomed.add(node.id);
  }
  return nodes.filter((node) => !doomed.has(node.id));
}

export function restoreFsNode(nodes: DesktopFileNode[], id: string): DesktopFileNode[] {
  const target = getNodeById(nodes, id);
  if (!target || target.parentId !== "trash") return nodes;
  const parent = target.originalParentId ? getNodeById(nodes, target.originalParentId) : undefined;
  const valid = parent && parent.kind === "folder" && parent.id !== "trash" && parent.id !== "thispc" &&
    parent.id !== "drive-c" && parent.id !== "home" && !isTrashed(nodes, parent);
  const destination = valid && parent ? parent.id : "desktop";
  const name = uniqueName(nodes, destination, target.name);
  return nodes.map((node) => {
    if (node.id !== id) return node;
    const restored: DesktopFileNode = { ...node, parentId: destination, name };
    delete restored.originalParentId;
    return restored;
  });
}

export function emptyTrashNodes(nodes: DesktopFileNode[]): DesktopFileNode[] {
  const doomed = new Set(descendants(nodes, "trash").map((node) => node.id));
  return doomed.size === 0 ? nodes : nodes.filter((node) => !doomed.has(node.id));
}

export function moveFsNode(nodes: DesktopFileNode[], id: string, targetParentId: string): DesktopFileNode[] {
  const node = getNodeById(nodes, id);
  const target = getNodeById(nodes, targetParentId);
  if (!node || !node.parentId || !target || target.kind !== "folder") return nodes;
  if (node.parentId === targetParentId || node.id === "thispc" || node.id === "trash" || node.id === "drive-c") return nodes;
  if (targetParentId === "thispc" || targetParentId === "drive-c" || targetParentId === "home") return nodes;
  if (targetParentId !== "trash" && isTrashed(nodes, target)) return nodes;
  if (isSameOrInside(nodes, targetParentId, node.id)) return nodes;
  const originalParentId = node.parentId;
  const name = uniqueName(nodes, targetParentId, node.name);
  return nodes.map((item) => {
    if (item.id !== id) return item;
    const moved: DesktopFileNode = { ...item, parentId: targetParentId, name };
    if (targetParentId === "trash") moved.originalParentId = originalParentId;
    else delete moved.originalParentId;
    return moved;
  });
}

function copyLabel(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)} - copie${name.slice(dot)}` : `${name} - copie`;
}

function isSameOrInside(nodes: DesktopFileNode[], candidateId: string, ancestorId: string): boolean {
  for (let node = getNodeById(nodes, candidateId), depth = 0; node && depth < 24; depth += 1) {
    if (node.id === ancestorId) return true;
    node = node.parentId ? getNodeById(nodes, node.parentId) : undefined;
  }
  return false;
}

export function duplicateFsNode(nodes: DesktopFileNode[], id: string, targetParentId?: string): DesktopFileNode[] {
  const source = getNodeById(nodes, id);
  if (!source || !source.parentId || isTrashed(nodes, source)) return nodes;
  const parentId = targetParentId ?? source.parentId;
  if (isSameOrInside(nodes, parentId, source.id)) return nodes;
  const copies: DesktopFileNode[] = [];
  const clone = (node: DesktopFileNode, nextParentId: string): void => {
    const nextId = uniqueId([...nodes, ...copies], "copy");
    copies.push({ ...node, id: nextId, parentId: nextParentId, name: uniqueName([...nodes, ...copies], nextParentId, copyLabel(node.name)) });
    nodes.filter((child) => child.parentId === node.id).forEach((child) => clone(child, nextId));
  };
  clone(source, parentId);
  return [...nodes, ...copies];
}

export function fileTypeLabel(node: DesktopFileNode, lang: "fr" | "en"): string {
  const fr = lang === "fr";
  if (node.id === "drive-c") return fr ? "Disque local" : "Local disk";
  if (node.kind === "folder") return fr ? "Dossier de fichiers" : "File folder";
  switch (node.ext) {
    case "md": return fr ? "Document Markdown" : "Markdown document";
    case "txt": return node.name.endsWith(".json") ? (fr ? "Document JSON" : "JSON document") : (fr ? "Document texte" : "Text document");
    case "url": return fr ? "Raccourci Internet" : "Internet shortcut";
    case "png": return fr ? "Image PNG" : "PNG image";
    case "pdf": return fr ? "Document PDF" : "PDF document";
    case "html": return fr ? "Page HTML" : "HTML page";
    case "csv": return fr ? "Tableur CSV" : "CSV spreadsheet";
    default: return fr ? "Fichier" : "File";
  }
}
