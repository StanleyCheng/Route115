"use strict";
// Route-distance model. Public ETA rows have no vehicle or trip identifier.
(function (root) {
  const M_PER_SECOND = 5;
  const MAX_SECONDS = 8 * 60;
  const STALE_MS = 180000;
  const isScheduled = (remark) => /schedul|timetable|原定|預定|預設/i.test(remark);

  function makeTrack(paths, metres) {
    const segments = [];
    let distance = 0;
    for (const path of paths) {
      for (let i = 1; i < path.length; i++) {
        const a = path[i-1], b = path[i], length = metres(a,b);
        if (length < 0.1) continue;
        segments.push({a,b,start:distance,length});
        distance += length;
      }
    }
    return {segments,distance};
  }
  function nearest(track, point, metres, min = 0) {
    const scale = Math.cos(point[0] * Math.PI/180);
    let best = {gap:Infinity, distance:0};
    for (const {a,b,start,length} of track.segments) {
      if (start+length < min) continue;
      const dy=b[0]-a[0], dx=(b[1]-a[1])*scale;
      const fraction=Math.min(1,Math.max(0,(min-start)/length,((point[0]-a[0])*dy+(point[1]-a[1])*scale*dx)/(dy*dy+dx*dx)));
      const gap=metres(point,[a[0]+dy*fraction,a[1]+(b[1]-a[1])*fraction]);
      if (gap<best.gap) best={gap,distance:start+length*fraction};
    }
    return best;
  }
  function at(track, distance) {
    const s = track.segments.find(s => distance >= s.start && distance <= s.start+s.length+1e-6);
    if (!s) return null;
    const fraction = (distance-s.start)/s.length;
    return [s.a[0]+(s.b[0]-s.a[0])*fraction, s.a[1]+(s.b[1]-s.a[1])*fraction];
  }
  function bearingAt(track, distance) {
    const a = at(track,Math.max(0,distance-12));
    const b = at(track,Math.min(track.distance,distance+12));
    return Math.atan2((b[1]-a[1])*Math.cos(a[0]*Math.PI/180),b[0]-a[0])*180/Math.PI;
  }
  function align(track, stops, metres) {
    let atLeast = 0;
    return stops.map(stop => {
      const spot=nearest(track,stop.point,metres,Math.max(0,atLeast-22));
      if (spot.gap<=110) atLeast=Math.max(atLeast,spot.distance);
      return {...stop,gap:spot.gap,distance:spot.distance};
    });
  }
  // Link observations in stop order by plausible running times. Preserve the
  // ordering of adjacent-stop arrivals rather than matching on ETA rank.
  function estimate(stops, feeds, now) {
    const trips = [];
    for (const stop of stops) {
      const feed=feeds.get(stop.seq);
      if (stop.gap>110 || !feed || now-feed.generated>STALE_MS) continue;
      const rows=feed.rows.filter(r=>r.eta>=now-30000 && r.eta<=now+(MAX_SECONDS+180)*1000)
        .sort((a,b)=>a.eta-b.eta)
        .filter((r,i,all)=>!i || r.eta!==all[i-1].eta);
      const pairs=[];
      for (const [i,trip] of trips.entries()) {
        const prev=trip.last, gap=stop.seq-prev.stop.seq, metres=stop.distance-prev.stop.distance;
        if (gap<1 || gap>3 || metres < -22) continue;
        const ideal=Math.max(17,metres/M_PER_SECOND);
        for (const [j,row] of rows.entries()) {
          const elapsed=(row.eta-prev.row.eta)/1000;
          if (row.scheduled!==prev.row.scheduled || elapsed<Math.max(-8,metres/28-20) || elapsed>Math.max(115,ideal*2.65+55)) continue;
          pairs.push({i,j,cost:Math.abs(elapsed-ideal)/Math.max(35,ideal)+(gap-1)*0.55});
        }
      }
      pairs.sort((x,y)=>x.cost-y.cost);
      const links=[];
      for (const p of pairs) {
        const prior=trips[p.i].last.row.eta;
        if (links.some(q=>p.i===q.i || p.j===q.j || ((prior-trips[q.i].last.row.eta)*(p.j-q.j)<0))) continue;
        links.push(p);
      }
      for (const {i,j} of links) {
        const t=trips[i], matched={stop,row:rows[j]};
        t.next??=matched;
        t.last=matched;
      }
      for (const [j,row] of rows.entries()) {
        if (!links.some(p=>p.j===j)) {
          const first={stop,row};
          trips.push({first,last:first});
        }
      }
    }
    const estimates=[];
    for (const t of trips) {
      const {stop,row}=t.first;
      if (row.scheduled || stop.seq===1) continue;
      const seconds=(row.eta-now)/1000;
      if (seconds < -25 || seconds>MAX_SECONDS) continue;
      // If two observations link, use their implied running speed, constrained
      // to a typical urban range; otherwise retain a conservative default.
      const delta=t.next ? (t.next.row.eta-row.eta)/1000 : 0;
      const speed=delta>=20 ? Math.min(13,Math.max(3,(t.next.stop.distance-stop.distance)/delta)) : M_PER_SECOND;
      const distance=stop.distance-Math.max(0,seconds)*speed;
      if (distance<=12) continue; // would be before departure from the terminus
      const candidate={distance, stop, eta:row.eta, linked:!!t.next};
      const dupe=estimates.findIndex(e=>Math.abs(e.distance-distance)<95 && Math.abs(e.eta-row.eta)<170000);
      if (dupe<0) estimates.push(candidate);
      else if (candidate.linked && !estimates[dupe].linked) estimates[dupe]=candidate;
    }
    return estimates;
  }

  const api = {makeTrack,align,at,bearingAt,estimate,isScheduled,STALE_MS};
  if(typeof module!=="undefined" && module.exports) module.exports=api;
  else root.EtaModel=api;
})(typeof window==="undefined" ? globalThis : window);
