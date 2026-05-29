// ── API ──
const API = '';

// ── MED SVG ──
const MC={ASA:['#C6FAF1','#065F46'],IBU:['#DBEAFE','#1E3A8A'],LOR:['#EDE9FE','#4C1D95'],MET:['#FEE2CC','#7C2D12'],PCM:['#DCFCE7','#14532D'],OME:['#FCE7F3','#831843']};
function msvg(code){
  const [b,t]=MC[code]||['#F1F5F9','#475569'];
  const sh={
    ASA:`<ellipse cx="14" cy="14" rx="11" ry="8" fill="${b}" stroke="${t}" stroke-width="1.3"/>`,
    IBU:`<rect x="4" y="9" width="20" height="10" rx="5" fill="${b}" stroke="${t}" stroke-width="1.3"/>`,
    LOR:`<ellipse cx="14" cy="14" rx="8" ry="11" fill="${b}" stroke="${t}" stroke-width="1.3"/>`,
    MET:`<circle cx="14" cy="14" r="10" fill="${b}" stroke="${t}" stroke-width="1.3"/>`,
    PCM:`<rect x="6" y="8" width="16" height="12" rx="4" fill="${b}" stroke="${t}" stroke-width="1.3"/>`,
    OME:`<ellipse cx="14" cy="14" rx="11" ry="8" fill="${b}" stroke="${t}" stroke-width="1.3"/>`
  };
  return`<svg viewBox="0 0 28 28" width="22" height="22">${sh[code]||sh.OME}<text x="14" y="17.5" text-anchor="middle" font-size="7" font-weight="700" fill="${t}" font-family="Sarabun,sans-serif">${code}</text></svg>`;
}
// ── ชื่อยา/code → รหัสมาตรฐาน (ใช้ normalize ก่อน filter และแสดงผล) ──
const MED_NORMALIZE={
  // Paracetamol / PCM
  'paracetamol':'PCM','para':'PCM','par':'PCM','pcm':'PCM',
  // Aspirin / ASA
  'aspirin':'ASA','asa':'ASA','asp':'ASA','acetylsalicylic':'ASA',
  // Cetirizine / CTZ
  'cetirizine':'CTZ','ctz':'CTZ','cet':'CTZ',
  // Diclofenac / DCL
  'diclofenac':'DCL','dcl':'DCL','dic':'DCL',
  // Ibuprofen / IBU
  'ibuprofen':'IBU','ibu':'IBU',
  // Loratadine / LOR
  'loratadine':'LOR','lor':'LOR',
  // Metformin / MET
  'metformin':'MET','met':'MET',
  // Omeprazole / OME
  'omeprazole':'OME','ome':'OME',
  // Amlodipine / AML
  'amlodipine':'AML','aml':'AML',
};
function normalizeMedCode(raw){
  if(!raw) return raw;
  const key = raw.toLowerCase().replace(/\s*\d+.*$/,'').trim();
  return MED_NORMALIZE[key] || raw.toUpperCase();
}

// ── MED CODE → CLASS MAP (สีอิงตามรหัสยา ไม่ใช่ตำแหน่ง) ──
const TAGCLS=['mc0','mc1','mc2','mc3','mc4','mc5'];
const MEDCLS={
  ASA:'mc0', IBU:'mc1', LOR:'mc2', OME:'mc3',
  PCM:'mc4', PAR:'mc4', MET:'mc5', AML:'mc6', CVX:'mc8',
  CTZ:'mc1', DCL:'mc3',
};
const MC_PALETTE=['mc0','mc1','mc2','mc3','mc4','mc5','mc6'];
function medCls(code){
  if(MEDCLS[code]) return MEDCLS[code];
  let h=0;
  for(let i=0;i<code.length;i++) h=(h*31+code.charCodeAt(i))&0xFFFF;
  return MC_PALETTE[h%MC_PALETTE.length];
}

// ── STATE ──
let PATIENTS=[];
let scanLog=[];
let symptomLog=[];
let allMedDetails=[];
let curPt=null,curTab='medicine',sq='',fpList=[];
let selectedDate=null;
let currentPage=1;
let pageSize=10;

// ── Panel date filter state ──
let panelSelectedDate=null;        // Date object หรือ null
let panelCalViewDate=new Date();   // เดือนที่แสดงใน calendar ของ panel
let panelCalOpen=false;            // เปิด/ปิด dropdown

// ══════════════════════════════════
//  API FUNCTIONS
// ══════════════════════════════════
async function loadPatients(keepPage = false){
  try{
    const res=await fetch(`${API}/api/patients?_t=${Date.now()}`);
    const data=await res.json();
    
    // ✅ เก็บ lastTs เดิมไว้ก่อน ไม่ให้หายตอน reload
    const prevLastTs={};
    PATIENTS.forEach(p=>{ if(p.lastTs) prevLastTs[p.id]=p.lastTs; });

    PATIENTS=data.map(p=>({
      id:p.hn,pid:p.pid,name:p.name,init:p.initials,
      age:p.age,dob:p.dob||'',gender:p.gender,blood:p.blood,tel:p.tel,rights:p.rights,
      meds:(p.meds||[]).map(m=>({
        code:         m.medicineCode||m.code||'',
        full:         m.medicineName||m.full||'',
        qty:          m.totalQuantity||m.qty||0,
        dose:         m.doseAmount||m.dose||0,
        medicineCode: m.medicineCode||m.code||'',
        medicineName: m.medicineName||m.full||'',
        receivedDate: m.receivedDate||m.date||'',
        usageType:    m.usageType||'ชั่วคราว',
        durationDays: m.durationDays||null,
        route:        m.route||'',
        doseAmount:   m.doseAmount||m.dose||0,
        unit:         m.unit||'เม็ด',
        timings:      Array.isArray(m.timings)?m.timings:(Array.isArray(m.timing)?m.timing:[]),
        freqPerDay:   m.freqPerDay||0,
        totalQuantity:m.totalQuantity||m.qty||0,
        initialQuantity:m.initialQuantity||m.totalQuantity||m.qty||0
      })),
      lastTs: prevLastTs[p.hn] || null  // ✅ ใช้ค่าเดิมถ้ามี
    }));
    
    fpList=[...PATIENTS];
    try{
      const mRes=await fetch(`${API}/api/medicines/all?_t=${Date.now()}`);
      if(mRes.ok) allMedDetails=await mRes.json();
    }catch(e){allMedDetails=[];}
    applyF(keepPage);
  }catch(err){console.error('loadPatients error:',err);}
}

async function loadTodayScans(){
  try{
    // โหลด scan ล่าสุด 50 รายการ (ไม่กรองวัน เพื่อให้แสดงข้ามวันได้)
    const res=await fetch(`${API}/api/scans?limit=50&sort=-scannedAt`);
    const data=await res.json();
    const incoming=data.map(s=>({
      pid:s.patientId,code:s.medCode,full:s.medFull,
      qty:s.qty,ts:new Date(s.scannedAt),dk:s.dateKey,
      slotKey:s.slotKey||'',isLate:s.isLate||false,
      remainingAfterScan:s.remainingAfterScan??null,
      _id:s._id
    }));
    // ✅ merge แทน reset — ไม่ลบ scan ของ patient อื่นที่ loadPatientScans โหลดมาแล้ว
    incoming.forEach(s=>{
      const exists=scanLog.find(x=>x._id && s._id && x._id===s._id);
      if(!exists) scanLog.push(s);
    });
    scanLog.forEach(s=>{
      const p=PATIENTS.find(x=>x.id===s.pid);
      if(p&&(!p.lastTs||s.ts>p.lastTs))p.lastTs=s.ts;
    });
    renderDash();
    applyF(true);
    if(curPt)renderTab();
  }catch(err){console.error('loadTodayScans error:',err);}
}

async function loadPatientScans(patientId){
  try{
    const res=await fetch(`${API}/api/scans?patientId=${encodeURIComponent(patientId)}`);
    const data=await res.json();
    data.forEach(s=>{
      const exists=scanLog.find(x=>x._id && s._id && x._id===s._id);
      if(!exists)scanLog.push({pid:s.patientId,code:s.medCode,full:s.medFull,qty:s.qty,ts:new Date(s.scannedAt),dk:s.dateKey,slotKey:s.slotKey||'',isLate:s.isLate||false,remainingAfterScan:s.remainingAfterScan??null,_id:s._id});
    });
    scanLog.sort((a,b)=>b.ts-a.ts);
  }catch(err){console.error('loadPatientScans error:',err);}
}

async function loadAllLastScans(){
  try{
    // โหลด scan ของทุก patient พร้อมกัน เพื่ออัปเดต lastTs
    await Promise.all(PATIENTS.map(async pt=>{
      try{
        const res=await fetch(`${API}/api/scans?patientId=${encodeURIComponent(pt.id)}&_t=${Date.now()}`);
        if(!res.ok) return;
        const data=await res.json();
        data.forEach(s=>{
          const exists=scanLog.find(x=>x._id&&s._id&&x._id===s._id);
          if(!exists) scanLog.push({pid:s.patientId,code:s.medCode,full:s.medFull,qty:s.qty,ts:new Date(s.scannedAt),dk:s.dateKey,slotKey:s.slotKey||'',isLate:s.isLate||false,remainingAfterScan:s.remainingAfterScan??null,_id:s._id});
          const ts=new Date(s.scannedAt);
          if(!pt.lastTs||ts>pt.lastTs) pt.lastTs=ts;
        });
      }catch(e){}
    }));
    applyF(true);
  }catch(e){console.error('loadAllLastScans error:',e);}
}

async function loadSymptoms(patientId){
  try{
    const res=await fetch(`${API}/api/symptoms?patientId=${encodeURIComponent(patientId)}`);
    const data=await res.json();
    symptomLog=data.map(s=>{
      // fallback: หาชื่อยาจาก scanLog ถ้า medFull ไม่มีใน DB เก่า
      let medFull = s.medFull || s.med || '';
      if (!medFull || medFull === '-') {
        const matchScan = scanLog.find(sc =>
          sc.pid === s.patientId &&
          s.time && sc.ts && fmtT(sc.ts) === s.time
        );
        if (matchScan) medFull = matchScan.full || matchScan.code || '';
      }
      // extract dose from medFull e.g. "Paracetamol 300" -> "300 mg"
      const dm = medFull ? medFull.match(/(\d+(\.\d+)?)\s*(mg|mcg|g|ml|%)?\s*$/i) : null;
      const dose = s.dose || (dm ? (dm[3] ? `${dm[1]} ${dm[3]}` : `${dm[1]} mg`) : '');
      const medName = medFull ? medFull.replace(/\s*\d+(\.\d+)?\s*(mg|mcg|g|ml|%)?\s*$/i,'').trim() : '-';
      // savedAt = เวลาที่กรอกผลข้างเคียง
      let savedAtTime = '';
      if (s.savedAt) {
        const saDate = new Date(s.savedAt);
        if (!isNaN(saDate)) savedAtTime = fmtT(saDate);
      }
      // fallback: ใช้ createdAt ถ้าไม่มี savedAt
      if (!savedAtTime && s.createdAt) {
        const caDate = new Date(s.createdAt);
        if (!isNaN(caDate)) savedAtTime = fmtT(caDate);
      }
      return {
        pid:s.patientId, time:s.time, date:s.date, dk:s.dateKey,
        icons:s.icons||[], desc:s.desc,
        medFull: medFull, medName: medName,
        medCode: s.medCode || '',
        qty:     s.qty || 1,
        dose:    dose,
        savedAtTime: savedAtTime,   // ✅ เวลาที่กรอกผลข้างเคียง
      };
    });
  }catch(err){console.error('loadSymptoms error:',err);}
}

// ══════════════════════════════════
//  HELPERS
// ══════════════════════════════════
function pad(n){return String(n).padStart(2,'0');}
function todayKey(){const d=new Date();return`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;}
function dkOf(d){return`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;}
function fmtT(d){return`${pad(d.getHours())}:${pad(d.getMinutes())}`;}
function fmtD(d){return`${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()}`;}
function thaiD(d){
  const D=['อาทิตย์','จันทร์','อังคาร','พุธ','พฤหัสบดี','ศุกร์','เสาร์'];
  const M=['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
  return`วัน${D[d.getDay()]} ${d.getDate()} ${M[d.getMonth()]} ${d.getFullYear()+543}`;
}
function thaiMonthYear(d){
  const M=['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
  return`${M[d.getMonth()]} ${d.getFullYear()+543}`;
}
function lsText(p){
  if(!p.lastTs)return'-';
  const tk=todayKey(),dk=dkOf(p.lastTs);
  if(dk===tk)return fmtT(p.lastTs);
  const diff=Math.floor((new Date(tk)-new Date(dk))/86400000);
  if(diff===1)return'เมื่อวาน';
  return fmtD(p.lastTs);
}
function tslot(h,m){
  // เช้า 08:00–11:59 | เที่ยง 12:00–15:59 | เย็น 16:00–18:59 | ค่ำ 19:00–22:00
  const mins = h*60 + (m||0);
  if(mins>=480  && mins<720)  return'morning';   // 08:00–11:59
  if(mins>=720  && mins<960)  return'noon';      // 12:00–15:59
  if(mins>=960  && mins<1140) return'evening';   // 16:00–18:59
  if(mins>=1140 && mins<1320) return'night';     // 19:00–21:59
  return'';
}
function getSlotLabel(tsDate){
  if(!tsDate)return'-';
  const mins=tsDate.getHours()*60+tsDate.getMinutes();
  if(mins>=360&&mins<720)return'ช่วงเช้า';
  if(mins>=720&&mins<960)return'ช่วงเที่ยง';
  if(mins>=960&&mins<1200)return'ช่วงเย็น';
  if(mins>=1200)return'ก่อนนอน';
  return'ช่วงกลางคืน';
}
function sbdg(s){
  if(s==='no-med')return`<span style="color:var(--text-muted);font-size:13px;font-weight:500">-</span>`;
  if(s==='full')return`<span class="bdg bdg-g">รับประทานครบ</span>`;
  if(s==='partial')return`<span class="bdg bdg-y">รับประทานยังไม่ครบ</span>`;
  return`<span class="bdg bdg-r">ยังไม่รับประทาน</span>`;
}
function mtags(meds,hn){
  const details=hn?allMedDetails.filter(m=>m.patientHn===hn):[];
  const src=details.length?details:meds;
  if(!src||!src.length)return'';
  return src.slice(0,20).map((m)=>{
    const code=m.medicineCode||m.code||'???';
    // ✅ จับคู่ด้วย _id ก่อน ถ้าไม่มีค่อย fallback ด้วย code+hn+receivedDate
    // เพื่อป้องกันยาชื่อเดียวกัน (เช่น AML) แต่ต่าง record ไปทับกัน
    const detailForBadge = m._id
      ? allMedDetails.find(d => d._id === m._id)
      : allMedDetails.find(d =>
          (d.medicineCode||d.code||'').toLowerCase() === (m.medicineCode||m.code||'').toLowerCase() &&
          (d.patientHn||'') === (m.patientHn||m.hn||'') &&
          (d.receivedDate||d.date||'') === (m.receivedDate||m.date||'')
        );
    const num = (detailForBadge?.initialQuantity) || m.initialQuantity || m.totalQuantity || m.qty || m.dose || 1;
    return`<div class="mtag ${medCls(code)}">${code}<span>${num}</span></div>`;
  }).join('');
}
function calcStatus(pid,dk){
  const p=PATIENTS.find(x=>x.id===pid);
  if(!p)return'no-med';
  // ✅ เช็คก่อนว่ามียาหรือเปล่า
  const medDetails=allMedDetails.filter(m=>m.patientHn===pid);
  const hasMeds=(medDetails.length>0)||(p.meds&&p.meds.length>0);
  if(!hasMeds)return'no-med';
  const dayScans=scanLog.filter(s=>s.pid===pid&&s.dk===dk);
  if(!dayScans.length)return'none';

  // คำนวณจำนวน scan ที่ควรมีทั้งวัน (ทุกยา × ทุก slot)
  const src=medDetails.length?medDetails:p.meds;
  let totalExpected=0;
  src.forEach(m=>{
    const route=m.route||'';
    const slots=route!=='-'&&route!==''?route.split(',').map(s=>s.trim()).filter(Boolean):[];
    const freq=slots.length||m.freqPerDay||1;
    totalExpected+=freq;
  });

  if(totalExpected===0)totalExpected=src.length;
  if(dayScans.length>=totalExpected)return'full';
  return'partial';
}

// ── CALENDAR ──
let calViewDate=new Date();
function toggleCal(){
  const dd=document.getElementById('calDd');
  const isOpen=dd.classList.contains('show');
  document.querySelectorAll('.cal-dd').forEach(x=>x.classList.remove('show'));
  if(!isOpen){dd.classList.add('show');renderCal();}
}
function renderCal(){
  const y=calViewDate.getFullYear(),m=calViewDate.getMonth();
  document.getElementById('calMonthLabel').textContent=thaiMonthYear(calViewDate);
  const grid=document.getElementById('calGrid');
  const days=['อา','จ','อ','พ','พฤ','ศ','ส'];
  let html=days.map(d=>`<div class="cal-dow">${d}</div>`).join('');
  const first=new Date(y,m,1);
  const startDow=first.getDay();
  const daysInMonth=new Date(y,m+1,0).getDate();
  const prevDays=new Date(y,m,0).getDate();
  const todayStr=dkOf(new Date());
  const selStr=selectedDate?dkOf(selectedDate):'';
  for(let i=0;i<startDow;i++){html+=`<div class="cal-day other-month">${prevDays-startDow+1+i}</div>`;}
  for(let d=1;d<=daysInMonth;d++){
    const dateStr=`${y}-${pad(m+1)}-${pad(d)}`;
    let cls='cal-day';
    if(dateStr===todayStr)cls+=' today';
    if(dateStr===selStr)cls+=' selected';
    html+=`<div class="${cls}" onclick="pickDate(${y},${m},${d})">${d}</div>`;
  }
  const remaining=42-(startDow+daysInMonth);
  for(let d=1;d<=remaining;d++){html+=`<div class="cal-day other-month">${d}</div>`;}
  grid.innerHTML=html;
}
function calPrev(){calViewDate=new Date(calViewDate.getFullYear(),calViewDate.getMonth()-1,1);renderCal();}
function calNext(){calViewDate=new Date(calViewDate.getFullYear(),calViewDate.getMonth()+1,1);renderCal();}
function pickDate(y,m,d){
  selectedDate=new Date(y,m,d);
  document.getElementById('dateTriggerText').textContent=`${pad(d)}/${pad(m+1)}/${y}`;
  document.getElementById('dateTrigger').classList.add('active');
  document.getElementById('calDd').classList.remove('show');
  applyF();
}
function clearDate(){
  selectedDate=null;
  document.getElementById('dateTriggerText').textContent='Select Date';
  document.getElementById('dateTrigger').classList.remove('active');
  document.getElementById('calDd').classList.remove('show');
  applyF();
}
document.addEventListener('click',e=>{
  if(!e.target.closest('#dateWrap'))document.getElementById('calDd').classList.remove('show');
  if(!e.target.closest('.srch-wrap'))document.getElementById('sdd').classList.remove('show');
});

// ── DASHBOARD ──
// ── Dashboard Filter State ──
window._dashMedVal = '';
window._dashMedFull = '';
window._dashSearchActive = false;  // true หลังกด Search Patients

// ── Active search criteria (set เมื่อกด Search Patients) ──
window._dashActiveFilters = {
  date: '', timeRange: '', hnQuery: '',
  medVal: '', medFull: '', status: '', routes: new Set()
};

function toggleDashMedFilter(){
  const dd = document.getElementById('dashMedFilterDd');
  const wrap = document.getElementById('dashMedFilterWrap');
  const isOpen = dd.classList.contains('show');
  document.querySelectorAll('.med-filter-dd.show').forEach(el => el.classList.remove('show'));
  document.querySelectorAll('.med-filter-wrap.open').forEach(el => el.classList.remove('open'));
  if(!isOpen){
    dd.classList.add('show');
    wrap.classList.add('open');
    renderDashMedList('');
    setTimeout(()=>document.getElementById('dashMedFilterSearch')?.focus(), 50);
  }
}

function filterDashMedOptions(val){
  renderDashMedList(val);
}

function renderDashMedList(query){
  const list = document.getElementById('dashMedFilterList');
  if(!list) return;
  let opts = (typeof MED_OPTIONS !== 'undefined' && MED_OPTIONS.length > 0) ? MED_OPTIONS : [];
  if(!opts.length){
    const seen = new Map();
    (allMedDetails||[]).forEach(m => {
      const code = (m.medicineCode||m.code||'').toUpperCase();
      const full = (m.medicineName||m.full||'').replace(/\s*\d+(\.\d+)?\s*(mg|mcg|g|ml|%)?\s*$/i,'').trim();
      if(code && !seen.has(code)) seen.set(code, full||code);
    });
    (scanLog||[]).forEach(s => {
      const code = (s.code||'').toUpperCase();
      const full = (s.full||'').replace(/\s*\d+(\.\d+)?\s*(mg|mcg|g|ml|%)?\s*$/i,'').trim();
      if(code && !seen.has(code)) seen.set(code, full||code);
    });
    opts = [...seen.entries()].map(([code,full])=>({code,full})).sort((a,b)=>a.full.localeCompare(b.full));
  }
  const q = (query||'').toLowerCase();
  const filtered = opts.filter(m =>
    (m.full||'').toLowerCase().includes(q) || (m.code||'').toLowerCase().includes(q)
  );
  const _CF = { ASP:'ASA', PAR:'PCM', PARA:'PCM', CET:'CTZ', DIC:'DCL', DICL:'DCL', DCF:'DCL' };
  list.innerHTML = filtered.map(m => {
    const dcode = _CF[m.code] || m.code;
    const sel = window._dashMedVal === m.code || window._dashMedVal === dcode;
    return `<div class="med-filter-item ${sel?'selected':''}"
      onclick="selectDashMedFilter('${m.code}','${m.full.replace(/'/g,"\\'")}')">
      <span>${dcode} (${m.full})</span>
    </div>`;
  }).join('') + `<div class="med-filter-clear" onclick="selectDashMedFilter('','')">ล้างการเลือก</div>`;
}

function selectDashMedFilter(code, full){
  const _CF = { ASP:'ASA', PAR:'PCM', PARA:'PCM', CET:'CTZ', DIC:'DCL', DICL:'DCL', DCF:'DCL' };
  window._dashMedVal = _CF[code] || code;
  window._dashMedFull = full;
  const label = document.getElementById('dashMedFilterLabel');
  if(label) label.textContent = full || 'ทั้งหมด';
  // ปิด dropdown — ไม่ trigger search อัตโนมัติ
  document.getElementById('dashMedFilterDd')?.classList.remove('show');
  document.getElementById('dashMedFilterWrap')?.classList.remove('open');
}

// ปิด dropdown เมื่อคลิกนอก
document.addEventListener('click', e => {
  if(!e.target.closest('#dashMedFilterWrap')){
    document.getElementById('dashMedFilterDd')?.classList.remove('show');
    document.getElementById('dashMedFilterWrap')?.classList.remove('open');
  }
});

// ── toggle Medication Schedule tag (ไม่ trigger search อัตโนมัติ) ──
window._dashRoutes = new Set();
function toggleDashRoute(el){
  const v = el.dataset.val;
  if(window._dashRoutes.has(v)){ window._dashRoutes.delete(v); el.classList.remove('active'); }
  else { window._dashRoutes.add(v); el.classList.add('active'); }
  // ไม่ renderDash() อัตโนมัติ — รอกด Search Patients
}

// ── กดปุ่ม Search Patients → snapshot filter ปัจจุบัน แล้ว render ──
function searchDashPatients(){
  const dateVal   = dashSelectedDate ? dkOf(dashSelectedDate) : '';
  const timeVal   = document.getElementById('dashTimeRange')?.value || '';
  const hnVal     = (document.getElementById('dashHnSearch')?.value || '').trim().toLowerCase();
  const statusVal = document.getElementById('dashMedStatus')?.value || '';

  window._dashActiveFilters = {
    date:      dateVal,
    timeRange: timeVal,
    hnQuery:   hnVal,
    medVal:    window._dashMedVal,
    medFull:   window._dashMedFull,
    status:    statusVal,
    routes:    new Set(window._dashRoutes),
  };
  window._dashSearchActive = true;
  renderDash();
}


function renderDash(){
  const el = document.getElementById('dashList');

  // ── กด Search Patients → ใช้ _dashActiveFilters ──
  // ถ้ายังไม่เคยกด Search → แสดง latest 10 เหมือนกัน
  if(!window._dashSearchActive){
    const items = [...scanLog].sort((a,b)=>b.ts-a.ts).slice(0,10);
    if(!items.length){
      el.innerHTML=`<div class="dash-empty"><div class="dash-empty-i">📡</div><div>ยังไม่มีการสแกนยา</div><div class="dash-empty-s">ข้อมูลจะขึ้นแสดงแบบ real-time เมื่อคนไข้สแกนยา</div></div>`;
      return;
    }
    el.innerHTML = items.map(s => _renderDashRow(s)).join('');
    return;
  }

  const f = window._dashActiveFilters;

  // ถ้าไม่ได้เลือก filter อะไรเลย → แสดง latest 10 เหมือนกัน
  const hasFilter = f.date || f.timeRange || f.hnQuery || f.medFull || f.medVal || f.status || (f.routes && f.routes.size > 0);
  if(!hasFilter){
    const items = [...scanLog].sort((a,b)=>b.ts-a.ts).slice(0,10);
    if(!items.length){
      el.innerHTML=`<div class="dash-empty"><div class="dash-empty-i">📡</div><div>ยังไม่มีการสแกนยา</div><div class="dash-empty-s">ข้อมูลจะขึ้นแสดงแบบ real-time เมื่อคนไข้สแกนยา</div></div>`;
      return;
    }
    el.innerHTML = items.map(s => _renderDashRow(s)).join('');
    return;
  }

  let items = [...scanLog].sort((a,b)=>b.ts-a.ts);

  // filter วันที่ (date input)
  if(f.date){
    items = items.filter(s => s.dk === f.date);
  }

  // filter time range
  if(f.timeRange){
    items = items.filter(s => tslot(s.ts.getHours(), s.ts.getMinutes()) === f.timeRange);
  }

  // filter HN / Patient ID / Name
  if(f.hnQuery){
    items = items.filter(s => {
      const p = PATIENTS.find(x => x.id === s.pid);
      if(!p) return false;
      return p.id.toLowerCase().includes(f.hnQuery) ||
             p.pid.includes(f.hnQuery) ||
             p.name.toLowerCase().includes(f.hnQuery);
    });
  }

  // filter ยา
  if(f.medFull){
    items = items.filter(s => {
      const name = (s.full||'').replace(/\s*\d+(\.\d+)?\s*(mg|mcg|g|ml|%)?\s*$/i,'').trim() || s.code;
      return name.toLowerCase() === f.medFull.toLowerCase() || (s.code||'').toUpperCase() === (f.medVal||'').toUpperCase();
    });
  }

  // filter Medication Status
  if(f.status){
    const tk = todayKey();
    items = items.filter(s => calcStatus(s.pid, f.date || tk) === f.status);
  }

  // filter Medication Schedule
  if(f.routes && f.routes.size > 0){
    items = items.filter(s => {
      const slot = s.slotKey || '';
      const slotRouteMap = {
        'เช้า':    ['ก่อนอาหารเช้า','หลังอาหารเช้า'],
        'เที่ยง':  ['ก่อนอาหารเที่ยง','หลังอาหารเที่ยง'],
        'เย็น':    ['ก่อนอาหารเย็น','หลังอาหารเย็น'],
        'ก่อนนอน': ['ก่อนนอน'],
      };
      const possible = slotRouteMap[slot] || [];
      return possible.some(r => f.routes.has(r));
    });
  }

  items = items.slice(0, 50);
  if(!items.length){
    el.innerHTML=`<div class="dash-empty"><div class="dash-empty-i">🔍</div><div>ไม่พบข้อมูลที่ตรงกับเงื่อนไข</div><div class="dash-empty-s">ลองเปลี่ยน filter แล้วกด Search Patients อีกครั้ง</div></div>`;
    return;
  }
  el.innerHTML = items.map(s => _renderDashRow(s)).join('');
}

function _renderDashRow(s){
  const p = PATIENTS.find(x=>x.id===s.pid) || {init:'?',name:'Unknown',pid:'-',id:'-'};
  const medName = (s.full||'').replace(/\s*\d+(\.\d+)?\s*(mg|mcg|g|ml|%)?\s*$/i,'').trim() || s.full;
  return `<div class="dc">
    <div class="dc-av">${p.init}</div>
    <div style="flex:1;min-width:0"><div class="dc-pn">${p.name}</div><div class="dc-ps">${p.pid} · ${p.id}</div></div>
    <div class="dc-med"><div class="dc-mf">${medName}</div><div class="dc-ms">${s.code} · จำนวน ${s.qty} เม็ด</div></div>
    <div class="dc-tc"><div class="dc-th">${fmtT(s.ts)}</div><div class="dc-td">${fmtD(s.ts)}</div></div>
  </div>`;
}


// ── TABLE + PAGINATION ──
function renderTable(list){
  const tb=document.getElementById('ptbody');
  const totalPages=Math.ceil(list.length/pageSize);

  if(currentPage>totalPages&&totalPages>0)currentPage=totalPages;
  if(currentPage<1)currentPage=1;

  const start=(currentPage-1)*pageSize;
  const pageList=list.slice(start,start+pageSize);

  if(!list.length){
    tb.innerHTML=`<tr><td colspan="7"><div style="text-align:center;padding:44px;color:var(--text-muted);font-size:13px"><div style="font-size:30px;opacity:.25;margin-bottom:10px">🔍</div>ไม่พบข้อมูลคนไข้</div></td></tr>`;
    renderPagination(list.length,totalPages);
    return;
  }

  const tk=todayKey();
  tb.innerHTML=pageList.map(p=>{
    const status=calcStatus(p.id,tk);
    return`<tr onclick="openPanel('${p.id}')" ${curPt&&curPt.id===p.id?'class="sel"':''}>
      <td><div class="pcell">
        <div class="avt">${p.init}</div>
        <div><div class="pname">${p.name}</div><div class="pid-sub">${p.pid}</div></div>
      </div></td>
      <td style="font-size:13px;font-weight:600;color:var(--text-muted)">${p.id}</td>
      <td style="text-align:center">${sbdg(status)}</td>
      <td style="font-size:13px;color:var(--text);font-weight:500;text-align:center">${lsText(p)}</td>
      <td></td><td></td>
      <td><div class="mtags">${mtags(p.meds,p.id)}</div></td>
    </tr>`;
  }).join('');

  renderPagination(list.length,totalPages);
}

function renderPagination(total,totalPages){
  const pgn=document.querySelector('.pgn');
  if(!pgn)return;
  if(totalPages<=0){pgn.innerHTML='';return;}

  let html=`<div class="pgb${currentPage===1?' disabled':''}" onclick="goToPage(${currentPage-1})">&#8249;</div>`;

  const pages=[];
  for(let i=1;i<=totalPages;i++){
    if(i===1||i===totalPages||(i>=currentPage-1&&i<=currentPage+1))pages.push(i);
    else if(i===currentPage-2||i===currentPage+2)pages.push('...');
  }

  let prev=null;
  pages.forEach(p=>{
    if(p==='...'){
      if(prev!=='...')html+=`<span class="pgd">···</span>`;
    } else {
      html+=`<div class="pgb${p===currentPage?' on':''}" onclick="goToPage(${p})">${p}</div>`;
    }
    prev=p;
  });

  html+=`<div class="pgb${currentPage===totalPages?' disabled':''}" onclick="goToPage(${currentPage+1})">&#8250;</div>`;
  html+=`<select class="pgs" onchange="changePageSize(+this.value)">
    <option value="10" ${pageSize===10?'selected':''}>10 / page</option>
    <option value="20" ${pageSize===20?'selected':''}>20 / page</option>
    <option value="50" ${pageSize===50?'selected':''}>50 / page</option>
  </select>`;

  pgn.innerHTML=html;
}

function goToPage(page){
  const totalPages=Math.ceil(fpList.length/pageSize);
  if(page<1||page>totalPages)return;
  currentPage=page;
  renderTable(fpList);
}

function changePageSize(size){
  pageSize=size;
  currentPage=1;
  renderTable(fpList);
}

// ── FILTERS ──
function applyF(keepPage = false){
  if(!keepPage) currentPage=1;
  let list=[...PATIENTS];
  if(sq){const q=sq.toLowerCase();list=list.filter(p=>p.name.toLowerCase().includes(q)||p.pid.includes(q)||p.id.toLowerCase().includes(q));}
  const sv=document.getElementById('fStat').value;
  if(sv){const tk=todayKey();list=list.filter(p=>calcStatus(p.id,tk)===sv);}
  const mv=(window._fMedVal||'').toLowerCase();
  if(mv){
    // หาชื่อยาเต็มจาก MED_OPTIONS เพื่อ fuzzy match
    const mvOpt = typeof MED_OPTIONS!=='undefined'
      ? MED_OPTIONS.find(o=>(o.code||'').toLowerCase()===mv||(o.code||'').toLowerCase()===mv)
      : null;
    // ใช้ชื่อเต็มจาก selectMedFilter ถ้ามี (เช่น "Cetirizine", "Diclofenac")
    const mvFull = (window._fMedFull||'').toLowerCase() || (mvOpt ? (mvOpt.full||'').toLowerCase() : mv);
    list=list.filter(p=>{
      // ตรวจจาก allMedDetails ก่อน (ข้อมูลละเอียดกว่า) ถ้าไม่มีค่อยใช้ p.meds
      const src = (typeof allMedDetails!=='undefined' && allMedDetails.filter(m=>m.patientHn===p.id).length)
        ? allMedDetails.filter(m=>m.patientHn===p.id)
        : (p.meds||[]);
      return src.some(m=>{
        const c=(m.medicineCode||m.code||'').toLowerCase();
        const f=(m.medicineName||m.full||'').toLowerCase();
        // match ด้วย code ตรง หรือ ชื่อยาครอบคลุม (fuzzy)
        return c===mv || f===mv || f.includes(mvFull) || mvFull.includes(f.split(' ')[0]);
      });
    });
  }
  const tv=document.getElementById('fTime').value;
  if(tv){const tk=todayKey();list=list.filter(p=>p.lastTs&&dkOf(p.lastTs)===tk&&tslot(p.lastTs.getHours(),p.lastTs.getMinutes())===tv);}
  if(selectedDate){
    const selKey=dkOf(selectedDate);
    list=list.filter(p=>p.lastTs&&dkOf(p.lastTs)===selKey);
  }
  fpList=list;
  renderTable(list);
}

// ── SEARCH ──
function hsrch(val){
  const dd=document.getElementById('sdd');
  sq=val.trim();
  if(!sq){dd.classList.remove('show');applyF();return;}
  const q=sq.toLowerCase();
  const m=PATIENTS.filter(p=>p.name.toLowerCase().includes(q)||p.pid.includes(q)||p.id.toLowerCase().includes(q));
  dd.innerHTML=m.length
    ?m.map(p=>`<div class="srch-item" onclick="pickS('${p.id}')"><div>${p.name}</div><div class="srch-sub">${p.pid} · ${p.id}</div></div>`).join('')
    :`<div class="srch-none">ไม่พบข้อมูลคนไข้</div>`;
  dd.classList.add('show');applyF();
}
function pickS(id){
  const p=PATIENTS.find(x=>x.id===id);
  document.getElementById('sinput').value=p.name;
  document.getElementById('sdd').classList.remove('show');
  sq=p.name;applyF();
}

// ── PANEL ──
let curMedDetails = [];

async function openPanel(id){
  const p=PATIENTS.find(x=>x.id===id);if(!p)return;
  curPt=p;
  curMedDetails=[];
  panelSelectedDate=null;
  panelCalOpen=false;
  panelCalViewDate=new Date();
  // ✅ ล้าง scanLog และ symptomLog ของ HN นี้ออกก่อน แล้วโหลดใหม่จาก server
  // ป้องกันข้อมูลเก่าของ HN ที่ถูกลบแล้วสร้างใหม่ทับ HN เดิม
  scanLog = scanLog.filter(s => s.pid !== id);
  symptomLog = symptomLog.filter(s => s.pid !== id);
  document.getElementById('dpanel').classList.add('open');
  document.getElementById('picard').innerHTML=`
    <div onclick="openEditPatient('${p.id}')" style="cursor:pointer;border:1.5px solid var(--border);border-radius:var(--rs);padding:16px;transition:border-color .15s;" onmouseover="this.style.borderColor='var(--primary)'" onmouseout="this.style.borderColor='var(--border)'">
      <div class="pi-nm" style="margin-bottom:12px">${p.name}</div>
      <div class="pi-grid">
        <div class="pi-l">อายุ</div><div class="pi-v">${p.age}</div>
        <div class="pi-l">HN</div><div class="pi-v">${p.id}</div>
        <div class="pi-l">เพศ</div><div class="pi-v">${p.gender}</div>
        <div class="pi-l">บัตรประชาชน</div><div class="pi-v">${p.pid}</div>
        <div class="pi-l">กรุ๊ปเลือด</div><div class="pi-v">${p.blood}</div>
        <div class="pi-l">สิทธิ</div><div class="pi-v">${p.rights}</div>
        <div class="pi-l">โทรศัพท์</div><div class="pi-v">${p.tel}</div>
      </div>
    </div>`;
  try{
    const res=await fetch(`${API}/api/medicines/${encodeURIComponent(id)}?_t=${Date.now()}`);
    curMedDetails=await res.json();
    allMedDetails=allMedDetails.filter(m=>m.patientHn!==id).concat(curMedDetails);
  }catch(e){curMedDetails=[];}
  await loadPatientScans(id);
  await loadSymptoms(id);
  renderTable(fpList);renderTab();
}
function closePanel(){
  document.getElementById('dpanel').classList.remove('open');
  curPt=null;renderTable(fpList);
}
function swTab(t,el){
  curTab=t;
  panelSelectedDate=null;
  panelCalOpen=false;
  document.querySelectorAll('.ptab').forEach(x=>x.classList.remove('on'));
  if(el)el.classList.add('on');
  renderTab();
}

// ── PANEL DATE PICKER ──
function renderPanelCal(){
  const y=panelCalViewDate.getFullYear(),m=panelCalViewDate.getMonth();
  const el=document.getElementById('panelCalMonthLabel');
  if(el) el.textContent=thaiMonthYear(panelCalViewDate);
  const grid=document.getElementById('panelCalGrid');
  if(!grid)return;
  const days=['อา','จ','อ','พ','พฤ','ศ','ส'];
  let html=days.map(d=>`<div class="cal-dow">${d}</div>`).join('');
  const first=new Date(y,m,1);
  const startDow=first.getDay();
  const daysInMonth=new Date(y,m+1,0).getDate();
  const prevDays=new Date(y,m,0).getDate();
  const todayStr=dkOf(new Date());
  const selStr=panelSelectedDate?dkOf(panelSelectedDate):'';
  for(let i=0;i<startDow;i++){html+=`<div class="cal-day other-month">${prevDays-startDow+1+i}</div>`;}
  for(let d=1;d<=daysInMonth;d++){
    const dateStr=`${y}-${pad(m+1)}-${pad(d)}`;
    let cls='cal-day';
    if(dateStr===todayStr)cls+=' today';
    if(dateStr===selStr)cls+=' selected';
    html+=`<div class="${cls}" onclick="pickPanelDate(${y},${m},${d})">${d}</div>`;
  }
  const remaining=42-(startDow+daysInMonth);
  for(let d=1;d<=remaining;d++){html+=`<div class="cal-day other-month">${d}</div>`;}
  grid.innerHTML=html;
}
function togglePanelCal(){
  panelCalOpen=!panelCalOpen;
  const dd=document.getElementById('panelCalDd');
  if(!dd)return;
  if(panelCalOpen){dd.style.display='block';renderPanelCal();}
  else dd.style.display='none';
}
function panelCalPrev(){
  panelCalViewDate=new Date(panelCalViewDate.getFullYear(),panelCalViewDate.getMonth()-1,1);
  renderPanelCal();
}
function panelCalNext(){
  panelCalViewDate=new Date(panelCalViewDate.getFullYear(),panelCalViewDate.getMonth()+1,1);
  renderPanelCal();
}
function pickPanelDate(y,m,d){
  panelSelectedDate=new Date(y,m,d);
  panelCalOpen=false;
  const dd=document.getElementById('panelCalDd');
  if(dd)dd.style.display='none';
  renderTab();
}
function clearPanelDate(){
  panelSelectedDate=null;
  panelCalOpen=false;
  const dd=document.getElementById('panelCalDd');
  if(dd)dd.style.display='none';
  renderTab();
}

// ── HTML สำหรับ panel date picker (ใช้ใน logs/symptoms) ──
function panelDatePickerHtml(){
  const selStr=panelSelectedDate
    ?`${pad(panelSelectedDate.getDate())}/${pad(panelSelectedDate.getMonth()+1)}/${panelSelectedDate.getFullYear()}`
    :'Select Date';
  const isActive=panelSelectedDate?'active':'';
  return`<div style="position:relative;margin-bottom:12px;" id="panelDateWrap">
    <div class="date-trigger ${isActive}" onclick="togglePanelCal()" style="width:100%;box-sizing:border-box;">
      <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
      <span id="panelDateTriggerText">${selStr}</span>
      <svg class="caret" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
    </div>
    <div id="panelCalDd" class="cal-dd" style="display:none;width:100%;left:0;right:0;">
      <div class="cal-nav">
        <button class="cal-nav-btn" onclick="panelCalPrev()"><svg viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6"/></svg></button>
        <span class="cal-month" id="panelCalMonthLabel"></span>
        <button class="cal-nav-btn" onclick="panelCalNext()"><svg viewBox="0 0 24 24"><polyline points="9 6 15 12 9 18"/></svg></button>
      </div>
      <div class="cal-grid" id="panelCalGrid"></div>
      <button class="cal-clear" onclick="clearPanelDate()">ล้างการเลือก</button>
    </div>
  </div>`;
}

function renderTab(){
  if(!curPt)return;
  const p=curPt,c=document.getElementById('pbody'),tk=todayKey();
  if(curTab==='scan'){
    const items=scanLog.filter(s=>s.pid===p.id&&s.dk===tk);
    if(!items.length){c.innerHTML=`<div class="empty-p"><div class="empty-pi">📡</div>ยังไม่มีการสแกนยาวันนี้<div class="empty-ps">ข้อมูลจะขึ้นเมื่อผู้ป่วยสแกนยา</div></div>`;return;}
    c.innerHTML=`<span class="dh">${thaiD(new Date())}</span>`+
      items.map(s=>`<div class="sc-item">
        <div class="sc-ico">${msvg(s.code)}</div>
        <div class="sc-inf"><div class="sc-n">${s.code} (${s.full})</div><div class="sc-d">จำนวน ${s.qty} เม็ด</div></div>
        <div class="sc-t"><div class="sc-th">${fmtT(s.ts)}</div><div class="sc-td">วันนี้</div></div>
      </div>`).join('');
  }else if(curTab==='medicine'){
    const allMeds=curMedDetails.length ? curMedDetails : (curPt.meds||[]);
    const filterHtml=panelDatePickerHtml();
    const addMedBtnHtml = `<button onclick="openMedModalForPatient('${curPt.id}')" style="display:flex;align-items:center;justify-content:center;gap:6px;width:100%;padding:10px;margin-top:10px;border:none;border-radius:var(--rs);background:var(--primary);font-family:'DM Sans','Sarabun',sans-serif;font-size:13px;font-weight:600;color:white;cursor:pointer;transition:background .13s;" onmouseover="this.style.background='var(--primary-dark)'" onmouseout="this.style.background='var(--primary)'">+ เพิ่มยา</button>`;
    if(!allMeds.length){
      c.innerHTML=filterHtml+`<div class="empty-p"><div class="empty-pi">💊</div>ยังไม่มีรายการยา<div class="empty-ps">ยังไม่มีข้อมูลยาของผู้ป่วยรายนี้</div></div>`+addMedBtnHtml;
      return;
    }
    // กรองตามวันที่รับยาที่เลือก
    const meds = panelSelectedDate
      ? allMeds.filter(m => {
          const rawDate = m.receivedDate || m.date || '';
          if (!rawDate) return false;
          return rawDate.split('T')[0] === dkOf(panelSelectedDate);
        })
      : allMeds;
    const addMedBtn = addMedBtnHtml;
    if(!meds.length){
      c.innerHTML=filterHtml+`<div class="empty-p"><div class="empty-pi">💊</div>ไม่มีรายการยาในวันที่เลือก<div class="empty-ps">ลองเลือกวันอื่นหรือล้างการกรองวันที่</div></div>`+addMedBtn;
      return;
    }
    // จัดกลุ่มตามวันที่รับยา
    const medsByDate={};
    meds.forEach(m=>{
      const dk=(m.receivedDate||m.date||'').split('T')[0]||'unknown';
      if(!medsByDate[dk])medsByDate[dk]=[];
      medsByDate[dk].push(m);
    });
    const dateGroups=Object.keys(medsByDate).sort((a,b)=>b.localeCompare(a));
    c.innerHTML=filterHtml+dateGroups.map(dk=>{
      const d=dk!=='unknown'?new Date(dk+'T12:00:00'):null;
      const dateLabel=d?thaiD(d):'ไม่ระบุวันที่';
      return`<span class="dh">${dateLabel}</span>`+medsByDate[dk].map(m=>{
      const code      = m.medicineCode || m.code || '';
      const fullName  = m.medicineName || m.full || m.name || code;
      const dateRaw   = m.receivedDate || m.date || '';
      const usageType = m.usageType || 'ชั่วคราว';
      const doseAmt   = m.doseAmount || m.dose || m.qty || 1;
      const unit      = m.unit || 'เม็ด';
      const timings   = Array.isArray(m.timings) ? m.timings : (Array.isArray(m.timing) ? m.timing : []);
      
      const explicitFreq = timings.find(t => typeof t === 'string' && t.includes('ทุก') && t.includes('ชั่วโมง'));
      
      // 🟢 กรองเอาเฉพาะข้อมูล "วิธีกิน" (ตัดความถี่ทิ้งไป)
      const cleanTimings = timings.filter(t => typeof t === 'string' && !t.includes('ทุก') && !t.includes('ชั่วโมง'));
      
      const freqPerDay= m.freqPerDay || 0;
      const freqLabel = explicitFreq ? explicitFreq : '-';
      
      // ✅ นับ ครั้ง/วัน จาก route ก่อน (เช่น "ก่อนอาหารเที่ยง, ก่อนอาหารเย็น, ก่อนนอน" = 3 ครั้ง)
      //    ถ้า route ว่าง ค่อยดูจาก cleanTimings แล้วค่อย freqPerDay
      const routeTimings = (m.route && m.route !== '-' && m.route !== '')
        ? m.route.split(',').map(s => s.trim()).filter(Boolean)
        : [];
      let calculatedTimesPerDay = 1;
      if (routeTimings.length > 0) {
        calculatedTimesPerDay = routeTimings.length;   // ✅ นับจากวิธีกินใน route
      } else if (cleanTimings.length > 0) {
        calculatedTimesPerDay = cleanTimings.length;
      } else if (freqPerDay > 0) {
        calculatedTimesPerDay = freqPerDay;
      }
      const timesPerDay = `${calculatedTimesPerDay} ครั้ง`;
      
      const usageLabel = (usageType === 'continuous' || usageType === 'ต่อเนื่อง') ? 'ต่อเนื่อง' : 'ใช้ชั่วคราว';
      const timingStr = (m.route && m.route !== '-' && m.route !== '') ? m.route : (cleanTimings.length > 0 ? cleanTimings.join(', ') : '-');

      let dateStr='-';
      if(dateRaw){
        const d=new Date(dateRaw+'T12:00:00');
        const M=['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
        dateStr=`${d.getDate()} ${M[d.getMonth()]} ${d.getFullYear()+543}`;
      }
      const tagCls = medCls(code);
      const totalQty   = m.initialQuantity||m.totalQuantity||m.qty||0;  // ✅ จำนวนตั้งต้น
      const remaining  = m.totalQuantity||0;  // ✅ คงเหลือจริง
      
      return`<div class="med-detail-card" style="cursor:pointer; transition:0.2s;" onmouseover="this.style.borderColor='var(--primary)'" onmouseout="this.style.borderColor='transparent'" onclick="openEditSavedMed('${m._id}')">
        <div class="mdc-header">
          <div class="mtag ${tagCls}" style="width:38px;height:38px;font-size:10px;border-radius:10px;flex-shrink:0">${code}</div>
          <div class="mdc-name">${fullName}</div>
        </div>
        <div class="mdc-grid">
          <div class="mdc-l">วันที่รับยา</div><div class="mdc-v">${dateStr}</div>
          <div class="mdc-l">การใช้ยา</div><div class="mdc-v">${usageLabel}</div>
          <div class="mdc-l">จำนวน/ครั้ง</div><div class="mdc-v">${doseAmt} ${unit}</div>
          <div class="mdc-l">จำนวนทั้งหมด</div><div class="mdc-v">${totalQty} ${unit}</div>
          <div class="mdc-l">ความถี่</div><div class="mdc-v">${freqLabel}</div>
          <div class="mdc-l">วิธีกิน</div><div class="mdc-v">${timingStr}</div>
          <div class="mdc-l">ครั้ง/วัน</div><div class="mdc-v">${timesPerDay}</div>
        </div>
      </div>`;
    }).join('');
    }).join('')+addMedBtn;
  }else if(curTab==='logs'){
    const all=scanLog.filter(s=>s.pid===p.id);
    const filterHtml=panelDatePickerHtml();
    if(!all.length){c.innerHTML=filterHtml+`<div class="empty-p"><div class="empty-pi">📋</div>ยังไม่มีประวัติการสแกนยา<div class="empty-ps">ประวัติจะแสดงหลังผู้ป่วยสแกนยา</div></div>`;return;}
    // กรองตามวันที่เลือก
    const filtered=panelSelectedDate
      ? all.filter(s=>dkOf(s.ts)===dkOf(panelSelectedDate))
      : all;
    const grp={};
    filtered.forEach(s=>{if(!grp[s.dk])grp[s.dk]=[];grp[s.dk].push(s);});
    const listHtml=!filtered.length
      ? `<div class="empty-p"><div class="empty-pi">📋</div>ไม่มีข้อมูลในวันที่เลือก</div>`
      : Object.keys(grp).sort((a,b)=>b.localeCompare(a)).map(dk=>{
          const d=new Date(dk+'T12:00:00');
          return`<span class="dh">${thaiD(d)}</span>`+
            grp[dk].map(s=>{
              const tagCls=medCls(s.code);
              // หาข้อมูลยาเพิ่มเติมจาก allMedDetails — filter patientHn ด้วยเสมอ
              const medDetail=allMedDetails.find(m=>{
                const mHn=(m.patientHn||'').replace(/\s/g,'').toLowerCase();
                const pHn=(p.id||'').replace(/\s/g,'').toLowerCase();
                if(mHn && pHn && mHn!==pHn) return false;
                const mCode=(m.medicineCode||m.code||'').toLowerCase();
                const mName=(m.medicineName||m.full||'').toLowerCase();
                const sCode=(s.code||'').toLowerCase();
                const sFull=(s.full||'').toLowerCase();
                return mCode===sCode || mName===sFull || sFull.includes(mName);
              });
              const qty = s.qty || medDetail?.doseAmount || 1;
              const unit = medDetail?.unit || 'เม็ด';
              // slotKey จากแอพเป็นภาษาไทย เช่น "เช้า","เที่ยง","เย็น" → match กับ route segment
              let slot = getSlotLabel(s.ts);
              if(medDetail?.route && medDetail.route!=='-'){
                const _segs = medDetail.route.split(',').map(x=>x.trim()).filter(Boolean);
                if(s.slotKey){
                  const _matched = _segs.find(seg=>seg.includes(s.slotKey));
                  slot = _matched || medDetail.route;
                } else {
                  slot = medDetail.route;
                }
              }
              // ✅ คำนวณยาคงเหลือ ณ เวลาที่สแกน
              let remaining = null;
              if (s.remainingAfterScan != null) {
                // scan ใหม่: มี snapshot จาก server โดยตรง
                remaining = s.remainingAfterScan;
              } else if (medDetail) {
                // scan เก่า: คำนวณย้อนหลังโดยเรียงตามเวลาแล้วใช้ index
                const mCode = (medDetail.medicineCode||medDetail.code||'').toLowerCase();
                const mName = (medDetail.medicineName||medDetail.full||'').toLowerCase();
                const sameMedScans = (scanLog.filter(x=>p&&x.pid===p.id)||[])
                  .filter(x => {
                    const xCode = (x.code||'').toLowerCase();
                    const xFull = (x.full||'').toLowerCase();
                    return xCode === mCode || xFull === mName || xFull.includes(mName);
                  })
                  .sort((a,b) => a.ts - b.ts);
                // เปรียบด้วย _id หรือ timestamp (ไม่ใช้ object reference)
                const sId = s._id || s.id || fmtT(s.ts);
                const scanIdx = sameMedScans.findIndex(x => {
                  const xId = x._id || x.id || fmtT(x.ts);
                  return xId === sId;
                });
                if (scanIdx >= 0) {
                  const doseEach = s.qty || medDetail.doseAmount || 1;
                  const totalDeducted = (scanIdx + 1) * doseEach;
                  const initQty = medDetail.initialQuantity || medDetail.totalQuantity || 0;
                  remaining = Math.max(0, initQty - totalDeducted);
                }
              }
              // ดึงขนาดโดสจากชื่อยา เช่น "Ibuprofen 300" → "300 mg"
              const doseMatch = (s.full||'').match(/(\d+(\.\d+)?)\s*(mg|mcg|g|ml|%)?\s*$/i);
              const doseStr = doseMatch ? (doseMatch[3] ? `${doseMatch[1]} ${doseMatch[3]}` : `${doseMatch[1]} mg`) : '-';
              const medNameClean = (s.full||'').replace(/\s*\d+(\.\d+)?\s*(mg|mcg|g|ml|%)?\s*$/i,'').trim() || s.code;
              return`<div class="med-detail-card" style="cursor:default;">
                <div class="mdc-header">
                  <div class="mtag ${tagCls}" style="width:38px;height:38px;font-size:10px;border-radius:10px;flex-shrink:0">${s.code}</div>
                  <div class="mdc-name">${medNameClean}</div>
                </div>
                <div class="mdc-grid">
                  <div class="mdc-l">วันที่</div><div class="mdc-v">${thaiD(new Date(dk+'T12:00:00'))}</div>
                  <div class="mdc-l">เวลาที่สแกน</div><div class="mdc-v">${fmtT(s.ts)} น.</div>
                  <div class="mdc-l">จำนวน/ครั้ง</div><div class="mdc-v">${qty} ${unit}</div>
                  <div class="mdc-l">วิธีกิน</div><div class="mdc-v">${slot}</div>
                  <div class="mdc-l">ขนาดโดส</div><div class="mdc-v">${doseStr}</div>
                  ${remaining!==null?`<div class="mdc-l">ยาคงเหลือ</div><div class="mdc-v">${remaining} ${unit}</div>`:''}
                </div>
              </div>`;
            }).join('');
        }).join('');
    c.innerHTML=filterHtml+listHtml;
  }else{
    const filterHtml=panelDatePickerHtml();
    const hasScan=scanLog.some(s=>s.pid===p.id);
    const syms=symptomLog.filter(s=>s.pid===p.id);
    if(!hasScan){c.innerHTML=filterHtml+`<div class="empty-p"><div class="empty-pi">💊</div>ยังไม่มีข้อมูล<div class="empty-ps">ผู้ป่วยต้องสแกนยาก่อนจึงจะสามารถบันทึกอาการได้</div></div>`;return;}
    if(!syms.length){c.innerHTML=filterHtml+`<div class="empty-p"><div class="empty-pi">😊</div>ไม่มีอาการข้างเคียง<div class="empty-ps">ยังไม่มีการรายงานอาการหลังรับประทานยา</div></div>`;return;}
    // กรองตามวันที่เลือก
    const filteredSyms=panelSelectedDate
      ? syms.filter(s=>s.dk===dkOf(panelSelectedDate) || s.date===thaiD(panelSelectedDate) || (s.savedAtTime && dkOf(panelSelectedDate)===dkOf(panelSelectedDate)))
      : syms;
    // กรองด้วย dateKey เป็นหลัก
    const filteredByDate=panelSelectedDate
      ? syms.filter(s=>{
          const selDk=dkOf(panelSelectedDate);
          return s.dk===selDk;
        })
      : syms;
    if(panelSelectedDate&&!filteredByDate.length){
      c.innerHTML=filterHtml+`<div class="empty-p"><div class="empty-pi">😊</div>ไม่มีอาการข้างเคียง<div class="empty-ps">ไม่มีข้อมูลในวันที่เลือก</div></div>`;
      return;
    }
    const grp={};
    filteredByDate.forEach(s=>{if(!grp[s.date])grp[s.date]=[];grp[s.date].push(s);});
    c.innerHTML=filterHtml+Object.entries(grp).map(([date,items])=>`
      <span class="dh">${date}</span>
      ${items.map(s=>{
        const tagCls = medCls(s.medCode || 'default');
        const codeLabel = s.medCode || (s.medName||'').slice(0,3).toUpperCase() || '?';
        return `<div class="med-detail-card sy-card">
          <div class="mdc-header">
            <div class="mtag ${tagCls}" style="width:38px;height:38px;font-size:10px;border-radius:10px;flex-shrink:0">${codeLabel}</div>
            <div class="mdc-name">${s.medName || s.medFull || '-'}</div>
          </div>
          <div class="mdc-grid">
            <div class="mdc-l">เวลาสแกนยา</div><div class="mdc-v">${s.time || '-'} น.</div>
            <div class="mdc-l">เวลาที่กรอกผลข้างเคียง</div><div class="mdc-v">${s.savedAtTime ? s.savedAtTime + ' น.' : '-'}</div>
            <div class="mdc-l">จำนวน/ครั้ง</div><div class="mdc-v">${s.qty} เม็ด</div>
            ${s.dose ? `<div class="mdc-l">ขนาดโดส</div><div class="mdc-v">${s.dose}</div>` : ''}
            <div class="mdc-l">ผลข้างเคียง</div><div class="mdc-v sy-desc">${s.desc}</div>
          </div>
        </div>`;
      }).join('')}`).join('');
  }
}

// 🟢 เปิด modal เพิ่มยาให้คนไข้ที่เลือกอยู่ใน panel
function openMedModalForPatient(hn) {
  if (!hn) return;
  window.editingSavedMedId = null;
  window.editingSavedMedHn = hn;
  const overlay = document.getElementById('medModalOverlay');
  if (!overlay) return;
  overlay.classList.add('show');
  // reset form
  document.getElementById('mm-name').value = '';
  document.getElementById('mm-date').value = '';
  document.getElementById('mm-usage-type').value = 'ชั่วคราว';
  document.getElementById('mm-days').value = '';
  document.getElementById('mm-dose-mg').value = '';
  document.getElementById('mm-dose').value = '';
  document.getElementById('mm-unit').value = 'เม็ด';
  document.getElementById('mm-freq').value = '';
  document.querySelectorAll('input[name="mm-timing"]').forEach(cb => cb.checked = false);
  document.getElementById('btnSaveMed').textContent = '+ เพิ่มลงรายการ';
  const delMedBtn = document.getElementById('btnDeleteMed');
  if (delMedBtn) delMedBtn.style.display = 'none';
  const qrBtn = document.getElementById('btnPrintQR');
  if (qrBtn) qrBtn.style.display = 'none';
  if (typeof calcMedTotal === 'function') calcMedTotal();
}

// 🔴 เปิดฟอร์มแก้ไขยา 
function openEditSavedMed(id) {
  if (!id || id === 'undefined') return;
  const m = curMedDetails.find(x => x._id === id);
  if(!m) return;

  window.editingSavedMedId = id;
  window.editingSavedMedHn = m.patientHn;

  document.getElementById('medModalOverlay').classList.add('show');
  
  // แยกชื่อยา กับ doseMg ออกจากกัน เช่น "Paracetamol 300" → name="Paracetamol", doseMg="300"
  const fullName = m.medicineName || '';
  const doseMatch = fullName.match(/^(.+?)\s+(\d+(\.\d+)?\s*(mg|mcg|g|ml|%)?)$/i);
  const baseName = m.baseName || (doseMatch ? doseMatch[1].trim() : fullName);
  const doseMgVal = m.doseMg || (doseMatch ? doseMatch[2].trim() : '');

  document.getElementById('mm-name').value = baseName;
  document.getElementById('mm-date').value = m.receivedDate || '';
  document.getElementById('mm-usage-type').value = m.usageType || 'ชั่วคราว';
  document.getElementById('mm-days').value = m.durationDays || '';
  document.getElementById('mm-dose-mg').value = doseMgVal;
  document.getElementById('mm-dose').value = m.doseAmount || '';
  document.getElementById('mm-unit').value = m.unit || 'เม็ด';

  let freqVal = '';
  const explicitFreq = (m.timings || []).find(t => typeof t === 'string' && t.includes('ทุก') && t.includes('ชั่วโมง'));
  if (explicitFreq) freqVal = explicitFreq;
  document.getElementById('mm-freq').value = freqVal;

  const routes = m.route && m.route !== '-' ? m.route.split(', ') : [];
  document.querySelectorAll('input[name="mm-timing"]').forEach(cb => {
    cb.checked = routes.includes(cb.value);
  });

  document.getElementById('btnSaveMed').textContent = 'อัปเดตข้อมูล';
  if(typeof calcMedTotal === 'function') calcMedTotal();
  const delMedBtn = document.getElementById('btnDeleteMed');
  if (delMedBtn) delMedBtn.style.display = 'block';
  // แสดงปุ่มพิมพ์ QR เฉพาะตอน edit
  const qrBtn = document.getElementById('btnPrintQR');
  if (qrBtn) { qrBtn.style.display = 'inline-flex'; qrBtn.dataset.medId = id; }
}

// ── NAV ──
function goPage(page){
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.getElementById('page-'+page).classList.add('active');
  document.querySelectorAll('.sb-row').forEach(r=>r.classList.remove('on'));
  document.getElementById('nav-'+page).classList.add('on');
  document.getElementById('ptitle').textContent=page==='dashboard'?'Dashboard':'Patient List';
  if(page==='dashboard')renderDash();
}

// ── CLOCK ──
setInterval(()=>{
  const n=new Date();
  const timeEl=document.getElementById('dashClockTime');
  const dateEl=document.getElementById('dashClockDate');
  if(timeEl) timeEl.textContent=n.toLocaleString('th-TH',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  if(dateEl) dateEl.textContent=n.toLocaleString('th-TH',{weekday:'short',day:'numeric',month:'short',year:'2-digit'});
},1000);

// ── AUTO REFRESH ──
setInterval(async ()=>{
  const prevMedCount = curMedDetails.length;
  await loadTodayScans();
  // ถ้ากำลังดู panel อยู่ → reload curMedDetails เพื่อตรวจสอบว่ายาหมดหรือยัง
  if(curPt){
    try{
      const res=await fetch(`${API}/api/medicines/${encodeURIComponent(curPt.id)}`);
      if(res.ok){
        const freshMeds=await res.json();
        const freshCount=freshMeds.length;
        // ถ้า medicine list เปลี่ยน (ยาหมดถูกลบออก) → refresh panel + patient list
        if(freshCount !== prevMedCount){
          curMedDetails=freshMeds;
          allMedDetails=allMedDetails.filter(m=>m.patientHn!==curPt.id).concat(freshMeds);
          await loadPatients(true);
          renderTab();
        }
      }
    }catch(e){}
  }
},10000);

// ── INIT ──
// ── Dashboard Date Picker State ──
let dashSelectedDate = null;
let dashCalViewDate = new Date();

function toggleDashCal(){
  const dd = document.getElementById('dashCalDd');
  const isOpen = dd.classList.contains('show');
  document.querySelectorAll('.cal-dd').forEach(x => x.classList.remove('show'));
  if(!isOpen){ dd.classList.add('show'); renderDashCal(); }
}
function renderDashCal(){
  const y = dashCalViewDate.getFullYear(), m = dashCalViewDate.getMonth();
  document.getElementById('dashCalMonthLabel').textContent = thaiMonthYear(dashCalViewDate);
  const grid = document.getElementById('dashCalGrid');
  const days = ['อา','จ','อ','พ','พฤ','ศ','ส'];
  let html = days.map(d=>`<div class="cal-dow">${d}</div>`).join('');
  const first = new Date(y,m,1);
  const startDow = first.getDay();
  const daysInMonth = new Date(y,m+1,0).getDate();
  const prevDays = new Date(y,m,0).getDate();
  const todayStr = dkOf(new Date());
  const selStr = dashSelectedDate ? dkOf(dashSelectedDate) : '';
  for(let i=0;i<startDow;i++){html+=`<div class="cal-day other-month">${prevDays-startDow+1+i}</div>`;}
  for(let d=1;d<=daysInMonth;d++){
    const dateStr=`${y}-${pad(m+1)}-${pad(d)}`;
    let cls='cal-day';
    if(dateStr===todayStr)cls+=' today';
    if(dateStr===selStr)cls+=' selected';
    html+=`<div class="${cls}" onclick="pickDashDate(${y},${m},${d})">${d}</div>`;
  }
  const remaining=42-(startDow+daysInMonth);
  for(let d=1;d<=remaining;d++){html+=`<div class="cal-day other-month">${d}</div>`;}
  grid.innerHTML=html;
}
function dashCalPrev(){ dashCalViewDate=new Date(dashCalViewDate.getFullYear(),dashCalViewDate.getMonth()-1,1); renderDashCal(); }
function dashCalNext(){ dashCalViewDate=new Date(dashCalViewDate.getFullYear(),dashCalViewDate.getMonth()+1,1); renderDashCal(); }
function pickDashDate(y,m,d){
  dashSelectedDate=new Date(y,m,d);
  document.getElementById('dashDateTriggerText').textContent=`${pad(d)}–${['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'][m]}–${y}`;
  document.getElementById('dashDateTrigger').classList.add('active');
  document.getElementById('dashCalDd').classList.remove('show');
}
function clearDashDate(){
  dashSelectedDate=null;
  document.getElementById('dashDateTriggerText').textContent='Select Date';
  document.getElementById('dashDateTrigger').classList.remove('active');
  document.getElementById('dashCalDd').classList.remove('show');
  // reset filter state → กลับแสดง latest 10 scan เหมือนตอนเปิดหน้าใหม่
  window._dashSearchActive = false;
  window._dashActiveFilters = { date:'', timeRange:'', hnQuery:'', medVal:'', medFull:'', status:'', routes: new Set() };
  renderDash();
}
document.addEventListener('click', e=>{
  if(!e.target.closest('#dashDateWrap')) document.getElementById('dashCalDd')?.classList.remove('show');
});


(function tick(){
  const n=new Date();
  const timeEl=document.getElementById('dashClockTime');
  const dateEl=document.getElementById('dashClockDate');
  if(timeEl) timeEl.textContent=n.toLocaleString('th-TH',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  if(dateEl) dateEl.textContent=n.toLocaleString('th-TH',{weekday:'short',day:'numeric',month:'short',year:'2-digit'});
})();
(async function init(){
  await loadPatients();
  await loadTodayScans();
  loadAllLastScans();
  renderDash();
})();

// ══════════════════════════════════
//  QR CODE FUNCTIONS
// ══════════════════════════════════

// โหลด qrcode.js library แบบ dynamic
function loadQRLib(cb){
  if(window.QRCode){ cb(); return; }
  const s=document.createElement('script');
  s.src='https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
  s.onload=cb;
  document.head.appendChild(s);
}

function printMedQR(){
  const id = document.getElementById('btnPrintQR').dataset.medId;
  const m  = curMedDetails.find(x => x._id === id);
  if(!m){ alert('ไม่พบข้อมูลยา'); return; }

  const medCode = m.medicineCode || m.code || '';
  const medName = (m.medicineName || m.baseName || medCode)
    .replace(/\s*\d+(\.\d+)?\s*(mg|mcg|g|ml|%)?\s*$/i,'').trim();

  loadQRLib(() => {
    // แสดง overlay
    const overlay = document.getElementById('qrPrintOverlay');
    overlay.classList.add('show');
    document.getElementById('qrMedName').textContent = medName;
    document.getElementById('qrMedCode').textContent = `รหัสยา: ${medCode}`;

    // generate QR ลง canvas
    const canvas = document.getElementById('qrCanvas');
    canvas.width  = 200;
    canvas.height = 200;
    // ลบ QR เก่าถ้ามี
    const container = document.createElement('div');
    new QRCode(container, {
      text:   medCode,
      width:  200,
      height: 200,
      colorDark:  '#1F2937',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.H,
    });
    // copy canvas จาก QRCode lib
    setTimeout(() => {
      const qrImg = container.querySelector('canvas') || container.querySelector('img');
      const ctx   = canvas.getContext('2d');
      ctx.clearRect(0,0,200,200);
      if(qrImg && qrImg.tagName==='CANVAS'){
        ctx.drawImage(qrImg,0,0,200,200);
      } else if(qrImg && qrImg.tagName==='IMG'){
        const img=new Image();
        img.onload=()=>ctx.drawImage(img,0,0,200,200);
        img.src=qrImg.src;
      }
    }, 100);
  });
}

function closeQrModal(){
  const overlay = document.getElementById('qrPrintOverlay');
  overlay.classList.remove('show');
  // กลับไปหน้า med modal (หน้าก่อนหน้า)
  const medOverlay = document.getElementById('medModalOverlay');
  if (medOverlay) medOverlay.classList.add('show');
}

function doPrintQR(){
  const medName = document.getElementById('qrMedName').textContent;
  const medCode = document.getElementById('qrMedCode').textContent;
  const canvas  = document.getElementById('qrCanvas');
  const imgData = canvas.toDataURL('image/png');

  const win = window.open('','_blank','width=400,height=500');
  win.document.write(`
    <!DOCTYPE html><html><head>
    <meta charset="UTF-8">
    <title>QR Code - ${medName}</title>
    <link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
    <style>
      * { margin:0; padding:0; box-sizing:border-box; }
      body { font-family:'Sarabun',sans-serif; display:flex; align-items:center; justify-content:center; min-height:100vh; background:#F9FAFB; }
      .card { background:white; border:1.5px solid #E5E7EB; border-radius:16px; padding:28px 24px; text-align:center; width:260px; box-shadow:0 4px 20px rgba(0,0,0,0.08); }
      .logo { font-size:13px; font-weight:700; color:#6B7280; margin-bottom:16px; letter-spacing:1px; }
      img { width:180px; height:180px; border-radius:8px; display:block; margin:0 auto; }
      .name { font-size:16px; font-weight:700; color:#1F2937; margin-top:14px; }
      .code { font-size:12px; color:#6B7280; margin-top:4px; }
      .hint { font-size:11px; color:#9CA3AF; margin-top:12px; padding-top:12px; border-top:1px dashed #E5E7EB; }
    </style>
    </head><body>
    <div class="card">
      <div class="logo">MYHEALTH</div>
      <img src="${imgData}" alt="QR"/>
      <div class="name">${medName}</div>
      <div class="code">${medCode}</div>
      <div class="hint">สแกนด้วยแอพ Myhealth เพื่อบันทึกการทานยา</div>
    </div>
    <script>window.onload=()=>{window.print();}<\/script>
    </html>
  `);
  win.document.close();
}