// Dùng chung cho bot: tên đội và luật xếp hạng
const T = ["Mượt mà", "Hài vãi", "Phòng kính", "VPS United", "Platform", "Lá chắn"];

// ms: danh sách trận (home, away, hg, ag); events: sự kiện (type, team)
function standings(ms, events = []) {
  const t = T.map((n, i) => ({ i, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, cd: 0 }));
  events.forEach(x => { if (x.type === "y") t[x.team].cd += 1; else if (x.type === "r") t[x.team].cd += 3; });
  ms.forEach(m => {
    if (m.hg == null || m.ag == null) return;
    const H = t[m.home], A = t[m.away];
    H.p++; A.p++; H.gf += m.hg; H.ga += m.ag; A.gf += m.ag; A.ga += m.hg;
    if (m.hg > m.ag) { H.w++; A.l++; } else if (m.hg < m.ag) { A.w++; H.l++; } else { H.d++; A.d++; }
  });
  t.forEach(x => { x.gd = x.gf - x.ga; x.pt = x.w * 3 + x.d; });
  const h2 = (i, j) => {
    const m = ms.find(m => m.hg != null && m.ag != null && ((m.home === i && m.away === j) || (m.home === j && m.away === i)));
    if (!m) return 0; const d = m.hg - m.ag; if (!d) return 0;
    return (m.home === i) === (d > 0) ? -1 : 1;
  };
  return t.sort((a, b) => b.pt - a.pt || b.gd - a.gd || h2(a.i, b.i) || a.cd - b.cd || b.gf - a.gf);
}

// Giá trị chuyển nhượng (🍺, 🥜) của từng cầu thủ - cùng luật với trang web
function valueRanking(profiles, attendance, matches, events) {
  const att = {}; attendance.forEach(a => { (att[a.match_id] = att[a.match_id] || new Set()).add(a.user_id); });
  const evBy = {}; events.forEach(x => { (evBy[x.match_id] = evBy[x.match_id] || []).push(x); });
  const nm = s => String(s || "").trim().toLowerCase();
  return profiles.filter(p => p.team != null).map(p => {
    let b = 5, l = 5;
    matches.forEach(m => {
      if (m.hg == null || m.ag == null) return;
      const ev = (evBy[m.id] || []).filter(x => x.player_id ? x.player_id === p.id : (x.team === p.team && nm(x.player) === nm(p.name)));
      const inM = p.team === m.home || p.team === m.away;
      if (!((inM && (m.round === 1 || (att[m.id] && att[m.id].has(p.id)))) || ev.length)) return;
      b += 0.5; l += 0.5;
      const t = inM ? p.team : (ev[0] && ev[0].team);
      if (t === m.home || t === m.away) {
        const gf = t === m.home ? m.hg : m.ag, ga = t === m.home ? m.ag : m.hg;
        if (gf > ga) { b += 1; l += 1; } else if (gf < ga) b -= 1;
        if (ga === 0 && p.pos === "GK") { b += 0.5; l += 0.5; }
      }
      ev.forEach(x => { if (x.type === "g") { b += 0.5; l += 0.5; } else if (x.type === "y") b -= 0.5; else if (x.type === "r") b -= 1; });
    });
    return { p, b: Math.max(0, b), l: Math.max(0, l) };
  }).sort((a, b) => (b.b + b.l) - (a.b + a.l) || b.b - a.b);
}
module.exports = { T, standings, valueRanking };
