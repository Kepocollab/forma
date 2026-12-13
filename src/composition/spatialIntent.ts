/** Restricted on-device construction: units and counts must be in the request.
 * Unknown sizes remain null; an untitled item gets an ordinal, never an invented description. */
type Piece = {id:string; label:string; w:number|null; h:number|null; kind:string};
export type Room = {width:number; height:number; items:Piece[]; title:string};
type Size = {width:number; height:number; start:number; end:number};
const kinds: Record<string, [string,string,string]> = {
  oeuvre:["Œuvre","Artwork","object"], artwork:["Œuvre","Artwork","object"], work:["Œuvre","Work","object"],
  cadre:["Cadre","Frame","object"], frame:["Cadre","Frame","object"], affiche:["Affiche","Poster","object"],
  tableau:["Tableau","Painting","object"], painting:["Tableau","Painting","object"], poster:["Affiche","Poster","object"],
  gravure:["Gravure","Print","object"], print:["Estampe","Print","object"], photo:["Photo","Photo","object"],
  caisse:["Caisse","Crate","object"], boite:["Boîte","Box","object"], carton:["Carton","Box","object"],
  crate:["Caisse","Crate","object"], box:["Boîte","Box","object"], bin:["Bac","Bin","object"], bac:["Bac","Bin","object"],
  module:["Module","Module","object"], item:["Objet","Item","object"], objet:["Objet","Item","object"],
  object:["Objet","Object","object"], piece:["Pièce","Piece","object"], meuble:["Meuble","Cabinet","object"],
  cabinet:["Meuble","Cabinet","object"], fauteuil:["Fauteuil","Armchair","object"],
  chaise:["Chaise","Chair","object"], chair:["Chaise","Chair","object"], bench:["Banc","Bench","object"],
  desk:["Bureau","Desk","object"], bureau:["Bureau","Desk","object"], etabli:["Établi","Workbench","object"],
  workbench:["Établi","Workbench","object"], plante:["Plante","Plant","object"], plant:["Plante","Plant","object"],
  lit:["Lit","Bed","object"], bed:["Lit","Bed","object"], sofa:["Canapé","Sofa","object"], canape:["Canapé","Sofa","object"],
  bookshelf:["Étagère","Bookshelf","object"], etagere:["Étagère","Shelf","object"],
  stand:["Stand","Stand","object"], machine:["Machine","Machine","object"], palette:["Palette","Pallet","object"],
  pallet:["Palette","Pallet","object"], pot:["Pot","Pot","object"], sculpture:["Sculpture","Sculpture","object"],
  bag:["Sac","Bag","object"], sac:["Sac","Bag","object"],
  cimaise:["Cimaise","Display wall","wall"], mur:["Mur","Wall","wall"], wall:["Mur","Wall","wall"],
  projection:["Projection","Projection","zone"], table:["Table","Table","fixture"],
};
export const counts:Record<string,number> = {
  un:1,une:1,a:1,an:1,one:1,two:2,deux:2,three:3,trois:3,four:4,quatre:4,five:5,cinq:5,six:6,
  seven:7,sept:7,eight:8,huit:8,nine:9,neuf:9,ten:10,dix:10,eleven:11,onze:11,twelve:12,douze:12,
};
export function plain(s:string) { return s.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase().replace(/œ/g,"oe"); }
const base = /\b(?:salle|atelier|piece|room|floor|gallery|galerie|workshop|shelf|etagere|plateau|bureau|meuble|surface|stand|tablette|jardin|garden|space|rack|plan|layout|canvas|espace|mur|wall|garage)\b/;
const size = /(?<![\d.,-])(\d+(?:[.,]\d+)?)\s*(mm|cm|m(?:et(?:er|re)s?)?)?\s*(?:x|×|\*|par|by|sur)\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m(?:et(?:er|re)s?)?)\b/g;
const meter = (s:string,unit?:string) => Number(s.replace(",","."))/(unit==="cm"?100:unit==="mm"?1000:1);

function sizes(text:string) {
  return Array.from(text.matchAll(size), m => ({
    width:meter(m[1]!,m[2]??m[4]),height:meter(m[3]!,m[4]), start:m.index,end:m.index+m[0].length,
  }));
}
function roomSize(text:string,dims:Size[]) {
  // Choose the area by proximity to its noun, not the first numbers in the sentence.
  const candidates = dims.map(d => {
    const left=text.slice(Math.max(0,d.start-38),d.start);
    const right=text.slice(d.end,d.end+21);
    const distance = left.replace(/^[\s\S]*\b(?:salle|piece|workshop|atelier|room|floor|gallery|galerie|etagere|shelf|plan|canvas|garage|stand|jardin|garden|rack|surface|space|mur|wall|plateau)\b/,"").length;
    return { ...d, score:base.test(left)&&distance<=13?3:/^\s+(?:workshop|room|floor|gallery|shelf|rack|surface|space|garage|canvas|stand|wall)\b/.test(right)?2:0 };
  });
  const marked=candidates.filter(d=>d.score>0).sort((a,b)=>b.score-a.score);
  return marked[0];
}

function pieces(text:string,area:Size,dims:Size[],fr:boolean): Piece[] | null {
  const pattern = new RegExp(String.raw`\b(\d+|${Object.keys(counts).join("|")})\s+(?:(?:ficti\w+|movable|display|central|centrale|mobile|small|large|petit\w*|grande?s?|zone de|coin)\s+)?([a-z]+)\b`,"g");
  const items:Piece[]=[];
  const door = /\b(?:entree|porte|entrance|door)\s+(?:(?:au|a|a l'|a l’|on the|to the|on|to|side|cote)\s*)?(nord|sud|est|ouest|north|south|west|east)\b|\b(north|south|west|east)\s+(?:door|entrance)\b/.exec(text);
  if (door) {
    const direction = door[1] ?? door[2]!;
    const label = fr?"Entrée":"Entrance";
    const dir = ({nord:"north",sud:"south",est:"east",ouest:"west"} as Record<string,string>)[direction] ?? direction;
    items.push({id:"door",label,w:null,h:null,kind:"door-"+dir});
  }
  const seen=new Map<string,number>();
  for (const match of text.matchAll(pattern)) {
    const quantity=Number(match[1]) || (Object.hasOwn(counts,match[1]!) ? counts[match[1]!] : 0);
    const raw=match[2]!;
    const key=/^(boxes|benches|workbenches)$/.test(raw)?raw.slice(0,-2):raw.replace(/(tableau|bureau)x$/,"$1").replace(/s$/,"");
    if (!Object.hasOwn(kinds,key)) continue;
    const tail=match.index+match[0].length;
    const category=kinds[key]!;
    if (match.index < area.start && area.start-tail<=12 && base.test(key)) continue;
    if (/(?:sans|no|without|pas de)\s*$/.test(text.slice(Math.max(0,match.index-15), match.index))) continue;
    const dim=dims.find(d=>d.start!==area.start && d.start>=tail &&
      /^(?:\s*(?:de|of|mesurant|each|measuring|sized?|size|chacune?|format|:|\()?\s*)$/.test(text.slice(tail,d.start)));
    const lead=dims.find(d=>d.start!==area.start && new RegExp(String.raw`(?:each|chaque)\s+${key}\s+(?:measures?|is|mesure|fait)\s*$`).test(text.slice(Math.max(0,d.start-70),d.start)));
    const own=dim ?? lead;
    const previous=seen.get(key)??0;
    // A later reference to one item isn't a second batch. An explicitly measured batch is.
    if (previous && !dim) continue;
    if (!quantity || quantity+items.length>24 || (own && (own.width <= 0 || own.height <= 0))) return null;
    seen.set(key,previous+quantity);
    for(let i=0;i<quantity;i++) {
      items.push({id:key+"-"+(previous+i+1),label:category[fr?0:1]+(previous+quantity>1?" "+(previous+i+1):""),w:own?.width??null,h:own?.height??null,kind:category[2]});
    }
  }
  if (!items.some(it=>it.kind==="object")) for (const item of items) if (item.kind==="fixture") item.kind="object";
  return items;
}

export function spatialRequest(prompt:string,fr:boolean):Room | {issue:string} | null {
  const text=plain(prompt);
  const dims=sizes(text);
  const wantsPlan=/\b(?:plan (?:de|du|vu|a l|au)|floor ?plan|layout|dispos\w*|chevauch\w*|collision\w*|plac\w*|deplac\w*|drag\w*|arrang\w*|position\w*|agenc\w*|install\w*|rang\w*|dessin\w*|move|accroch\w*)\b/.test(text);
  if (!base.test(text) || (!wantsPlan&&!dims.length) || /\b(?:sans|without|no|pas de) (?:floor )?plan\b/.test(text)) return null;
  if (!dims.length && !/\b(salle|room|floor|etagere|shelf|garage|atelier|gallery|galerie|rack|mur|wall)\b/.test(text)) return null;
  const area=roomSize(text,dims);
  if (!area || area.width<=0 || area.height<=0 || area.width>1000 || area.height>1000)
    return {issue:fr?"Quelles sont les dimensions de la surface ? Indique largeur × profondeur en m ou cm.":"How large is the area? Give width × depth in metres or cm."};
  const items=pieces(text,area,dims,fr);
  if (!items?.some(item=>item.kind==="object"))
    return {issue:fr?"Quels objets faut-il placer ? Donne leur nombre et leur nom, par exemple « 3 boîtes » (24 éléments au maximum).":"How many objects? Include a count and name, e.g. “3 boxes” (24 items maximum)."};
  const title=fr?"Plan de placement":"Layout";
  return {title,width:area.width,height:area.height,items};
}
