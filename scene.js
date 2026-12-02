"use strict";

// The scene projects a ground plane and a separate vertical height into screen space.
function createScene(canvas) {
  const groundInk = canvas.getContext("2d");
  const portrait = document.querySelector("#portrait");
  const headInk = portrait.getContext("2d");
  const signals=document.querySelector("#signals"),signalInk=signals.getContext("2d");
  const lowMotion=matchMedia("(prefers-reduced-motion: reduce)");
  let activeSignals=[],signalFrame=0,lastPaint=0;
  let ctx = groundInk;
  let headNode = null;
  const smile = new Image();
  const skin = new Image();
  smile.src = "oleg-smile.png";
  skin.src = "oleg-skin.png";
  const TAU = Math.PI * 2;
  const backdrop = document.createElement("canvas");
  let camera;
  let width = 0, height = 0, pixelRatio = 1;
  const palette = {
    oleg: "#bdffa3", input: "#7ee9cf", context: "#bda3ff", execution: "#78c1ff", world: "#ffc183"
  };
  function resize(w, h) {
    width = w; height = h; pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * pixelRatio);
    canvas.height = Math.round(h * pixelRatio);
    portrait.width = canvas.width; portrait.height = canvas.height;
    signals.width=canvas.width;signals.height=canvas.height;
    backdrop.width = canvas.width; backdrop.height = canvas.height;
    const sky = backdrop.getContext("2d");
    sky.scale(pixelRatio, pixelRatio);
    const glow = sky.createRadialGradient(w * .51, h * .52, 10, w * .51, h * .52, Math.max(w, h) * .65);
    glow.addColorStop(0, "#172a33"); glow.addColorStop(.48, "#101c28"); glow.addColorStop(1, "#090f18");
    sky.fillStyle = glow; sky.fillRect(0, 0, w, h);
    let seed = 7919;
    function random() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
    for (let i = 0; i < Math.min(1500, w*h/1700); i++) {
      const x = random() * w, y = random() * h, r = random();
      sky.fillStyle = r > .95 ? "#84a9b85c" : "#6b8a9e36";
      sky.fillRect(x, y, r > .95 ? 1.6 : 1, 1);
    }
  }
  function project(x, y, z = 0) {
    const c = Math.cos(camera.angle), s = Math.sin(camera.angle);
    return { x: camera.cx + (x*c - y/.59*s)*camera.scale,
      y: camera.cy + ((x*s*.59 + y*c)*camera.pitch - z)*camera.scale };
  }
  function path(points, fill, stroke, weight = 1, close = true) {
    ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
    for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
    if (close) ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.lineWidth = weight; ctx.strokeStyle = stroke; ctx.stroke(); }
  }
  function orb(p, r, color) {
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fillStyle = color; ctx.fill();
  }
  function ring(x, y, radius, z, color, weight, start = 0, end = TAU) {
    const points = [];
    for (let i = 0; i <= 90; i++) {
      const a = start + (end-start)*i/90;
      points.push(project(x+radius*Math.cos(a), y+.59*radius*Math.sin(a), z));
    }
    path(points, null, color, weight, false);
  }
  function glowAt(x, y, radius, color) {
    ctx.save(); ctx.translate(x,y); ctx.scale(1,.53);
    const haze = ctx.createRadialGradient(0,0,0,0,0,radius);
    haze.addColorStop(0,color+"47"); haze.addColorStop(.43,color+"16"); haze.addColorStop(1,color+"00");
    ctx.fillStyle=haze; ctx.fillRect(-radius,-radius,radius*2,radius*2); ctx.restore();
  }
  function ground() {
    const p = project(0,0);
    ctx.save();
    // Clip the survey grid into a soft pool of light around the model.
    const fade = ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,Math.max(120,510*camera.scale));
    fade.addColorStop(0,"#7fa6ae32"); fade.addColorStop(.6,"#7094ae1d"); fade.addColorStop(1,"#7094ae00");
    for (let i=-740;i<=740;i+=40) {
      path([project(i-640,-380), project(i+640,380)],null,fade,.75,false);
      path([project(i+640,-380), project(i-640,380)],null,fade,.75,false);
    }
    for (const r of [106,168,298,425]) ring(0,0,r,-5,"#9cc3ce13",.85);
    for (let i=0;i<100;i++) {
      const a=i*TAU/100, r=298, end=r+(i%5===0?7:2.8);
      path([project(r*Math.cos(a),.59*r*Math.sin(a),-5),project(end*Math.cos(a),.59*end*Math.sin(a),-5)],null,"#b2cad73d",1,false);
    }
    ctx.restore();
  }
  function roundedPath(points){
    const out=new Path2D();
    out.moveTo(points[0].x,points[0].y);
    for(let i=1;i<points.length-1;i++){
      const p=points[i],before=points[i-1],after=points[i+1];
      const lenA=Math.hypot(before.x-p.x,before.y-p.y),lenB=Math.hypot(after.x-p.x,after.y-p.y);
      if(lenA<.01 || lenB<.01){out.lineTo(p.x,p.y);continue;}
      const r=Math.min(26*camera.scale,.46*lenA,.46*lenB);
      out.lineTo(p.x+(before.x-p.x)*r/lenA,p.y+(before.y-p.y)*r/lenA);
      out.quadraticCurveTo(p.x,p.y,p.x+(after.x-p.x)*r/lenB,p.y+(after.y-p.y)*r/lenB);
    }
    out.lineTo(points.at(-1).x,points.at(-1).y);
    return out;
  }
  function paintSignals(now){
    signalFrame=0;
    if(!activeSignals.length || lowMotion.matches || document.hidden)return;
    if(!lastPaint || now-lastPaint>=30){
      signalInk.setTransform(pixelRatio,0,0,pixelRatio,0,0);signalInk.clearRect(0,0,width,height);
      signalInk.setLineDash([5,11]);signalInk.lineCap="round";
      // Paths are always stored source → destination. A decreasing offset moves each dash forward.
      signalInk.lineDashOffset=-(now*.038%16);
      for(const {wire,color} of activeSignals){
        signalInk.strokeStyle=color;signalInk.lineWidth=1.9;signalInk.stroke(wire);
      }
      lastPaint=now;
    }
    signalFrame=requestAnimationFrame(paintSignals);
  }
  function refreshSignals(){
    cancelAnimationFrame(signalFrame);signalFrame=0;lastPaint=0;
    signalInk.setTransform(1,0,0,1,0,0);signalInk.clearRect(0,0,signals.width,signals.height);
    if(activeSignals.length && !lowMotion.matches && !document.hidden)signalFrame=requestAnimationFrame(paintSignals);
  }
  lowMotion.addEventListener("change",refreshSignals);
  document.addEventListener("visibilitychange",refreshSignals);
  function edge(link){
    const {a,b,color,strong,muted,kind}=link;
    const start=project(a.x,a.y),end=project(b.x,b.y);
    let wire,previous;
    if(link.waypoints || kind==="structure" && a.id!=="oleg"){
      const bus=a.x+(b.x-a.x)*.52;
      const route=link.waypoints || [a,{x:bus,y:a.y},{x:bus,y:b.y},b];
      const points=route.map(p=>project(p.x,p.y));
      wire=roundedPath(points);previous=points.at(-2);
    }else{
      const dx=b.x-a.x,dy=b.y-a.y;
      const c1=project(a.x+dx*.47,a.y+dy*.04),c2=project(a.x+dx*.54,b.y-dy*.04);
      wire=new Path2D();wire.moveTo(start.x,start.y);wire.bezierCurveTo(c1.x,c1.y,c2.x,c2.y,end.x,end.y);
      previous=c2;
    }
    ctx.save();ctx.lineJoin="round";ctx.lineCap="round";
    if(kind==="relation"){
      ctx.setLineDash([2,4.7]);ctx.strokeStyle=color+(strong?"c4":muted?"28":"61");
      ctx.lineWidth=strong?1.38:.95;
    }else{
      ctx.strokeStyle=color+(kind==="trace"?"cf":strong?"ab":muted?"39":"84");
      ctx.lineWidth=kind==="trace"?1.9:strong?1.65:1.05;
    }
    ctx.stroke(wire);ctx.setLineDash([]);
    if(kind==="trace" || kind==="relation" && strong){
      const dx=end.x-previous.x,dy=end.y-previous.y,angle=Math.atan2(dy,dx);
      const dist=Math.min(16,Math.hypot(dx,dy)*.45);
      ctx.translate(end.x-Math.cos(angle)*dist,end.y-Math.sin(angle)*dist);
      ctx.rotate(angle);
      path([{x:-4.5,y:-3.2},{x:1.2,y:0},{x:-4.5,y:3.2}],null,color,1.65,false);
    }
    ctx.restore();
    if(link.signal)activeSignals.push({wire,color});
  }
  function texture(image, crop, p, q, r, shade) {
    if (!image.complete || !image.naturalWidth) return;
    ctx.save();
    ctx.transform(q.x-p.x,q.y-p.y,r.x-p.x,r.y-p.y,p.x,p.y);
    ctx.imageSmoothingEnabled=false;
    ctx.drawImage(image,...crop,0,0,1,1);
    if (shade) { ctx.fillStyle=shade; ctx.fillRect(0,0,1,1); }
    ctx.restore();
  }
  function paintHead(yaw, pitch, expression = 0) {
    headInk.setTransform(1,0,0,1,0,0);
    headInk.clearRect(0,0,portrait.width,portrait.height);
    if (!headNode) return;
    ctx=headInk;
    ctx.setTransform(pixelRatio,0,0,pixelRatio,0,0);
    const center=project(headNode.x,headNode.y);
    const s=camera.headSize*camera.scale, sy=Math.sin(yaw), cy=Math.cos(yaw);
    const sp=Math.sin(pitch), cp=Math.cos(pitch);
    const uv=(i,j,z)=>({ x:center.x+s*(cy*i-sy*j), y:center.y+s*(sp*(sy*i+cy*j)-cp*z-1.05) });
    const aura=ctx.createRadialGradient(center.x,center.y-s,0,center.x,center.y-s,s*1.35);
    aura.addColorStop(0,"#c5eaad23"); aura.addColorStop(1,"#a8f6c900");
    ctx.fillStyle=aura; ctx.fillRect(center.x-s*1.5,center.y-s*2.5,s*3,s*3);
    function facet(points,image,crop,base,shade) {
      path(points,base);
      texture(image,crop,points[0],points[1],points[3],shade);
      path(points,null,"#f3d4b347",.7);
    }
    const z=pitch>=0?.5:-.5;
    facet([uv(-.5,-.5,z),uv(.5,-.5,z),uv(.5,.5,z),uv(-.5,.5,z)],skin,
      [pitch>=0?205:339,39,133,146],"#cd9f85",pitch>=0?"#ffffea15":"#56382d62");
    const i=yaw>=0?.5:-.5;
    const side=yaw>=0?[uv(i,.5,.5),uv(i,-.5,.5),uv(i,-.5,-.5),uv(i,.5,-.5)]:
      [uv(i,-.5,.5),uv(i,.5,.5),uv(i,.5,-.5),uv(i,-.5,-.5)];
    facet(side,skin,yaw>=0?[367,190,129,159]:[52,190,150,159],"#ad8066","#30201d40");
    const front=[uv(-.5,.5,.5),uv(.5,.5,.5),uv(.5,.5,-.5),uv(-.5,.5,-.5)];
    facet(front,skin,[206,190,157,175],"#efbf9c");
    if(expression>0){
      ctx.save();ctx.globalAlpha=expression;
      texture(smile,[0,0,157,175],front[0],front[1],front[3]);
      ctx.restore();
    }
    ctx=groundInk;
  }
  function plate(x,y,r,z,depth,color){
    // A hexagonal cylinder with flat cuts at all six corners and narrow top and bottom bevels.
    const corners=Array.from({length:6},(_,i)=>{
      const a=(i+.5)*TAU/6;
      return {x:Math.cos(a),y:Math.sin(a)};
    });
    const outline=[];
    for(let i=0;i<6;i++){
      const p=corners[i];
      for(const j of [(i+5)%6,(i+1)%6]){
        const q=corners[j];
        outline.push({x:p.x+(q.x-p.x)*.075,y:p.y+(q.y-p.y)*.075});
      }
    }
    function level(rad,h){return outline.map(p=>project(x+p.x*rad,y+p.y*rad*.59,h));}
    const cut=Math.min(3.6,depth*.25);
    const top=level(r-cut,z),shoulder=level(r,z-cut),foot=level(r,z-depth+cut),bottom=level(r-cut,z-depth);
    function band(upper,lower,highlight,shade){
      for(let i=0;i<outline.length;i++){
        const j=(i+1)%outline.length;
        if(upper[j].x>upper[i].x)continue;
        const normalX=(outline[i].x+outline[j].x)/2;
        const face=[upper[i],upper[j],lower[j],lower[i]];
        path(face,normalX<-.20?highlight:shade);
        path(face,color+(normalX<-.2?"32":"16"));
      }
    }
    band(foot,bottom,"#25313a","#152329");
    band(shoulder,foot,"#34424b","#202c37");
    band(top,shoulder,"#657371","#3e4d56");
    path(top,"#202e36",color+"78",.95);
    path(top,color+"0d");
  }
  function block(origin, i,j,z, w,d,h, colors) {
    const at=(a,b,c)=>project(origin.x+(i+a-j-b)*.9, origin.y+(i+a+j+b)*.4,z+c);
    const A=at(0,0,h),B=at(w,0,h),C=at(w,d,h),D=at(0,d,h);
    path([D,C,at(w,d,0),at(0,d,0)],colors[1],colors[3],.65);
    path([B,C,at(w,d,0),at(w,0,0)],colors[2],colors[3],.65);
    path([A,B,C,D],colors[0],colors[3],.7);
  }
  function tower(node) {
    const {x,y,id}=node;
    const col=palette[id];
    const styles={
      input:["#9ce4d0","#3a807b","#255e60","#b7fae588"],
      context:["#c4b1f5","#78659c","#50466f","#e6d8ff99"],
      execution:["#9ccbed","#4a799b","#34516e","#c3e8ff88"],
      world:["#dcb279","#967454","#69503c","#ffe2a880"]
    };
    glowAt(project(x,y).x,project(x,y).y,95*camera.scale,col);
    ring(x,y,53,-4,col+"39",1);
    plate(x,y,41,5,11,col);
    const c=styles[id];
    if (id==="input") {
      block(node,-14,-12,6,11,12,18,c); block(node,1,-12,6,11,12,29,c);
      block(node,-12,3,6,25,7,8,c);
    } else if(id==="context"){
      for (let n=0;n<3;n++) block(node,-13,-13,6+8*n,26,26,4.6,c);
    } else if(id==="execution"){
      block(node,-14,-14,7,28,28,6,c); block(node,-8,-8,13,16,16,9,c);
      for(let j=-10;j<=10;j+=5){block(node,14,j,7,5,2,3,c);block(node,j,14,7,2,5,3,c);}
    } else {
      block(node,-12,-14,6,12,12,20,c);block(node,2,-14,6,12,12,13,c);
      block(node,-12,0,6,12,12,13,c);block(node,2,0,6,12,12,7,c);
    }
  }
  function render(view, items, connections, selected, hovered, mode) {
    camera=view;
    headNode=items.find(item=>item.id==="oleg");
    ctx=groundInk;
    ctx.setTransform(1,0,0,1,0,0); ctx.drawImage(backdrop,0,0);
    ctx.setTransform(pixelRatio,0,0,pixelRatio,0,0);
    ground();
    activeSignals=[];
    for (const link of connections) edge(link);
    refreshSignals();
    const order=[...items].sort((a,b)=>project(a.x,a.y).y-project(b.x,b.y).y);
    for (const n of order) {
      const tint=palette[n.group]||palette.oleg;
      const p=project(n.x,n.y);
      if(n.id==="oleg"){
        const k=view.headSize;
        glowAt(p.x,p.y,k*2.25*camera.scale,palette.oleg);
        ring(n.x,n.y,k*1.30,-4,"#c2f4b04a",1);
        ring(n.x,n.y,k*1.19,-3,"#c9ff9c94",1.5,.20,1.76);
        ring(n.x,n.y,k*1.19,-3,"#c9ff9c94",1.5,Math.PI+.20,Math.PI+1.76);
        plate(n.x,n.y,k*.87,2,12,palette.oleg);
        ctx.save();ctx.translate(p.x,p.y-2);ctx.scale(1,.55);
        const r=k*camera.scale*.62, shade=ctx.createRadialGradient(0,0,0,0,0,r);
        shade.addColorStop(0,"#020c125e");shade.addColorStop(1,"#020c1200");
        ctx.fillStyle=shade;ctx.fillRect(-r,-r,r*2,r*2);ctx.restore();
      } else if(n.type==="hub") tower(n);
      else {
        const active=n.id===selected || n.id===hovered;
        const rad=mode==="flow"?9:5;
        ring(n.x,n.y,rad+3,0,tint+"6a",1);
        path([project(n.x,n.y,0),project(n.x,n.y,10)],null,tint+"77",1,false);
        const p=project(n.x,n.y,10);
        if(active){orb(p,10,tint+"30");orb(p,6,tint+"55");}
        orb(p,mode==="flow"?4:3,tint);
      }
      if(n.id===hovered||n.id===selected && n.id!=="oleg"){
        const r=n.type==="hub"?57:n.id==="oleg"?view.headSize*1.4:14;
        ring(n.x,n.y,r,0,tint+"c2",1.3,.12,2.6);ring(n.x,n.y,r,0,tint+"c2",1.3,3.28,5.8);
      }
    }
  }
  return { resize, project, render, paintHead, images:[smile,skin], palette };
}
