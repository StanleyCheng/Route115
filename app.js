"use strict";
const $ = (query) => document.querySelector(query);
const REFRESH_SECONDS = 30;
const data = window.ROUTE115;
const model = window.EtaModel;
const directions = {central:{name:"To Central",KMB:"O",CTB:"I"},kowloon:{name:"To Kowloon City",KMB:"I",CTB:"O"}};
const ops = {KMB:{name:"KMB",css:"kmb"},CTB:{name:"Citybus",css:"ctb"}};
const names = Object.keys(ops);
const state = {view:"both", direction:"central", selected:null, labels:true, result:null, pending:false, controller:null};
try { state.labels = localStorage.getItem("bus115.labels")!=="off"; } catch {}
const visible = () => state.view==="both" ? Object.keys(directions) : [state.view];
const map = L.map("map", {scrollWheelZoom:false});
map.attributionControl.setPrefix(false);
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom:19, attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
}).addTo(map);
const routes = L.featureGroup().addTo(map);
const markers = L.layerGroup().addTo(map);
const buses = L.layerGroup().addTo(map);
const metres = (a,b) => map.distance(a,b);
const spots = {};
const network = {};
const hkTime = new Intl.DateTimeFormat("en-GB", {timeZone:"Asia/Hong_Kong", hour:"2-digit", minute:"2-digit"});
const hkCheck = new Intl.DateTimeFormat("en-GB", {timeZone:"Asia/Hong_Kong", hour:"2-digit", minute:"2-digit",second:"2-digit"});
const stopButtons = new Map();
const busMarkers = new Map();

for (const [dir,route] of Object.entries(data)) {
  const track=model.makeTrack(route.line,metres);
  const kmb=model.align(track,route.KMB,metres);
  const ctb=model.align(track,route.CTB,metres);
  network[dir]={track,KMB:kmb,CTB:ctb};
  const combined=kmb.map(stop=>({...stop,sources:{KMB:stop}}));
  for (const stop of ctb) {
    const match=combined.filter(x=>!x.sources.CTB && Math.abs(x.distance-stop.distance)<135)
      .sort((a,b)=>metres(a.point,stop.point)-metres(b.point,stop.point))[0];
    if(match && metres(match.point,stop.point)<85) match.sources.CTB=stop;
    else combined.push({...stop,sources:{CTB:stop}});
  }
  spots[dir]=combined.sort((a,b)=>a.distance-b.distance).map((stop,i)=>({...stop,dir,num:i+1,key:dir+":"+i}));
}
const defaultStop=(dir)=>spots[dir].find(s=>/whampoa garden/i.test(s.name)) ?? spots[dir][0];
const fit=()=>map.fitBounds(routes.getBounds(),{padding:[41,41],maxZoom:15});

function element(tag, text, className) {
  const e=document.createElement(tag);
  if(text) e.textContent=text;
  if(className) e.className=className;
  return e;
}
function makeStopPin(stop) {
  const pin=element("button",stop.num);
  pin.type="button";
  pin.setAttribute("aria-label",stop.name+", "+directions[stop.dir].name);
  const point=state.labels ? stop.point : (model.at(network[stop.dir].track,stop.distance)||stop.point);
  const marker=L.marker(point,{
    icon:L.divIcon({className:"pinIcon"+(state.labels?"":" pinDot"),html:pin,iconSize:[26,26],iconAnchor:[13,13]}),
    keyboard:false
  }).addTo(markers);
  marker.bindTooltip(element("span",stop.name+" · "+directions[stop.dir].name),{direction:"top",offset:[0,-10]});
  pin.addEventListener("click",()=>select(stop,true));
  L.DomEvent.disableClickPropagation(pin);
  stopButtons.set(stop.key,{marker,pin});
}
function renderMapStops() {
  markers.clearLayers();
  stopButtons.clear();
  for(const dir of visible()) for(const stop of spots[dir]) makeStopPin(stop);
  highlight();
}
function renderRoutes() {
  routes.clearLayers();
  // Draw the two white outlines first so they don't cover the other direction.
  for(const dir of visible()) L.polyline(data[dir].line,{color:"#fff",weight:10,opacity:.91,interactive:false}).addTo(routes);
  for(const dir of visible()) L.polyline(data[dir].line,{color:dir==="central"?"#006769":"#365e78",weight:5,opacity:.95,interactive:false}).addTo(routes);
  renderMapStops();
  fit();
}
function renderList() {
  const dir=state.direction, list=$("#stops");
  list.replaceChildren();
  for(const stop of spots[dir]) {
    const li=element("li"), btn=element("button"), label=element("span",stop.name);
    btn.type="button";
    btn.dataset.stopKey=stop.key;
    const zh=element("small",stop.zh); zh.lang="zh-Hant";
    label.append(zh);
    btn.append(element("span",stop.num,"num"),label);
    btn.addEventListener("click",()=>{select(stop);map.panTo(stop.point);});
    li.append(btn);
    list.append(li);
  }
  $("#facts").textContent=directions[dir].name+" · "+spots[dir].length+" stops";
}
function highlight() {
  for(const [key,{marker,pin}] of stopButtons) {
    const selected=key===state.selected?.key;
    pin.classList.toggle("selected",selected);
    pin.setAttribute("aria-pressed",String(selected));
    marker.setZIndexOffset(selected?1000:0);
  }
  for(const button of $("#stops").querySelectorAll("button")) {
    button.setAttribute("aria-current",String(button.dataset.stopKey===state.selected?.key));
  }
}
function select(stop, fromPin=false) {
  const directionChanged=state.direction!==stop.dir || !state.selected;
  state.selected=stop;
  state.direction=stop.dir;
  if(directionChanged) renderList();
  $("#stopName").textContent=stop.name;
  $("#stopZh").textContent=stop.zh;
  highlight();
  if(fromPin) {
    const list=$("#stops"),btn=list.querySelector('[aria-current="true"]');
    if(btn) list.scrollTop+=btn.getBoundingClientRect().top-list.getBoundingClientRect().top-list.clientHeight/2+btn.clientHeight/2;
  }
  drawArrivals();
}
function changeDirection(view) {
  if(state.view===view) return;
  state.view=view;
  if(view!=="both" && view!==state.direction) select(defaultStop(view));
  document.querySelectorAll("[data-dir]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.dir===view)));
  renderRoutes();
  drawBuses();
  // Both directions already poll, so a direction filter does not refetch.
}
function setToggle() {
  const b=$("#stopToggle");
  b.setAttribute("aria-pressed",String(state.labels));
  b.textContent="Stop labels: "+(state.labels?"on":"off");
}
function drawArrivals() {
  const stop=state.selected, shell=$("#arrivals"), now=Date.now();
  if (!stop) return;
  shell.replaceChildren();
  for (const op of names) {
    const {name,css}=ops[op], group=element("section","","operatorGroup "+css);
    group.append(element("h3",name,"operatorTitle"));
    const source=stop.sources[op], feed=state.result?.byDir[stop.dir][op].get(source?.seq);
    const rows=(feed?.rows||[]).filter(r=>r.eta>=now-45000).slice(0,3);
    if(!source) group.append(element("p","Does not serve this stop.","message"));
    else if(!feed || now-feed.generated>model.STALE_MS) group.append(element("p",state.pending?"Checking arrivals…":"Arrivals unavailable.","message"));
    else if(!rows.length) group.append(element("p","No upcoming times published.","message"));
    else for(const {eta,remark,scheduled} of rows) {
      const min=Math.ceil((eta-now)/60000), row=element("div","","arrival");
      const time=element("time",hkTime.format(eta));
      time.dateTime=new Date(eta).toISOString();
      row.append(element("strong",min<=0?"Due":min+" min"),element("span",remark||(scheduled?"Scheduled":"Operator ETA")),time);
      group.append(row);
    }
    shell.append(group);
  }
  const r=state.result;
  $("#status").textContent=r
    ? "Checked "+hkCheck.format(r.checked)+" HKT · every "+REFRESH_SECONDS+" sec"+(state.pending?" · updating…":"")
    : state.pending?"Checking the operator feeds…":"Live feeds unavailable · try Refresh.";
}

function makeBusIcon(op,bearing,title) {
  const body=element("div","","busGlyph "+ops[op].css);
  const arrow=element("span","","busDirection");
  arrow.style.transform="rotate("+bearing+"deg)";
  body.append(arrow);
  body.insertAdjacentHTML("beforeend",'<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M6 3h12a3 3 0 0 1 3 3v12a2 2 0 0 1-2 2v1a1 1 0 0 1-2 0v-1H7v1a1 1 0 0 1-2 0v-1a2 2 0 0 1-2-2V6a3 3 0 0 1 3-3Zm0 4v5h12V7H6Zm1 8a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm10 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z"/></svg>');
  body.setAttribute("aria-label",title);
  return L.divIcon({className:"busIcon",html:body,iconSize:[24,24],iconAnchor:[12,12]});
}
function drawBuses() {
  const now=Date.now(), count={KMB:0,CTB:0}, active=new Set();
  const summaries={KMB:0,CTB:0};
  if(state.result) for(const dir of visible()) {
    const {track}=network[dir];
    for(const op of names) {
      const feeds=state.result.byDir[dir][op];
      for(const feed of feeds.values()) if(now-feed.generated<=model.STALE_MS) summaries[op]++;
      const estimates=model.estimate(network[dir][op],feeds,now);
      for(const {distance,stop,eta} of estimates) {
        const position=model.at(track,distance);
        if(!position) continue;
        count[op]++;
        const key=[dir,op,stop.seq,eta].join(":");
        const title=ops[op].name+" · "+directions[dir].name+" · estimated position, not GPS";
        const bearing=model.bearingAt(track,distance);
        const existing=busMarkers.get(key);
        if(existing) {
          existing.marker.setLatLng(position);
          if(Math.abs(bearing-existing.bearing)>1) {
            const arrow=existing.marker.getElement()?.querySelector(".busDirection");
            if(arrow) arrow.style.transform="rotate("+bearing+"deg)";
            existing.bearing=bearing;
          }
        } else {
          const marker=L.marker(position,{title,alt:title,zIndexOffset:1500,
            icon:makeBusIcon(op,bearing,title)
          }).bindTooltip(element("span",title),{direction:"top",offset:[0,-15]}).addTo(buses);
          busMarkers.set(key,{marker,bearing});
        }
        active.add(key);
      }
    }
  }
  for(const [key,x] of busMarkers) if(!active.has(key)){buses.removeLayer(x.marker);busMarkers.delete(key);}
  const summary=$("#fleet");
  if(!state.result && state.pending) summary.textContent="Checking both operators…";
  else {
    const countLabel=(op)=>ops[op].name+" "+(summaries[op]?count[op]:"unavailable");
    summary.textContent="Estimated buses · "+countLabel("KMB")+" · "+countLabel("CTB")+(state.result?.partial?" · partial feed":"");
  }
}
const kmbURL="https://data.etabus.gov.hk/v1/transport/kmb/route-eta/115/1";
const ctbURL=(id)=>"https://rt.data.gov.hk/v2/transport/citybus/eta/CTB/"+id+"/115";
const ctbIds=[...new Set(Object.values(data).flatMap(r=>r.CTB.map(s=>s.id)))];
async function fetchFeed(url, signal) {
  const response=await fetch(url,{cache:"no-store",signal});
  if(!response.ok) throw new Error("HTTP "+response.status);
  const json=await response.json();
  if(!Array.isArray(json.data)||!Number.isFinite(Date.parse(json.generated_timestamp))) throw new Error("Invalid arrival feed");
  return json;
}
async function cityArrivals(signal) {
  const out=new Map();
  let i=0;
  const worker=async()=>{
    while(!signal.aborted && i<ctbIds.length) {
      const id=ctbIds[i++];
      try { out.set(id,await fetchFeed(ctbURL(id),signal)); } catch {}
    }
  };
  await Promise.all(Array.from({length:6},worker));
  return out;
}
function feedFor(json,dir,seq) {
  if(!json) return null;
  const rows=json.data.filter(r=>r.dir===dir && +r.seq===seq && r.eta)
    .map(r=>({eta:Date.parse(r.eta),remark:r.rmk_en||"",scheduled:model.isScheduled([r.rmk_en,r.rmk_tc,r.rmk_sc].join(" "))}))
    .filter(r=>Number.isFinite(r.eta)).sort((a,b)=>a.eta-b.eta);
  return {generated:Date.parse(json.generated_timestamp),rows};
}
async function refresh() {
  if(state.pending) return;
  const controller=new AbortController();
  state.controller=controller;
  state.pending=true;
  drawArrivals();
  if(!state.result) drawBuses();
  const deadline=setTimeout(()=>controller.abort(),18000);
  try {
    const [kmb,city]=await Promise.all([fetchFeed(kmbURL,controller.signal).catch(()=>null),cityArrivals(controller.signal)]);
    if(document.hidden) return;
    const byDir={};
    for(const [dir,bounds] of Object.entries(directions)) {
      byDir[dir]={KMB:new Map(),CTB:new Map()};
      for(const op of names) for(const stop of network[dir][op]) {
        const feed=feedFor(op==="KMB"?kmb:city.get(stop.id),bounds[op],stop.seq);
        if(feed) byDir[dir][op].set(stop.seq,feed);
      }
    }
    state.result={checked:Date.now(),byDir,partial:!kmb||city.size<ctbIds.length};
  } finally {
    clearTimeout(deadline);
    state.controller=null;
    state.pending=false;
    if(!document.hidden){drawArrivals();drawBuses();}
  }
}
document.querySelectorAll("[data-dir]").forEach(b=>b.addEventListener("click",()=>changeDirection(b.dataset.dir)));
$("#stopToggle").addEventListener("click",()=>{
  state.labels=!state.labels;
  try { localStorage.setItem("bus115.labels",state.labels?"on":"off"); } catch {}
  setToggle();
  renderMapStops();
});
$("#fit").addEventListener("click",fit);
$("#refresh").addEventListener("click",refresh);
setInterval(()=>{if(!document.hidden) refresh();},REFRESH_SECONDS*1000);
setInterval(()=>{if(!document.hidden && state.result){drawArrivals();drawBuses();}},5000);
document.addEventListener("visibilitychange",()=>{if(document.hidden)state.controller?.abort();else refresh();});
setToggle();
renderRoutes();
select(defaultStop(state.direction),true);
refresh();
