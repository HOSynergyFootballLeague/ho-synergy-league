// Dùng chung cho bot: đội bóng (lấy từ cơ sở dữ liệu), giải đang diễn ra, luật xếp hạng
const DEFAULT_TEAMS = ["Mượt mà", "Hài vãi", "Phòng kính", "VPS United", "Platform", "Lá chắn"];
const TEAMS = {};   // id -> { id, name, color, archived }
// T[id] trả về tên đội (đọc từ TEAMS)
const T = new Proxy({}, { get: (o, k) => (typeof k === "string" && /^\d+$/.test(k)) ? (TEAMS[k] ? TEAMS[k].name : "Đội " + k) : undefined });

const hdr = E => ({ apikey: E.SUPABASE_ANON_KEY, Authorization: "Bearer " + E.SUPABASE_ANON_KEY });
async function get(E, table, extra = "") {
  const r = await fetch(`${E.SUPABASE_URL}/rest/v1/${table}?select=*${extra}`, { headers: hdr(E) });
  if (!r.ok) throw new Error(table + ": " + (await r.text()));
  return r.json();
}
function setTeams(rows) {
  Object.keys(TEAMS).forEach(k => delete TEAMS[k]);
  rows.forEach(t => { TEAMS[t.id] = t; });
}
async function loadTeams(E) {
  try { const rows = await get(E, "teams"); setTeams(rows); return rows; }
  catch (x) { setTeams(DEFAULT_TEAMS.map((name, id) => ({ id, name, archived: false }))); return Object.values(TEAMS); }
}

// Tải đội + giải đang diễn ra (hoặc giải tid) + trận + sự kiện. Chạy được cả khi chưa cập nhật SQL (dùng dữ liệu cũ).
async function loadTournament(E, tid) {
  await loadTeams(E);
  let tours = [], settings = [];
  try { [tours, settings] = await Promise.all([get(E, "tournaments"), get(E, "settings")]); } catch (x) { /* chưa có bảng giải đấu */ }
  const actRow = settings.find(s => s.key === "active_tournament");
  const act = Number(actRow && actRow.value) || (tours.slice().sort((a, b) => b.id - a.id)[0] || {}).id || null;
  const id = tid || act;
  let matches, links = [];
  if (id && tours.length) {
    matches = await get(E, "matches", `&tournament_id=eq.${id}&order=round,id`);
    try { links = await get(E, "tournament_teams", `&tournament_id=eq.${id}`); } catch (x) { /* bỏ qua */ }
  } else matches = await get(E, "matches", "&order=round,id");
  const ids = new Set(matches.map(m => m.id));
  const events = (await get(E, "events")).filter(x => ids.has(x.match_id));
  const teamIds = [...new Set([...links.map(x => x.team_id), ...matches.flatMap(m => [m.home, m.away])])].sort((a, b) => a - b);
  return { tid: id, tournament: tours.find(t => t.id === id) || null, matches, events, teamIds };
}

// Danh hiệu theo thứ hạng (n = số đội): 1 Vô địch, 2 Nhì, 3 Ba, áp chót "May nhưng chưa hay", cuối "Hay nhưng chưa may", còn lại "Triển vọng"
function award(rank, n) {
  if (rank === 0) return "🏆 Vô địch";
  if (rank === 1) return "🥈 Nhì";
  if (rank === 2) return "🥉 Ba";
  if (rank === n - 1) return "💫 Hay nhưng chưa may";
  if (rank === n - 2) return "🍀 May nhưng chưa hay";
  return "🌱 Triển vọng";
}

// ms: danh sách trận (home, away, hg, ag); events: sự kiện (type, team); ids: danh sách mã đội tham gia
function standings(ms, events = [], ids) {
  const list = ids && ids.length ? ids : [...new Set(ms.flatMap(m => [m.home, m.away]))];
  const t = list.map(i => ({ i, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, cd: 0 }));
  const by = Object.fromEntries(t.map(x => [x.i, x]));
  events.forEach(x => { const z = by[x.team]; if (!z) return; if (x.type === "y") z.cd += 1; else if (x.type === "r") z.cd += 3; });
  ms.forEach(m => {
    if (m.hg == null || m.ag == null) return;
    const H = by[m.home], A = by[m.away];
    if (!H || !A) return;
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
function valueRanking(profiles, attendance, matches, events, auto1 = true) {
  const att = {}; attendance.forEach(a => { (att[a.match_id] = att[a.match_id] || new Set()).add(a.user_id); });
  const evBy = {}; events.forEach(x => { (evBy[x.match_id] = evBy[x.match_id] || []).push(x); });
  const nm = s => String(s || "").trim().toLowerCase();
  return profiles.filter(p => p.team != null).map(p => {
    let b = 5, l = 5;
    matches.forEach(m => {
      if (m.hg == null || m.ag == null) return;
      const ev = (evBy[m.id] || []).filter(x => x.player_id ? x.player_id === p.id : (x.team === p.team && nm(x.player) === nm(p.name)));
      const inM = p.team === m.home || p.team === m.away;
      if (!((inM && ((auto1 && m.round === 1) || (att[m.id] && att[m.id].has(p.id)))) || ev.length)) return;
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
module.exports = { T, TEAMS, standings, valueRanking, loadTournament, loadTeams, award };
