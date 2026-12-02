"use strict";

const $ = selector => document.querySelector(selector);
const stage = $("#stage"), layer = $("#nodes"), panel = $("#inspector"), search = $("#search");
const scene = createScene($("#landscape"));
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const groups = ["input","context","execution","world"];
const byId = new Map(atlas.nodes.map(n => [n.id,n]));
const sourceBase = "https://github.com/JeensLab/AI-Companion";
const revision = "234b6755e9f893740874324250c235945d80e31a";
const sourceRoot = "src/main/java/dev/aicompanion/";
const sourceURL = path => {
  const file = path.startsWith("../../") ? path.slice(6) : sourceRoot+path;
  return sourceBase+"/"+(file.endsWith("/")?"tree/":"blob/")+revision+"/"+file;
};
$("#source-link").href = sourceBase+"/tree/"+revision;
const parentOf = n => n.type==="root" ? null : n.type==="hub" ? "oleg" : n.parent || n.group;
const children = id => atlas.nodes.filter(n => parentOf(n)===id);
const countText=(n,one,few,many)=>n+" "+({one:one,few:few}[new Intl.PluralRules("ru").select(n)]||many);
const branchCount=id=>atlas.nodes.filter(n=>n.group===id && n.type!=="hub").length;
const groupTitles = { input:"Ввод и планирование", context:"Контекст и память", execution:"Исполнение", world:"Игровая механика" };
const shortNames = {input:"Ввод",context:"Память",execution:"Исполнение",world:"Мир"};
// Primary modules stay in fixed rows. Open details occupy the outer column of their branch.
const moduleRows = {
  input:["local","chat","model","codec","voice"],
  context:["memory","snapshot","knowledge","social","terrain"],
  execution:["queue","runner","port","report","agenda"],
  world:["entity","navigation","work","combat","autonomy","persistence"]
};
function overviewPositions(){
  const positions=new Map([["oleg",[0,12]]]);
  groups.forEach((id,index)=>{
    const side=index%2===0?-1:1, center=index<2?-151:159;
    const row=moduleRows[id];
    positions.set(id,[side*155,center]);
    row.forEach((module,i)=>{
      const y=center+(i-(row.length-1)/2)*48;
      const rowInset=[-11,2,13,5,-7,-14][i];
      positions.set(module,[side*(360+rowInset),y]);
    });
  });
  return positions;
}
const mapPositions=overviewPositions();
const expandedBranches=new Set();
const branchSide=id=>Math.sign(mapPositions.get(id)[0]);
function expandBranch(id){
  for(const other of expandedBranches){if(branchSide(other)===branchSide(id))expandedBranches.delete(other);}
  expandedBranches.add(id);
}
const layers={structure:true,relations:true};
const routes=atlas.routes;
let mode="map", group=null, selected="oleg", route="local", step=0, timer=0;
let width=0,height=0,items=[],edges=[],hover=null,focusReturn=null;
const camera={cx:0,cy:0,angle:0,pitch:1,scale:1,headSize:75};
const pose={zoom:1,angle:0,pitch:1,dx:0,dy:0};
const rest={yaw:.31,pitch:.24};
const gaze={...rest}, target={...rest};
let gazeFrame=0,previousTime=0;
let smileAmount=0,smileUntil=0,smileFrame=0,smileStarted=0,smileFrom=0;
function smileAtPlayer(){
  const now=performance.now();
  smileFrom=smileAmount;smileStarted=now;smileUntil=now+1200;
  if(smileFrame)cancelAnimationFrame(smileFrame);
  function animateSmile(time){
    if(time<smileUntil)smileAmount=motion.matches?1:smileFrom+(1-smileFrom)*Math.min(1,(time-smileStarted)/120);
    else smileAmount=motion.matches?0:Math.max(0,1-(time-smileUntil)/230);
    scene.paintHead(gaze.yaw,gaze.pitch,smileAmount);
    smileFrame=time<smileUntil || smileAmount>0 ? requestAnimationFrame(animateSmile):0;
  }
  animateSmile(now);
}
const buttons=new Map();
const pathNodes=()=>routes[route].steps.map(entry=>entry.node);
const stepLabel=entry=>entry.label||nodeTitle(byId.get(entry.node));
const nodeTitle=n=>groupTitles[n.id]||n.title;
function element(tag,kind="",text=""){
  const el=document.createElement(tag);
  if(kind) el.className=kind;
  if(text) el.textContent=text;
  return el;
}
function button(text, callback, kind=""){
  const el=element("button",kind,text);
  el.type="button"; el.addEventListener("click",callback);
  return el;
}
for(const n of atlas.nodes){
  const el=button("",event=>{
    if(n.id==="oleg" && !event.target.closest(".node-title")){smileAtPlayer();return;}
    choose(n.id,{trigger:el,open:true,toggle:true});
  },"node "+(n.type||"leaf"));
  if(n.id==="oleg")el.title="Нажмите на голову, и Олег улыбнётся";
  if(!n.type && !n.parent)el.classList.add("primary");
  if(n.parent)el.classList.add("detail-node");
  el.dataset.id=n.id; el.setAttribute("aria-label",nodeTitle(n));
  el.style.setProperty("--tone",scene.palette[n.group]||scene.palette.oleg);
  el.append(element("span","hit"),element("strong","node-title",nodeTitle(n)),element("small","node-meta"));
  el.addEventListener("pointerenter",()=>{if(!pointers.size){hover=n.id;updateLayout();draw();}});
  el.addEventListener("pointerleave",()=>{hover=null;updateLayout();draw();});
  el.addEventListener("focus",()=>{
    if(!el.matches(":focus-visible")) return;
    const n=items.find(item=>item.id===el.dataset.id);
    if(!n)return;
    const p=scene.project(n.x,n.y);
    if(p.x<20 || p.x>width-20 || p.y<65 || p.y>height-50){
      pose.dx+=width/2-p.x; pose.dy+=height/2-p.y; draw();
    }
  });
  if(children(n.id).length && !n.type)el.querySelector(".node-title").append(element("span","disclosure"));
  layer.append(el); buttons.set(n.id,el);
}
function updateLayout(){
  const narrow=width<625;
  const chain=mode==="flow"?pathNodes():[];
  const visible=atlas.nodes.filter(n=>!n.parent || (mode==="flow"?chain.includes(n.id):expandedBranches.has(n.parent)));
  const positions=new Map(mapPositions);
  const revealed=new Map();
  for(const n of visible){
    if(!n.parent)continue;
    if(!revealed.has(n.parent))revealed.set(n.parent,[]);
    revealed.get(n.parent).push(n.id);
  }
  for(const side of [-1,1]){
    const branches=[...revealed.keys()].filter(id=>branchSide(id)===side)
      .sort((a,b)=>mapPositions.get(a)[1]-mapPositions.get(b)[1]);
    let nextRow=-265;
    for(const parent of branches){
      const list=revealed.get(parent),span=(list.length-1)*43;
      const start=Math.max(nextRow,Math.min(272-span,mapPositions.get(parent)[1]-span/2));
      list.forEach((id,i)=>positions.set(id,[side*578,start+i*43]));
      nextRow=start+span+43;
    }
  }
  for(const [id,el] of buttons){
    el.hidden=!positions.has(id);
    const badge=el.querySelector(".disclosure");
    if(badge){
      const open=revealed.has(id);
      el.setAttribute("aria-expanded",String(open));
      badge.textContent=open?"−"+revealed.get(id).length:"+"+children(id).length;
      badge.title=open?"Свернуть детали":"Раскрыть детали";
    }
  }
  items=visible.map(n=>{
    let [x,y]=positions.get(n.id);
    if(narrow){y*=2.6;if(n.type==="hub")x=Math.sign(x)*222;}
    return {...n,x,y};
  });
  const points=new Map(items.map(n=>[n.id,n]));
  const focus=selected==="oleg" ? hover||selected : selected;
  const related=new Set([focus]);
  const add=(a,b,kind,traceIndex=-1)=>{
    const from=points.get(a),to=points.get(b);
    if(!from||!to)return;
    const adjacent=a===focus || b===focus;
    if(adjacent){related.add(a);related.add(b);}
    const member=byId.get(focus)?.type==="hub" && group && from.group===group && to.group===group;
    const strong=kind==="trace" || adjacent || (kind==="structure" && (member || selected==="oleg" && !hover && from.id==="oleg"));
    edges.push({a:from,b:to,color:kind==="trace"?"#d3ffa3":scene.palette[kind==="structure"?to.group:from.group]||scene.palette.oleg,
      strong,signal:kind==="relation" && mode!=="flow" && selected!=="oleg" && (a===selected || b===selected) || kind==="trace" && traceIndex===step,muted:mode==="flow" || (focus!=="oleg" && !strong),kind,traceIndex});
  };
  edges=[];
  if(layers.relations)for(const [from,to] of atlas.links)add(from,to,"relation");
  if(layers.structure)for(const n of items){const parent=parentOf(n);if(parent)add(parent,n.id,"structure");}
  const traceEdges=new Map();
  for(let i=1;i<chain.length;i++){
    const key=chain[i-1]+"/"+chain[i];
    if(!traceEdges.has(key)||i===step)traceEdges.set(key,i);
  }
  for(const i of traceEdges.values())add(chain[i-1],chain[i],"trace",i);
  routeConnections();
  edges.sort((a,b)=>Number(a.strong)-Number(b.strong) || Number(a.signal)-Number(b.signal));
  for(const n of items){
    const el=buttons.get(n.id);
    const onTrace=chain.includes(n.id);
    const dim=chain.length?!onTrace:focus!=="oleg" && !related.has(n.id) && !(group===n.group && byId.get(focus)?.type==="hub");
    el.classList.toggle("muted",!!dim);
    el.classList.toggle("near",related.has(n.id)||onTrace);
    const inward=n.type || n.parent ? false : [...revealed.keys()].some(id=>branchSide(id)===Math.sign(n.x));
    el.classList.toggle("label-in-left",inward && n.x>0);
    el.classList.toggle("label-in-right",inward && n.x<0);
  }
}
// Modules in one column get separate side lanes. Cross-column links use the space between rows.
function routeConnections(){
  const lanes=new Map();
  const links=edges.filter(e=>e.kind==="relation" || e.kind==="trace");
  const treeY=items.map(n=>n.y);
  const mobile=width<625?2.6:1;
  const routed=new Map();
  for(const e of [...links].sort((a,b)=>Math.abs(a.b.y-a.a.y)-Math.abs(b.b.y-b.a.y))){
    const {a,b}=e,key=a.id+"/"+b.id;
    if(routed.has(key)){e.waypoints=routed.get(key);continue;}
    const side=Math.sign(a.x),sameColumn=side===Math.sign(b.x) && Math.abs(a.x-b.x)<60;
    const interval=[Math.min(a.y,b.y),Math.max(a.y,b.y)];
    if(sameColumn){
      const column=side*(a.parent?572:360);
      if(!lanes.has(column))lanes.set(column,[]);
      const tracks=lanes.get(column);
      let lane=tracks.findIndex(ranges=>ranges.every(([lo,hi])=>hi<interval[0] || lo>interval[1]));
      if(lane<0){lane=tracks.length;tracks.push([]);}
      tracks[lane].push(interval);
      const x=column+side*(44+lane*17);
      e.waypoints=[a,{x,y:a.y},{x,y:b.y},b];
    }else{
      const lane=atlas.links.findIndex(([from,to])=>from===a.id && to===b.id);
      const offset=(Math.max(0,lane)%6)*9;
      const inside=n=>Math.sign(n.x)*(n.parent?515-offset:285-offset);
      const x1=inside(a),x2=inside(b);
      const mid=(a.y+b.y)/2;
      const bridges=Array.from({length:35},(_,i)=>(i-17)*18*mobile)
        .filter(y=>treeY.every(row=>Math.abs(y-row)>8*mobile))
        .filter(y=>side===Math.sign(b.x) || y < -145*mobile || y > 52*mobile);
      const y=bridges.sort((u,v)=>Math.abs(u-mid)-Math.abs(v-mid))[0]??mid;
      e.waypoints=[a,{x:x1,y:a.y},{x:x1,y},{x:x2,y},{x:x2,y:b.y},b];
    }
    routed.set(key,e.waypoints);
  }
}
function draw(){
  if(!width||!height)return;
  const small=width<625;
  const top=small?76:73, foot=small?140:90;
  const span=1350;
  const scale=Math.max(.22,Math.min((width-12)/span,(height-top-foot)/(small?1560:645),1.62));
  Object.assign(camera,{ cx:width/2+pose.dx,cy:top+(height-top-foot)/2+pose.dy,
    scale:scale*pose.zoom,angle:pose.angle,pitch:pose.pitch,headSize:small?135:91 });
  stage.classList.toggle("compact-labels",camera.scale<.64);
  stage.classList.toggle("tiny-labels",camera.scale<.48);
  scene.render(camera,items,edges,selected,hover,mode);
  scene.paintHead(gaze.yaw,gaze.pitch,smileAmount);
  const showNumbers=mode==="flow";
  for(const n of items){
    const el=buttons.get(n.id), p=scene.project(n.x,n.y);
    const isRoot=n.id==="oleg", hub=n.type==="hub";
    const shape=(isRoot?camera.headSize*1.2:hub?75:22)*camera.scale;
    const lift=(isRoot?camera.headSize*1.3:hub?40:19)*camera.scale;
    const meta=el.lastElementChild;
    if(n.parent){
      const inset=small?34:78;
      const shift=p.x>=0 && p.x<=width ? Math.max(inset,Math.min(width-inset,p.x))-p.x : 0;
      el.style.setProperty("--label-shift",shift+"px");
    }
    el.style.left=p.x+"px";el.style.top=p.y+"px";el.style.setProperty("--hit-w",Math.max(26,shape)+"px");
    el.style.setProperty("--hit-h",Math.max(24,isRoot?lift*1.48:lift*1.18)+"px");
    el.style.setProperty("--lift",Math.max(7,isRoot?lift*1.35:lift)+"px");
    el.style.setProperty("--drop",(isRoot?Math.max(17,camera.headSize*.60*camera.scale):hub?Math.max(13,22*camera.scale):Math.max(5,6*camera.scale))+"px");
    el.setAttribute("aria-pressed",String(n.id===selected));
    el.classList.toggle("current-step",mode==="flow" && n.id===selected);
    const caption=isRoot?"AI-COMPANION":hub?countText(branchCount(n.id),"узел","узла","узлов"):
      showNumbers ? routes[route].steps.flatMap((entry,i)=>entry.node===n.id?[String(i+1).padStart(2,"0")]:[]).join(" · ") : "";
    if(meta.textContent!==caption) meta.textContent=caption;
  }
  $("#zoom").textContent=Math.round(pose.zoom*100)+"%";
}
function easeGaze(time){
  const dt=previousTime?Math.min(time-previousTime,65):16;
  previousTime=time;
  const k=1-Math.exp(-dt/78);
  gaze.yaw+=(target.yaw-gaze.yaw)*k; gaze.pitch+=(target.pitch-gaze.pitch)*k;
  if(Math.abs(target.yaw-gaze.yaw)+Math.abs(target.pitch-gaze.pitch)<.001){
    Object.assign(gaze,target);gazeFrame=0;previousTime=0;
  }else gazeFrame=requestAnimationFrame(easeGaze);
  scene.paintHead(gaze.yaw,gaze.pitch,smileAmount);
}
function aim(yaw=rest.yaw,pitch=rest.pitch){
  if(motion.matches){Object.assign(gaze,rest);return;}
  Object.assign(target,{yaw,pitch});
  if(!gazeFrame){previousTime=0;gazeFrame=requestAnimationFrame(easeGaze);}
}
motion.addEventListener("change",()=>{cancelAnimationFrame(gazeFrame);gazeFrame=0;Object.assign(target,rest);Object.assign(gaze,rest);draw();});
function resetPose(){ Object.assign(pose,{zoom:1,angle:0,pitch:1,dx:0,dy:0}); aim(); }
function hidePanel(){
  panel.classList.remove("open");
  if(focusReturn?.isConnected && !focusReturn.hidden)focusReturn.focus({preventScroll:true});
  focusReturn=null;
}
function stopPlay(){clearInterval(timer);timer=0;$("#play").textContent="▶";$("#play").setAttribute("aria-label","Запустить маршрут");}
function openSection(id=null){
  stopPlay();mode="map";group=id;selected=id||"oleg";hover=null;
  panel.classList.remove("open");if(!id){expandedBranches.clear();resetPose();}sync();
}
function openRoute(key="local"){
  stopPlay();mode="flow";group=null;route=key;step=0;selected=pathNodes()[0];hover=null;
  panel.classList.remove("open");sync();
}
function setStep(n){
  step=Math.max(0,Math.min(pathNodes().length-1,n));
  selected=pathNodes()[step];
  if(step===pathNodes().length-1)stopPlay();
  sync();
}
function choose(id,{open=false,trigger=null,fromSearch=false,toggle=false}={}){
  if(trigger)focusReturn=trigger;
  const n=byId.get(id);
  if(mode==="flow" && !fromSearch && pathNodes().includes(id)){
    const matches=routes[route].steps.flatMap((entry,i)=>entry.node===id?[i]:[]);
    stopPlay();setStep(matches.includes(step)?step:matches.find(i=>i>step)??matches[0]);
  } else {
    stopPlay();mode="map";group=n.type==="root"?null:n.group;selected=id;
    if(n.parent)expandBranch(n.parent);
    else if(!n.type && children(id).length){
      if(toggle && expandedBranches.has(id))expandedBranches.delete(id);
      else expandBranch(id);
    }
    sync();
  }
  if(fromSearch){
    const item=items.find(item=>item.id===id),p=scene.project(item.x,item.y);
    if(p.x<30||p.x>width-30||p.y<85||p.y>height-64){pose.dx+=width/2-p.x;pose.dy+=height/2-p.y;draw();}
  }
  if(open){panel.classList.add("open");panel.setAttribute("aria-label","Инспектор · "+nodeTitle(n));}
}
function sourceLinks(n){
  const list=element("div","source-list");
  for(const file of n.files){
    const a=element("a","",file.split("/").filter(Boolean).at(-1));a.href=sourceURL(file);a.target="_blank";a.rel="noopener";
    a.append(element("span","","↗"));list.append(a);
  }
  return list;
}
function section(title,body){
  const sec=element("section","detail-section");sec.append(element("h3","",title),body);return sec;
}
function nodeList(ids){
  const list=element("div","node-list");
  for(const id of ids){
    const n=byId.get(id);
    const row=button("",()=>{choose(id,{open:true,trigger:$("#close-panel")});},"node-row");
    row.style.setProperty("--tone",scene.palette[n.group]||scene.palette.oleg);
    row.append(element("i"),element("span","",nodeTitle(n)));
    if(n.type==="hub")row.append(element("small","",String(branchCount(id)).padStart(2,"0")));
    row.append(element("b","","›"));list.append(row);
  }
  return list;
}
function detail(){
  const n=byId.get(selected), root=n.id==="oleg", box=element("article");
  box.style.setProperty("--tone",scene.palette[n.group]||scene.palette.oleg);
  if(root){
    const cover=element("div","cover");cover.append(element("span","","Minecraft Java · 1.21.1"));box.append(cover);
  }
  const inside=element("div","details-inner");
  const role=root?"ИИ-компаньон":n.type==="hub"?"Подсистема":n.parent?"Деталь реализации":shortNames[n.group];
  inside.append(element("div","node-kind",role),element("h2","",nodeTitle(n)));
  if(n.name&&!root)inside.append(element("div","class-name",n.name));
  inside.append(element("p","summary",root?"Олег слышит игрока, запоминает мир и выполняет поручения на игровом сервере.":n.description));
  if(root){
    inside.append(button("Проследить поручение  →",()=>openRoute(),"cta"),section("Подсистемы",nodeList(groups)));
  } else{
    if(mode==="flow"){
      const steps=routes[route].steps;
      inside.append(element("p","step-note",steps[step].detail));
      if(route==="iron"){
        const list=element("div","route-steps");
        steps.forEach((entry,i)=>{
          const item=button(stepLabel(entry),()=>{
            stopPlay();setStep(i);
            $("#detail .route-steps [aria-current]").focus({preventScroll:true});
          },"route-step");
          item.prepend(element("small","",String(i+1).padStart(2,"0")));
          if(i===step)item.setAttribute("aria-current","step");
          list.append(item);
        });
        inside.append(section(routes[route].title,list));
      }
    }else if(["work","landmarks","guide","observer","terrain","terrain-query","recheck"].includes(n.id)){
      inside.append(button("Где ты видел железо? → Покажи",()=>openRoute("iron"),"route-link"));
    }
    const facts=element("ul","facts");for(const fact of n.facts)facts.append(element("li","",fact));
    inside.append(facts);
    const kids=children(n.id).map(x=>x.id);
    if(kids.length) inside.append(section(n.type==="hub"?"Модули":"Детали реализации",nodeList(kids)));
    const incoming=atlas.links.filter(([,to])=>to===n.id).map(([from])=>from);
    const outgoing=atlas.links.filter(([from])=>from===n.id).map(([,to])=>to);
    if(incoming.length)inside.append(section("Входящие связи",nodeList(incoming)));
    if(outgoing.length)inside.append(section("Исходящие связи",nodeList(outgoing)));
    if(n.parent)inside.append(section("Родительский модуль",nodeList([n.parent])));
  }
  inside.append(section("Исходники",sourceLinks(n)));box.append(inside);$("#detail").replaceChildren(box);
  panel.scrollTop=0;
}
function sync(){
  const flow=mode==="flow";
  document.body.classList.toggle("flow",flow);document.body.classList.toggle("drilled",!!group);
  $("#eyebrow").textContent=flow?"AI-COMPANION / ВЫПОЛНЕНИЕ":"AI-COMPANION / MINECRAFT JAVA";
  $("#route-tabs").hidden=!flow;
  $("#mobile-step").textContent=routes[route].steps[step].detail;
  for(const el of document.querySelectorAll("[data-mode]"))el.setAttribute("aria-pressed",String(el.dataset.mode===mode));
  $("#path-controls").hidden=!flow;
  for(const el of document.querySelectorAll("[data-route]"))el.setAttribute("aria-pressed",String(el.dataset.route===route));
  $("#previous").disabled=step===0;$("#next").disabled=step===pathNodes().length-1;
  $("#position").textContent=(step+1)+" / "+pathNodes().length+" · "+stepLabel(routes[route].steps[step]);
  $("#stats").textContent=countText(atlas.nodes.length,"узел","узла","узлов")+" · Мод "+atlas.modVersion;
  updateLayout();draw();detail();
}
function magnify(next,x=camera.cx,y=camera.cy){
  const z=Math.min(3.4,Math.max(.67,next)),ratio=z/pose.zoom;
  pose.dx+=(x-camera.cx)*(1-ratio);pose.dy+=(y-camera.cy)*(1-ratio);
  pose.zoom=z;draw();
}
$("#home").onclick=()=>openSection();$("#close-panel").onclick=hidePanel;
for(const el of document.querySelectorAll("[data-mode]"))el.onclick=()=>el.dataset.mode==="map"?openSection():openRoute();
for(const el of document.querySelectorAll("[data-route]"))el.onclick=()=>openRoute(el.dataset.route);
$("#previous").onclick=()=>{stopPlay();setStep(step-1);};$("#next").onclick=()=>{stopPlay();setStep(step+1);};
$("#play").onclick=()=>{
  if(timer){stopPlay();return;}
  if(step===pathNodes().length-1)setStep(0);
  $("#play").textContent="Ⅱ";$("#play").setAttribute("aria-label","Приостановить маршрут");
  timer=setInterval(()=>setStep(step+1),2800);
};
document.addEventListener("visibilitychange",()=>{if(document.hidden)stopPlay();});
$("#larger").onclick=()=>magnify(pose.zoom*1.22);$("#smaller").onclick=()=>magnify(pose.zoom/1.22);
$("#fit").onclick=()=>{resetPose();draw();};
for(const key of Object.keys(layers)){
  $("#"+key).onclick=()=>{layers[key]=!layers[key];$("#"+key).setAttribute("aria-pressed",String(layers[key])); updateLayout();draw();};
}
function rotateView(amount){pose.angle=clamp(pose.angle+amount,-.85,.85);draw();}
$("#turn-left").onclick=()=>rotateView(.105);$("#turn-right").onclick=()=>rotateView(-.105);
const results=$("#results");
const fold=text=>text.toLocaleLowerCase("ru").replaceAll("ё","е");
function find(){
  const q=fold(search.value.trim());results.replaceChildren();results.hidden=!q;
  if(!q)return;
  const hits=atlas.nodes.map(n=>{
    const names=fold([nodeTitle(n),n.name||""].join(" "));
    return {n,rank:names.includes(q)?0:n.files.some(f=>fold(f).includes(q))?1:fold(n.description).includes(q)?2:3};
  }).filter(v=>v.rank<3).sort((a,b)=>a.rank-b.rank);
  for(const {n} of hits){
    const row=button("",()=>{search.value="";results.hidden=true;choose(n.id,{open:true,trigger:search,fromSearch:true});search.focus();},"search-row");
    row.append(element("strong","",nodeTitle(n)),element("small","",n.name||atlas.groups[n.group].label));results.append(row);
  }
  if(!hits.length)results.append(element("p","","Узлы не найдены"));
}
search.oninput=find;search.onfocus=find;
search.onkeydown=e=>{
  if(results.hidden)return;
  if(e.key==="ArrowDown"){e.preventDefault();results.querySelector("button")?.focus();}
  if(e.key==="Enter"){e.preventDefault();results.querySelector("button")?.click();}
};
results.onkeydown=e=>{if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();(e.key==="ArrowDown"?e.target.nextElementSibling:e.target.previousElementSibling||search)?.focus();}};
document.addEventListener("pointerdown",e=>{if(!e.target.closest(".search"))results.hidden=true;});
document.addEventListener("focusin",e=>{if(!e.target.closest(".search"))results.hidden=true;});
document.addEventListener("keydown",e=>{
  if(e.key==="/" && !e.ctrlKey && !e.metaKey && e.target!==search){e.preventDefault();search.focus();}
  if(e.key==="Escape"){
    if(!results.hidden){search.focus();results.hidden=true;}
    else if(panel.classList.contains("open") && matchMedia("(max-width:820px)").matches)hidePanel();
    else if(group || mode==="flow")openSection();
  }
});
const pointers=new Map();
let dragStart=null, anchoredPoint=null, suppressClick=false, rotating=false;
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
stage.addEventListener("pointerdown",e=>{
  if(e.button!==0 && e.button!==1)return;
  rotating=e.button===1;
  if(rotating){e.preventDefault();stage.setPointerCapture(e.pointerId);}
  const rect=stage.getBoundingClientRect();
  const sx=(e.clientX-rect.left-camera.cx)/camera.scale;
  const sy=(e.clientY-rect.top-camera.cy)/camera.scale/camera.pitch;
  const c=Math.cos(pose.angle),sn=Math.sin(pose.angle);
  anchoredPoint={x:sx*c+sy*sn/.59,y:-sx*sn*.59+sy*c};
  dragStart={x:e.clientX,y:e.clientY,front:sy>=0?1:-1};
  pointers.set(e.pointerId,[e.clientX,e.clientY]);
  if(pointers.size>1)suppressClick=true;
});
stage.addEventListener("pointermove",e=>{
  const prev=pointers.get(e.pointerId), rect=stage.getBoundingClientRect();
  if(!prev){
    if(!pointers.size && e.pointerType!=="touch" ){
      const oleg=items.find(n=>n.id==="oleg");
      const p=scene.project(oleg.x,oleg.y,camera.headSize*1.05);
      const dx=(e.clientX-rect.left-p.x)/Math.max(150,width*.38);
      const dy=(e.clientY-rect.top-p.y)/Math.max(100,height*.34);
      aim(-Math.tanh(dx*1.65)*.92,Math.tanh(dy*1.45)*.56);
    }
    return;
  }
  if(!suppressClick && pointers.size===1 && Math.hypot(e.clientX-dragStart.x,e.clientY-dragStart.y)<4)return;
  if(!stage.hasPointerCapture(e.pointerId))stage.setPointerCapture(e.pointerId);
  if(!suppressClick){aim();hover=null;updateLayout();}
  suppressClick=true;stage.classList.add("drag");
  const dx=e.clientX-prev[0],dy=e.clientY-prev[1];
  pointers.set(e.pointerId,[e.clientX,e.clientY]);
  if(pointers.size>1){
    const other=[...pointers].find(([id])=>id!==e.pointerId)[1];
    const old=Math.hypot(other[0]-prev[0],other[1]-prev[1]),now=Math.hypot(other[0]-e.clientX,other[1]-e.clientY);
    if(old>2)magnify(pose.zoom*now/old,(e.clientX+other[0])/2-rect.left,(e.clientY+other[1])/2-rect.top);
  } else if(!rotating){
    pose.dx+=dx;pose.dy+=dy;draw();
  } else {
    // Rotate the grabbed part towards the drag, then keep its ground point under the pointer.
    const direction=dragStart.front;
    pose.angle=clamp(pose.angle-dx*.0030*direction,-.85,.85);
    pose.pitch=clamp(pose.pitch+dy*.0032*direction,.56,1.38);
    camera.angle=pose.angle;camera.pitch=pose.pitch;
    const anchor=scene.project(anchoredPoint.x,anchoredPoint.y);
    pose.dx+=e.clientX-rect.left-anchor.x;pose.dy+=e.clientY-rect.top-anchor.y;
    draw();
  }
});
stage.addEventListener("pointerleave",()=>aim());
stage.addEventListener("click",e=>{if(suppressClick){e.preventDefault();e.stopImmediatePropagation();}},true);
function release(e){
  if(!pointers.delete(e.pointerId))return;
  if(!pointers.size){
    stage.classList.remove("drag");
    setTimeout(()=>{suppressClick=false;},0);
  }else{
    const [x,y]=[...pointers.values()][0];
    dragStart={x,y,front:y-stage.getBoundingClientRect().top>=camera.cy?1:-1};
    const r=stage.getBoundingClientRect(),sx=(x-r.left-camera.cx)/camera.scale,sy=(y-r.top-camera.cy)/camera.scale/camera.pitch;
    const c=Math.cos(camera.angle),sn=Math.sin(camera.angle);
    anchoredPoint={x:sx*c+sy*sn/.59,y:-sx*sn*.59+sy*c};
  }
}
for(const name of ["pointerup","pointercancel","lostpointercapture"])window.addEventListener(name,release,true);
stage.addEventListener("auxclick",e=>{if(e.button===1)e.preventDefault();});
stage.addEventListener("wheel",e=>{
  e.preventDefault();const r=stage.getBoundingClientRect();magnify(pose.zoom*Math.exp(-e.deltaY*(e.deltaMode?.045:.0015)),e.clientX-r.left,e.clientY-r.top);
},{passive:false});
stage.onkeydown=e=>{
  if(e.target!==stage)return;
  if(["+","=","-"].includes(e.key)){e.preventDefault();magnify(pose.zoom*(e.key==="-"?.82:1.22));}
  if(e.key==="0"){resetPose();draw();}
  if(!e.key.startsWith("Arrow"))return;
  e.preventDefault();const x=Number(e.key==="ArrowRight")-Number(e.key==="ArrowLeft"),y=Number(e.key==="ArrowDown")-Number(e.key==="ArrowUp");
  if(e.shiftKey){pose.angle=clamp(pose.angle-x*.09,-.85,.85);pose.pitch=clamp(pose.pitch+y*.08,.56,1.38);}
  else {pose.dx+=x*40;pose.dy+=y*40;}draw();
};
new ResizeObserver(([entry])=>{
  width=entry.contentRect.width;height=entry.contentRect.height;
  scene.resize(width,height);updateLayout();draw();
}).observe(stage);
for(const image of scene.images)image.addEventListener("load",draw);
const initial=new URLSearchParams(location.search);
if(Object.hasOwn(routes,initial.get("route")))openRoute(initial.get("route"));
else if(byId.has(initial.get("node")))choose(initial.get("node"));
else sync();
