// ══════════════════════════════════
//  CREATE PATIENT MODAL
// ══════════════════════════════════

// MED_OPTIONS โหลดจาก MongoDB (medications collection) ผ่าน API
let MED_OPTIONS = [];
// เก็บ _id ของแต่ละยาไว้สำหรับการลบ
let _medIdMap = {}; // { code: _id }

async function loadMedOptions() {
  try {
    const res = await fetch('/api/medications');
    if (!res.ok) throw new Error();
    const data = await res.json();
    // normalize code ให้ตรงมาตรฐาน (ASP→ASA, PAR→PCM, ฯลฯ)
    const CODE_FIX = { ASP:'ASA', PAR:'PCM', PARA:'PCM', CET:'CTZ', DIC:'DCL', DICL:'DCL' };
    MED_OPTIONS = data.map(m => {
      let code = m.code || m.name.substring(0, 3).toUpperCase();
      code = CODE_FIX[code.toUpperCase()] || code.toUpperCase();
      return { code, full: m.name, desc: m.description || '', image: m.image || '' };
    });
    _medIdMap = {};
    data.forEach(m => {
      const code = m.code || m.name.substring(0, 3).toUpperCase();
      _medIdMap[code] = m._id;
    });
    syncAllMedSelects();
  } catch(e) {
    console.warn('loadMedOptions failed, using fallback');
    MED_OPTIONS = [
      { code: 'AML', full: 'Amlodipine' }, { code: 'ASA', full: 'Aspirin' },
      { code: 'IBU', full: 'Ibuprofen' },  { code: 'LOR', full: 'Loratadine' },
      { code: 'MET', full: 'Metformin' },  { code: 'OME', full: 'Omeprazole' },
      { code: 'PCM', full: 'Paracetamol' },
    ];
    syncAllMedSelects();
  }
}

function getSortedMeds() {
  return [...MED_OPTIONS].sort((a, b) => a.full.localeCompare(b.full));
}

// ─── Rebuild all medicine selects whenever MED_OPTIONS changes ───
function syncAllMedSelects() {
  MED_OPTIONS.sort((a, b) => a.full.localeCompare(b.full));

  // 1. Custom filter dropdown in fbar
  renderMedFilterList('');

  // 2. mm-name datalist ในฟอร์มเพิ่มยาให้คนไข้
  const dl = document.getElementById('medListOptions');
  if (dl) {
    dl.innerHTML = MED_OPTIONS.map(m => `<option value="${m.full}">`).join('');
  }

  // 3. Dashboard medication select
  const dsSels = document.querySelectorAll('.ds-sel');
  dsSels.forEach(sel => {
    const firstOpt = sel.querySelector('option');
    if (firstOpt && firstOpt.textContent === 'Select Medication') {
      sel.innerHTML = '<option>Select Medication</option>' +
        MED_OPTIONS.map(m => `<option value="${m.code}">${m.code} (${m.full})</option>`).join('');
    }
  });
}

const FREQ_SELECT_MAP = {
  'ทุก 4 ชั่วโมง': 6,
  'ทุก 6 ชั่วโมง': 4,
  'ทุก 8 ชั่วโมง': 3,
  'ทุก 12 ชั่วโมง': 2
};

let medRows = [];
let editMedIndex = -1;
let editingPatientHn = null; 

// ══════════════════════════════════
//  MODAL หลัก — CREATE PATIENT
// ══════════════════════════════════

// ── รวมชื่อ + นามสกุล → cp-name hidden field ──
function syncFullName() {
  const fn = (document.getElementById('cp-firstname')?.value || '').trim();
  const ln = (document.getElementById('cp-lastname')?.value || '').trim();
  document.getElementById('cp-name').value = fn && ln ? fn + ' ' + ln : fn || ln;
}

// ── คำนวณอายุจากวันเกิด → cp-age ──
function calcAgeFromDob() {
  const dobEl = document.getElementById('cp-dob');
  const ageEl = document.getElementById('cp-age');
  if (!dobEl || !dobEl.value) { if (ageEl) ageEl.value = ''; return; }
  const today = new Date();
  const dob   = new Date(dobEl.value);
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--;
  if (ageEl) ageEl.value = age >= 0 ? String(age) : '';
}

function openCreateModal() {
  editingPatientHn = null;
  medRows = [];
  editMedIndex = -1;
  window.editingSavedMedId = null; 
  window.editingSavedMedHn = null;
  document.getElementById('modalOverlay').classList.add('show');
  document.getElementById('createForm').reset();
  // reset ฟิลด์ใหม่
  const fnEl = document.getElementById('cp-firstname');
  const lnEl = document.getElementById('cp-lastname');
  const dobEl = document.getElementById('cp-dob');
  if (fnEl) fnEl.value = '';
  if (lnEl) lnEl.value = '';
  if (dobEl) dobEl.value = '';
  document.getElementById('cp-name').value = '';
  document.getElementById('cp-age').value  = '';
  document.getElementById('modalTitle').textContent = 'เพิ่มคนไข้ใหม่';
  const medSec = document.getElementById('medSection');
  if (medSec) medSec.style.display = '';
  renderMedRows();
  const btn = document.getElementById('btnSavePatient');
  if (btn) { btn.disabled = false; btn.textContent = 'บันทึกข้อมูล'; }
  const delBtn = document.getElementById('btnDeletePatient');
  if (delBtn) delBtn.style.display = 'none';
}

function openEditPatient(hn) {
  const p = PATIENTS.find(x => x.id === hn);
  if (!p) return;
  editingPatientHn = hn;
  medRows = [];
  editMedIndex = -1;
  window.editingSavedMedId = null;
  window.editingSavedMedHn = null;
  document.getElementById('modalOverlay').classList.add('show');
  document.getElementById('createForm').reset();
  document.getElementById('modalTitle').textContent = 'แก้ไขข้อมูลคนไข้';

  // แยกชื่อ-นามสกุล
  const nameParts = (p.name || '').trim().split(' ');
  const fn = nameParts[0] || '';
  const ln = nameParts.slice(1).join(' ') || '';
  const fnEl = document.getElementById('cp-firstname');
  const lnEl = document.getElementById('cp-lastname');
  if (fnEl) fnEl.value = fn;
  if (lnEl) lnEl.value = ln;
  document.getElementById('cp-name').value = p.name;

  document.getElementById('cp-pid').value    = p.pid;
  document.getElementById('cp-age').value    = p.age;
  document.getElementById('cp-gender').value = p.gender;
  document.getElementById('cp-blood').value  = p.blood !== '-' ? p.blood : '-';
  document.getElementById('cp-tel').value    = p.tel !== '-' ? p.tel : '';
  document.getElementById('cp-rights').value = p.rights !== '-' ? p.rights : '-';

  // ถ้ามีวันเกิดเก็บไว้ ให้เอาใส่ cp-dob
  const dobEl = document.getElementById('cp-dob');
  if (dobEl) {
    if (p.dob) {
      dobEl.value = p.dob;
    } else {
      // ถ้าไม่มี dob ให้ปล่อยว่าง (อายุยังแสดงค่าเดิม)
      dobEl.value = '';
    }
  }

  const btn = document.getElementById('btnSavePatient');
  if (btn) { btn.disabled = false; btn.textContent = 'อัปเดตข้อมูล'; }
  const medSection = document.getElementById('medSection');
  if (medSection) medSection.style.display = 'none';
  const delBtn = document.getElementById('btnDeletePatient');
  if (delBtn) delBtn.style.display = 'block';
}

function closeCreateModal() {
  document.getElementById('modalOverlay').classList.remove('show');
  const medSec = document.getElementById('medSection');
  if (medSec) medSec.style.display = '';
  const delBtn = document.getElementById('btnDeletePatient');
  if (delBtn) delBtn.style.display = 'none';
  closeMedModal();
}

document.getElementById('modalOverlay').addEventListener('click', function(e) {
  if (e.target === this) closeCreateModal();
});

function renderMedRows() {
  const wrap = document.getElementById('medList');
  if (!medRows.length) {
    wrap.innerHTML = `<div style="text-align:center;padding:14px;color:var(--text-hint);font-size:12px">ยังไม่มียา</div>`;
    return;
  }
  
wrap.innerHTML = medRows.map((m, i) => `
  <div style="display:flex;align-items:center;gap:12px;padding:11px 14px;background:var(--bg);border-radius:var(--rs);border:1px solid var(--border);margin-bottom:6px; cursor:pointer; transition: 0.2s;" onmouseover="this.style.borderColor='var(--primary)'" onmouseout="this.style.borderColor='var(--border)'" onclick="editMedRow(${i})">
    <div style="flex:1;min-width:0">
      <div style="font-size:13px;font-weight:700;color:var(--text);margin-bottom:3px">${m.medicineName}</div>
      <div style="font-size:11px;color:var(--text-muted)">${m.route !== '-' ? m.route : (m.timings.length ? m.timings.join(' · ') : '-')} &nbsp;|&nbsp; ${m.doseAmount} ${m.unit}/ครั้ง &nbsp;|&nbsp; ${m.durationDays ? m.durationDays+' วัน' : 'ต่อเนื่อง'}</div>
    </div>
    <div style="font-size:14px;font-weight:700;color:var(--text);flex-shrink:0;white-space:nowrap">${m.totalQuantity} ${m.unit}</div>
<button type="button" onclick="event.stopPropagation(); delMedRow(${i})" style="width:26px;height:26px;border-radius:6px;border:1.5px solid var(--red);background:var(--red);color:white;cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:13px;flex-shrink:0">✕</button>
  </div>
`).join('');
}

function delMedRow(i) {
  medRows.splice(i, 1);
  renderMedRows();
}

function makeInitials(name) {
  const parts = name.trim().split(' ');
  if (parts.length >= 2) return parts[0].charAt(0) + parts[1].charAt(0);
  return parts[0].charAt(0);
}

function nextHN() {
  if (!PATIENTS.length) return 'HN: 0001';
  const nums = PATIENTS.map(p => {
    const n = parseInt(p.id.replace('HN: ', ''));
    return isNaN(n) ? 0 : n;
  });
  return `HN: ${String(Math.max(...nums) + 1).padStart(4, '0')}`;
}

async function savePatient() {
  const firstname = (document.getElementById('cp-firstname')?.value || '').trim();
  const lastname  = (document.getElementById('cp-lastname')?.value || '').trim();
  const name   = firstname && lastname ? firstname + ' ' + lastname : firstname || lastname;
  const pid    = document.getElementById('cp-pid').value.trim();
  const dob    = document.getElementById('cp-dob')?.value || '';
  const age    = document.getElementById('cp-age').value;
  const gender = document.getElementById('cp-gender').value;
  const blood  = document.getElementById('cp-blood').value;
  const tel    = document.getElementById('cp-tel').value.trim();
  const rights = document.getElementById('cp-rights').value;

  if (!firstname || !lastname) { showToast('กรุณากรอกชื่อและนามสกุล', 'error'); return; }
  if (!pid || !age || !gender) { showToast('กรุณากรอกข้อมูลที่จำเป็นให้ครบ', 'error'); return; }
  if (pid.length !== 13) { showToast('เลขบัตรประชาชนต้องมี 13 หลัก', 'error'); return; }

  const btn = document.getElementById('btnSavePatient');
  btn.disabled = true; btn.textContent = editingPatientHn ? 'กำลังอัปเดต...' : 'กำลังบันทึก...';

  // ── MODE: UPDATE ──
  if (editingPatientHn) {
    const hn = editingPatientHn;
    try {
      const res = await fetch(`/api/patients/${encodeURIComponent(hn)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, pid, initials: makeInitials(name), age: parseInt(age), gender, blood: blood||'-', tel: tel||'-', rights: rights||'-', dob: dob||'' })
      });
      if (!res.ok) throw new Error('อัปเดตไม่สำเร็จ');
      
      const idx = PATIENTS.findIndex(p => p.id === hn);
      if (idx >= 0) Object.assign(PATIENTS[idx], { name, pid, init: makeInitials(name), age: parseInt(age), gender, blood: blood||'-', tel: tel||'-', rights: rights||'-', dob: dob||'' });
      fpList = [...PATIENTS];
      
      applyF(true);
      closeCreateModal();
      showToast(`อัปเดตข้อมูล ${name} แล้ว`, 'success');
      setTimeout(async () => { await loadPatients(true); if(curPt) await openPanel(curPt.id); renderDash(); }, 500);
    } catch (err) {
      showToast('อัปเดตไม่สำเร็จ: ' + err.message, 'error');
      btn.disabled = false; btn.textContent = 'อัปเดตข้อมูล';
    }
    return;
  }

  const hn = nextHN();
  const meds = medRows.map(m => ({
    code: m.medicineCode,
    full: m.medicineName,
    qty:  m.totalQuantity,
    dose: m.doseAmount
  }));

  const newPatient = { hn, pid, name, initials: makeInitials(name), age: parseInt(age), gender, blood: blood||'-', tel: tel||'-', rights: rights||'-', dob: dob||'', meds };

  try {
    const res = await fetch('/api/patients', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(newPatient) });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || 'เกิดข้อผิดพลาดในการบันทึกคนไข้');
    }

    if (medRows.length > 0) {
      const medDocs = medRows.map(m => ({
        patientHn:    hn,
        medicineName: m.medicineName,
        medicineCode: m.medicineCode,
        receivedDate: m.receivedDate,
        usageType:    m.usageType,
        durationDays: m.durationDays,
        route:        m.route,     
        doseAmount:   m.doseAmount,
        unit:         m.unit,
        timings:      m.timings,
        freqPerDay:   m.freqPerDay,
        totalQuantity:m.totalQuantity
      }));
      await fetch('/api/medicines', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(medDocs) });
    }

    PATIENTS.push({ id: hn, pid, name, init: makeInitials(name), age: parseInt(age), gender, blood: blood||'-', tel: tel||'-', rights: rights||'-', dob: dob||'', meds: medRows.map(m=>({...m})), lastTs: null });
    closeCreateModal();
    showToast(`บันทึกข้อมูล ${name} เรียบร้อยแล้ว`, 'success');
    setTimeout(async () => { await loadPatients(true); if(curPt) await openPanel(curPt.id); renderDash(); }, 500);
  } catch (err) {
    showToast('บันทึกไม่สำเร็จ: ' + err.message, 'error');
    btn.disabled = false; btn.textContent = 'บันทึกข้อมูล';
  }
}

// ══════════════════════════════════
//  MODAL หน้า 2 — ADD/EDIT MEDICINE
// ══════════════════════════════════

function openMedModal() {
  editMedIndex = -1; 
  window.editingSavedMedId = null; 
  window.editingSavedMedHn = null;

  document.getElementById('btnSaveMed').textContent = '+ เพิ่มลงรายการ';
  const qrBtnOpen = document.getElementById('btnPrintQR');
  if (qrBtnOpen) qrBtnOpen.style.display = 'none';

  document.getElementById('medModalOverlay').classList.add('show');
  document.getElementById('mm-name').value = '';
  document.getElementById('mm-date').value = new Date().toISOString().split('T')[0];
  document.getElementById('mm-usage-type').value = 'ชั่วคราว';
  document.getElementById('mm-days').value = '';
  document.getElementById('mm-days').disabled = false;
  document.getElementById('mm-dose-mg').value = '';
  document.getElementById('mm-dose').value = '';
  document.getElementById('mm-unit').value = 'เม็ด';
  document.getElementById('mm-freq').value = '';
  document.querySelectorAll('input[name="mm-timing"]').forEach(cb => cb.checked = false);
  calcMedTotal();
}

function editMedRow(index) {
  editMedIndex = index;
  window.editingSavedMedId = null; 
  const m = medRows[index];

  document.getElementById('medModalOverlay').classList.add('show');
  
  document.getElementById('mm-name').value = m.baseName || m.medicineName.split(' ')[0];
  document.getElementById('mm-date').value = m.receivedDate;
  document.getElementById('mm-usage-type').value = m.usageType;
  document.getElementById('mm-days').value = m.durationDays || '';
  document.getElementById('mm-dose-mg').value = m.doseMg || '';
  document.getElementById('mm-dose').value = m.doseAmount;
  document.getElementById('mm-unit').value = m.unit;
  document.getElementById('mm-freq').value = m.freqVal || '';

  const routes = m.route !== '-' ? m.route.split(', ') : [];
  document.querySelectorAll('input[name="mm-timing"]').forEach(cb => {
    cb.checked = routes.includes(cb.value);
  });

  document.getElementById('btnSaveMed').textContent = 'อัปเดตข้อมูล';
  calcMedTotal();
}

function closeMedModal() {
  document.getElementById('medModalOverlay').classList.remove('show');
  editMedIndex = -1;
  window.editingSavedMedId = null;
  window.editingSavedMedHn = null;
  document.getElementById('btnSaveMed').textContent = '+ เพิ่มลงรายการ';
  const delMedBtn = document.getElementById('btnDeleteMed');
  if (delMedBtn) delMedBtn.style.display = 'none';
}

function backFromMedModal() {
  closeMedModal();
}

function cancelMedForm() {
  document.getElementById('mm-name').value = '';
  document.getElementById('mm-date').value = new Date().toISOString().split('T')[0];
  document.getElementById('mm-usage-type').value = 'ชั่วคราว';
  document.getElementById('mm-days').value = '';
  document.getElementById('mm-days').disabled = false;
  document.getElementById('mm-dose-mg').value = '';
  document.getElementById('mm-dose').value = '';
  document.getElementById('mm-unit').value = 'เม็ด';
  document.getElementById('mm-freq').value = '';
  document.querySelectorAll('input[name="mm-timing"]').forEach(cb => cb.checked = false);
  
  editMedIndex = -1;
  window.editingSavedMedId = null;
  window.editingSavedMedHn = null;
  document.getElementById('btnSaveMed').textContent = '+ เพิ่มลงรายการ';
  calcMedTotal();
}

document.getElementById('medModalOverlay').addEventListener('click', function(e) {
  // ปิดเฉพาะเมื่อกดปุ่ม ปิด หรือ กากบาท เท่านั้น — ไม่ปิดเมื่อคลิก backdrop
});

function calcMedTotal() {
  const daysField = document.getElementById('mm-days');
  const doseAmt   = parseInt(document.getElementById('mm-dose').value) || 0;
  const unit      = document.getElementById('mm-unit').value;
  const freqValue = document.getElementById('mm-freq').value;
  const checkedTimings = [...document.querySelectorAll('input[name="mm-timing"]:checked')];

  daysField.disabled = false;
  const days = parseInt(daysField.value) || 0;
  
  let timesPerDay = 1;
  if (checkedTimings.length > 0) {
    timesPerDay = checkedTimings.length; 
  } else if (freqValue) {
    timesPerDay = FREQ_SELECT_MAP[freqValue] || 1; 
  }

  const total = timesPerDay * doseAmt * days;
  document.getElementById('mm-total-qty').textContent = total;
  document.getElementById('mm-total-unit').textContent = unit;
}

function addMedicineToList() {
  const medName   = document.getElementById('mm-name').value.trim();
  const medDate   = document.getElementById('mm-date').value;
  const usageType = document.getElementById('mm-usage-type').value;
  const days      = document.getElementById('mm-days').value;
  const doseMg    = document.getElementById('mm-dose-mg').value.trim();
  const doseAmt   = parseInt(document.getElementById('mm-dose').value) || 0;
  const unit      = document.getElementById('mm-unit').value;
  const freqVal   = document.getElementById('mm-freq').value;
  const checkedTimings = [...document.querySelectorAll('input[name="mm-timing"]:checked')];

  if (!medName) { showToast('กรุณาระบุชื่อยา', 'error'); return; }
  if (!medDate) { showToast('กรุณาระบุวันที่รับยา', 'error'); return; }
  if (usageType === 'ชั่วคราว' && !days) { showToast('กรุณาระบุจำนวนวันที่ใช้', 'error'); return; }
  if (doseAmt === 0) { showToast('กรุณาระบุจำนวน', 'error'); return; }
  if (!freqVal) { showToast('กรุณาระบุความถี่', 'error'); return; }

  const timingList  = checkedTimings.map(cb => cb.value);
  const daysNum     = parseInt(days) || 0;
  
  let timesPerDay = 1;
  if (timingList.length > 0) {
    timesPerDay = timingList.length;
  } else if (freqVal) {
    timesPerDay = FREQ_SELECT_MAP[freqVal] || 1;
  }
  
  const totalQty    = timesPerDay * doseAmt * daysNum;
  const fullMedName = doseMg ? `${medName} ${doseMg}` : medName;
  const matchedOpt  = MED_OPTIONS.find(o => medName.toLowerCase().includes(o.full.toLowerCase()) || medName.toUpperCase().includes(o.code));
  const medCode     = matchedOpt ? matchedOpt.code : medName.substring(0, 3).toUpperCase();

  const routeStr = timingList.length > 0 ? timingList.join(', ') : '-';
  const freqPerDayVal = FREQ_SELECT_MAP[freqVal] || 0;

  const finalTimings = freqVal ? [freqVal] : [];

  const newMedData = {
    patientHn:       window.editingSavedMedHn || null, 
    medicineName:    fullMedName,
    baseName:        medName, 
    doseMg:          doseMg,  
    freqVal:         freqVal, 
    medicineCode:    medCode,
    receivedDate:    medDate,
    usageType,
    durationDays:    daysNum,
    route:           routeStr,
    doseAmount:      doseAmt,
    unit,
    timings:         finalTimings, 
    freqPerDay:      freqPerDayVal,
    totalQuantity:   totalQty,
    initialQuantity: totalQty
  };

  if (window.editingSavedMedId) {
    const btn = document.getElementById('btnSaveMed');
    btn.disabled = true;
    btn.textContent = 'กำลังอัปเดต...';
    
    const targetHn = window.editingSavedMedHn;

    fetch('/api/medicines/' + window.editingSavedMedId, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newMedData)
    })
    .then(async res => {
       const contentType = res.headers.get("content-type");
       if (!contentType || !contentType.includes("application/json")) {
          throw new Error("เซิร์ฟเวอร์ไม่ได้ตอบกลับเป็น JSON");
       }
       if (!res.ok) {
          const errData = await res.json();
          throw new Error(errData.error || 'ไม่สามารถอัปเดตข้อมูลได้');
       }
       return res.json();
    })
    .then(async () => {
       showToast('อัปเดตรายการยาในระบบแล้ว', 'success');
       closeMedModal();
       btn.disabled = false;
       window.editingSavedMedId = null;
       window.editingSavedMedHn = null;
       setTimeout(async () => { await loadPatients(true); if(curPt) await openPanel(curPt.id); renderDash(); }, 500);
    })
    .catch(err => {
       showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
       btn.disabled = false;
       btn.textContent = 'อัปเดตข้อมูล';
    });
    return; 
  }

  // ── กรณีเพิ่มยาให้คนไข้ที่มีอยู่แล้ว (เปิดจาก panel) ──
  if (window.editingSavedMedHn && !window.editingSavedMedId && !editingPatientHn) {
    const targetHn = window.editingSavedMedHn;
    const btn = document.getElementById('btnSaveMed');
    btn.disabled = true;
    btn.textContent = 'กำลังบันทึก...';

    fetch('/api/medicines', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ ...newMedData, patientHn: targetHn }])
    })
    .then(async res => {
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'บันทึกไม่สำเร็จ');
      }
      return res.json();
    })
    .then(async () => {
      showToast('เพิ่มรายการยาเรียบร้อยแล้ว', 'success');
      closeMedModal();
      btn.disabled = false;
      window.editingSavedMedHn = null;
      setTimeout(async () => { await loadPatients(true); if(curPt) await openPanel(curPt.id); renderDash(); }, 500);
    })
    .catch(err => {
      showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
      btn.disabled = false;
      btn.textContent = '+ เพิ่มลงรายการ';
    });
    return;
  }

  if (editMedIndex >= 0) {
    medRows[editMedIndex] = newMedData;
    showToast('อัปเดตรายการยาแล้ว', 'success');
  } else {
    medRows.push(newMedData);
    showToast('เพิ่มรายการยาแล้ว', 'success');
  }

  editMedIndex = -1;
  document.getElementById('btnSaveMed').textContent = '+ เพิ่มลงรายการ';
  renderMedRows();
  closeMedModal();
}

function showToast(msg, type = 'success') {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = `toast ${type} show`;
  setTimeout(() => t.classList.remove('show'), 3500);
}

// ══════════════════════════════════
//  DELETE FUNCTIONS (Custom Confirm)
// ══════════════════════════════════

// ฟังก์ชันสร้างหน้าต่างยืนยันการลบแบบสวยงาม
function showCustomConfirm(titleText, subText) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('confirmModalOverlay');
    const title = document.getElementById('confirmTitle');
    const sub = document.getElementById('confirmSub');
    const btnOk = document.getElementById('btnConfirmOk');
    const btnCancel = document.getElementById('btnConfirmCancel');

    if (titleText) title.textContent = titleText;
    if (subText) sub.textContent = subText;

    overlay.classList.add('show');

    // เมื่อกดปุ่มใดปุ่มหนึ่ง ให้เคลียร์ event และตอบกลับไปหาฟังก์ชันหลัก
    const cleanup = () => {
      overlay.classList.remove('show');
      btnOk.onclick = null;
      btnCancel.onclick = null;
    };

    btnOk.onclick = () => { cleanup(); resolve(true); };
    btnCancel.onclick = () => { cleanup(); resolve(false); };
  });
}

// ลบข้อมูลคนไข้
async function deletePatient() {
  const hn = editingPatientHn;
  if (!hn) return;
  
  const isConfirmed = await showCustomConfirm('คุณต้องการลบข้อมูลคนไข้?', 'ข้อมูลคนไข้และยาทั้งหมดจะไม่สามารถกู้คืนได้');
  if (!isConfirmed) return; // ถ้ายกเลิก ก็จะหยุดการทำงานตรงนี้ และกลับสู่หน้าจอปกติ

  try {
    await fetch('/api/medicines/' + encodeURIComponent(hn), { method: 'DELETE' });
    await fetch('/api/scans?patientId=' + encodeURIComponent(hn), { method: 'DELETE' });
    await fetch('/api/symptoms?patientId=' + encodeURIComponent(hn), { method: 'DELETE' });
    const res = await fetch('/api/patients/' + encodeURIComponent(hn), { method: 'DELETE' });
    if (!res.ok) throw new Error('ลบไม่สำเร็จ');

    // ล้าง scanLog และ symptomLog ใน memory ทิ้งทันที ไม่รอ reload
    if (typeof scanLog !== 'undefined') scanLog = scanLog.filter(s => s.pid !== hn);
    if (typeof symptomLog !== 'undefined') symptomLog = symptomLog.filter(s => s.pid !== hn);

    closeCreateModal();
    closePanel();
    showToast('ลบข้อมูลผู้ป่วยแล้ว', 'success');
    setTimeout(async () => { await loadPatients(true); renderDash(); }, 500);
  } catch (err) { 
    showToast('เกิดข้อผิดพลาด: ' + err.message, 'error'); 
  }
}

// ลบรายการยา
async function deleteSavedMed() {
  const id = window.editingSavedMedId;
  const hn = window.editingSavedMedHn;
  if (!id) return;
  
  const isConfirmed = await showCustomConfirm('คุณต้องการจะลบรายการยานี้?', 'ข้อมูลที่ถูกลบจะไม่สามารถกู้คืนได้');
  if (!isConfirmed) return; 

  try {
    const res = await fetch('/api/medicines/detail/' + id, { method: 'DELETE' });
    if (!res.ok) throw new Error('ลบไม่สำเร็จ');
    
    closeMedModal();
    showToast('ลบรายการยาแล้ว', 'success');
    setTimeout(async () => { await loadPatients(true); if(curPt) await openPanel(curPt.id); renderDash(); }, 500);
  } catch (err) { 
    showToast('เกิดข้อผิดพลาด: ' + err.message, 'error'); 
  }
}
// ══════════════════════════════════
//  GLOBAL ADD MEDICINE MODAL
// ══════════════════════════════════

function openAddMedicineGlobal() {
  document.getElementById('gm-code').value = '';
  document.getElementById('gm-full').value = '';
  document.getElementById('gm-desc').value = '';
  clearGmImage();
  const s = document.getElementById('gm-search');
  if (s) s.value = '';
  renderGmMedList('');
  document.getElementById('addMedGlobalOverlay').classList.add('show');
}

// ── รูปภาพยา helpers ──
function previewGmImage(input) {
  const file = input.files[0];
  if (!file) return;
  const MAX_SIZE = 800; // px
  const reader = new FileReader();
  reader.onload = function(e) {
    const img = new Image();
    img.onload = function() {
      // resize ถ้าใหญ่เกิน
      let w = img.width, h = img.height;
      if (w > MAX_SIZE || h > MAX_SIZE) {
        const ratio = Math.min(MAX_SIZE / w, MAX_SIZE / h);
        w = Math.round(w * ratio); h = Math.round(h * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      window._gmCurrentImage = dataUrl;
      // แสดง preview
      const preview = document.getElementById('gm-img-preview');
      const placeholder = document.getElementById('gm-img-placeholder');
      const clearBtn = document.getElementById('gm-img-clear');
      if (preview) { preview.src = dataUrl; preview.style.display = 'block'; }
      if (placeholder) placeholder.style.display = 'none';
      if (clearBtn) clearBtn.style.display = 'block';
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function clearGmImage() {
  window._gmCurrentImage = '';
  const preview = document.getElementById('gm-img-preview');
  const placeholder = document.getElementById('gm-img-placeholder');
  const clearBtn = document.getElementById('gm-img-clear');
  const input = document.getElementById('gm-img-input');
  if (preview) { preview.src = ''; preview.style.display = 'none'; }
  if (placeholder) placeholder.style.display = 'flex';
  if (clearBtn) clearBtn.style.display = 'none';
  if (input) input.value = '';
}

function closeAddMedicineGlobal() {
  _gmDraft = [];
  _gmDeleteDraft = [];
  const saveBtn = document.getElementById('btnSaveGlobalMeds');
  if (saveBtn) saveBtn.style.display = 'none';
  document.getElementById('addMedGlobalOverlay').classList.remove('show');
}

document.getElementById('addMedGlobalOverlay').addEventListener('click', function(e) {
  if (e.target === this) closeAddMedicineGlobal();
});

function renderGmMedList(query) {
  const wrap = document.getElementById('gm-med-list');
  const countEl = document.getElementById('gm-count');
  const q = (query || '').toLowerCase().trim();

  // รวม MED_OPTIONS + draft เพิ่ม + draft ลบ (แสดงสีแดง)
  const draftItems    = (_gmDraft || []).map(d => ({ code: d.code, full: d.full, desc: d.desc, _draft: true }));
  const deleteDraftCodes = new Set((_gmDeleteDraft || []).map(d => d.code));

  const combined = [
    ...MED_OPTIONS.map(m => ({ ...m, _pendingDelete: deleteDraftCodes.has(m.code) })),
    ...draftItems
  ].sort((a, b) => a.full.localeCompare(b.full));

  const filtered = q
    ? combined.filter(m => m.full.toLowerCase().includes(q) || m.code.toLowerCase().includes(q))
    : combined;

  if (countEl) countEl.textContent = `${filtered.length} รายการ`;

  if (!filtered.length) {
    wrap.innerHTML = `<div style="text-align:center;padding:20px;color:var(--text-hint);font-size:13px;">${q ? 'ไม่พบยาที่ค้นหา' : 'ยังไม่มียาในระบบ'}</div>`;
    return;
  }

  wrap.innerHTML = filtered.map((m) => {
    const cls = typeof medCls === 'function' ? medCls(m.code) : 'mc6';
    const _CODE_FIX2 = { ASP:'ASA', PAR:'PCM', PARA:'PCM', CET:'CTZ', DIC:'DCL', DICL:'DCL' };
    const displayCode = _CODE_FIX2[m.code] || m.code;
    const isDraft        = m._draft === true;
    const isPendingDel   = m._pendingDelete === true;

    let rowBg, rowBorder, hoverBorder, hoverBg, badge, actionBtn;

    if (isPendingDel) {
      rowBg       = '#FEF2F2';
      rowBorder   = '1.5px dashed #FCA5A5';
      hoverBorder = '#EF4444';
      hoverBg     = '#FEE2E2';
      badge = `<span style="font-size:10px;font-weight:700;color:#991B1B;background:#FEE2E2;border:1px solid #FCA5A5;padding:2px 7px;border-radius:20px;flex-shrink:0;">รอลบ</span>`;
      actionBtn = `<button onclick="cancelDeleteDraft('${m.code}')"
        style="width:28px;height:28px;border:1.5px solid #6B7280;background:white;border-radius:7px;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:all .13s;font-size:14px;color:#6B7280;"
        onmouseover="this.style.background='#F3F4F6'"
        onmouseout="this.style.background='white'"
        title="ยกเลิกการลบ">↩</button>`;
    } else if (isDraft) {
      rowBg       = '#FFFBEB';
      rowBorder   = '1.5px dashed #FCD34D';
      hoverBorder = 'var(--primary)';
      hoverBg     = '#F8FCFF';
      badge = `<span style="font-size:10px;font-weight:700;color:#B45309;background:#FDE68A;padding:2px 7px;border-radius:20px;flex-shrink:0;">รอบันทึก</span>`;
      actionBtn = `<button onclick="removeMedicineDraft('${m.code}')"
        style="width:28px;height:28px;border:none;background:#EF4444;border-radius:7px;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:all .13s;font-size:13px;color:white;font-weight:700;"
        onmouseover="this.style.background='#DC2626'"
        onmouseout="this.style.background='#EF4444'"
        title="ลบยานี้">✕</button>`;
    } else {
      rowBg       = 'white';
      rowBorder   = '1.5px solid var(--border)';
      hoverBorder = 'var(--primary)';
      hoverBg     = '#F8FCFF';
      badge = '';
      actionBtn = `<button onclick="deleteGlobalMed('${m.code}')"
        style="width:28px;height:28px;border:none;background:#EF4444;border-radius:7px;cursor:pointer;display:flex;align-items:center;justify-content:center;flex-shrink:0;transition:all .13s;font-size:13px;color:white;font-weight:700;"
        onmouseover="this.style.background='#DC2626'"
        onmouseout="this.style.background='#EF4444'"
        title="ลบยานี้">✕</button>`;
    }

    return `
    <div class="gm-med-row" style="display:flex;align-items:center;gap:12px;padding:10px 14px;background:${rowBg};border:${rowBorder};border-radius:10px;transition:all .15s;"
         onmouseover="this.style.borderColor='${hoverBorder}';this.style.background='${hoverBg}'"
         onmouseout="this.style.borderColor='${isPendingDel?'#FCA5A5':isDraft?'#FCD34D':'var(--border)'}';this.style.background='${rowBg}'">
      <div style="width:36px;height:36px;min-width:36px;border-radius:9px;flex-shrink:0;overflow:hidden;display:flex;align-items:center;justify-content:center;${isPendingDel?'opacity:0.45;':''}">
        <div class="mtag ${cls}" style="width:36px;height:36px;min-width:36px;font-size:10px;border-radius:9px;pointer-events:none;box-shadow:none;">${displayCode}</div>
      </div>
      <div style="flex:1;min-width:0;${isPendingDel?'opacity:0.5;text-decoration:line-through;':''}">
        <span style="font-size:13px;font-weight:500;color:var(--text);display:block;">${m.full}</span>
        ${m.desc ? `<span style="font-size:11px;color:var(--text-muted);display:block;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${m.desc}</span>` : ''}
      </div>
      ${badge}
      ${actionBtn}
    </div>`;
  }).join('');
}


// ══════════════════════════════════
//  DRAFT MODE — จัดการยาในระบบ
// ══════════════════════════════════
let _gmDraft = [];       // { code, full, desc } รายการยาที่รอเพิ่ม
let _gmDeleteDraft = []; // { code, full, id }   รายการยาที่รอลบ


async function removeMedicineDraft(code) {
  const draft = _gmDraft.find(d => d.code === code);
  const medName = draft ? draft.full : code;

  const isConfirmed = await showCustomConfirm(`ต้องการที่จะลบ ${medName}`, `ข้อมูลจะถูกลบออกจากระบบ ข้อมูลที่ถูกลบจะไม่สามารถกู้คืนได้`);
  if (!isConfirmed) return;

  _gmDraft = _gmDraft.filter(d => d.code !== code);
  _syncSaveBtn();
  renderGmMedList(document.getElementById('gm-search')?.value || '');
}
function _syncSaveBtn() {
  const saveBtn = document.getElementById('btnSaveGlobalMeds');
  if (!saveBtn) return;
  saveBtn.style.display = (_gmDraft.length > 0 || _gmDeleteDraft.length > 0) ? 'block' : 'none';
}

function addMedicineToDraft() {
  const code = document.getElementById('gm-code').value.trim().toUpperCase();
  const full  = document.getElementById('gm-full').value.trim();
  const desc  = document.getElementById('gm-desc').value.trim();
  if (!code || code.length < 3) { showToast('กรุณากรอกรหัสยาอย่างน้อย 3 ตัวอักษร', 'error'); return; }
  if (!full) { showToast('กรุณากรอกชื่อยา', 'error'); return; }
  if (!desc) { showToast('กรุณากรอกคำอธิบายยา', 'error'); return; }
  if (!window._gmCurrentImage) { showToast('กรุณาเพิ่มรูปภาพยา', 'error'); return; }

  // ห้ามซ้ำกับของใน MED_OPTIONS และ draft
  const allCodes = [...MED_OPTIONS.map(m => m.code), ..._gmDraft.map(d => d.code)];
  if (allCodes.includes(code)) { showToast(`รหัสยา ${code} มีอยู่แล้วในระบบ`, 'error'); return; }

  const image = window._gmCurrentImage || '';
  _gmDraft.push({ code, full, desc, image });
  document.getElementById('gm-code').value = '';
  document.getElementById('gm-full').value = '';
  document.getElementById('gm-desc').value = '';
  clearGmImage();

  // แสดงปุ่มบันทึก
  _syncSaveBtn();

  renderGmMedList(document.getElementById('gm-search')?.value || '');
  showToast(`เพิ่ม ${code} (${full}) แล้ว — กด "บันทึกข้อมูล" เพื่อยืนยัน`, 'success');
}

async function commitGlobalMedicines() {
  if (!_gmDraft.length && !_gmDeleteDraft.length) return;
  const btn = document.getElementById('btnSaveGlobalMeds');
  if (btn) { btn.disabled = true; btn.textContent = 'กำลังบันทึก...'; }

  let saved = 0, deleted = 0, failed = 0;

  // ── เพิ่มยาใหม่ ──
  for (const item of _gmDraft) {
    try {
      const res = await fetch('/api/medications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: item.code, name: item.full, description: item.desc || '', image: item.image || '' })
      });
      if (res.ok) saved++;
      else failed++;
    } catch(e) { failed++; }
  }

  // ── ลบยา + cascade ลบข้อมูลยาของคนไข้ทุกคน ──
  for (const item of _gmDeleteDraft) {
    try {
      // 1. ลบยาทั้งหมดของคนไข้ที่ใช้ยาตัวนี้ (medicines collection)
      await fetch(`/api/medicines/by-code/${encodeURIComponent(item.code)}`, { method: 'DELETE' });
      // 2. ลบยาออกจาก medications collection
      const res = await fetch('/api/medications/' + item.id, { method: 'DELETE' });
      if (res.ok) deleted++;
      else failed++;
    } catch(e) { failed++; }
  }

  _gmDraft = [];
  _gmDeleteDraft = [];
  if (btn) { btn.disabled = false; btn.style.display = 'none'; btn.textContent = 'บันทึกข้อมูล'; }
  await loadMedOptions();
  renderGmMedList('');
  // reload patient data เพื่ออัปเดตข้อมูลยาในหน้า patient list
  if (typeof loadPatients === 'function') {
    setTimeout(async () => { await loadPatients(true); if(typeof curPt !== 'undefined' && curPt) await openPanel(curPt.id); if(typeof renderDash === 'function') renderDash(); }, 300);
  }

  if (failed === 0) {
    const parts = [];
    if (saved) parts.push(`เพิ่มยา ${saved} รายการ`);
    if (deleted) parts.push(`ลบยา ${deleted} รายการ`);
    showToast(parts.join(', ') + ' เรียบร้อย', 'success');
  } else {
    showToast(`สำเร็จบางส่วน, ล้มเหลว ${failed} รายการ`, 'error');
  }
}

async function saveGlobalMedicine() {
  const code = document.getElementById('gm-code').value.trim().toUpperCase();
  const full  = document.getElementById('gm-full').value.trim();
  if (!code || code.length < 3) { showToast('กรุณากรอกรหัสยาอย่างน้อย 3 ตัวอักษร', 'error'); return; }
  if (!full) { showToast('กรุณากรอกชื่อยา', 'error'); return; }

  const btn = document.querySelector('#addMedGlobalOverlay .btn-save');
  btn.disabled = true; btn.textContent = 'กำลังบันทึก...';

  try {
    const res = await fetch('/api/medications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, name: full })
    });
    const data = await res.json();
    if (!res.ok) { showToast(data.error || 'เพิ่มยาไม่สำเร็จ', 'error'); return; }

    document.getElementById('gm-code').value = '';
    document.getElementById('gm-full').value = '';
    await loadMedOptions();
    renderGmMedList("");
    showToast(`เพิ่มยา ${code} (${full}) แล้ว`, 'success');
  } catch(e) {
    showToast('เกิดข้อผิดพลาด: ' + e.message, 'error');
  } finally {
    btn.disabled = false; btn.textContent = '+ เพิ่มยา';
  }
}

// ══════════════════════════════════
//  CUSTOM MED FILTER DROPDOWN
// ══════════════════════════════════

async function deleteGlobalMed(code) {
  const med = MED_OPTIONS.find(m => m.code === code);
  const medName = med ? med.full : code;
  const id = _medIdMap[code];
  if (!id) { showToast('ไม่พบ ID ของยา', 'error'); return; }

  const isConfirmed = await showCustomConfirm(`ต้องการที่จะลบ ${medName}`, `ข้อมูลจะถูกลบออกจากระบบ ข้อมูลที่ถูกลบจะไม่สามารถกู้คืนได้`);
  if (!isConfirmed) return;

  // เพิ่มเข้า draft ลบ (ยังไม่ลบจริง)
  if (!_gmDeleteDraft.find(d => d.code === code)) {
    _gmDeleteDraft.push({ code, full: medName, id });
  }
  _syncSaveBtn();
  renderGmMedList(document.getElementById('gm-search')?.value || '');
  showToast(`${medName} รอการลบ — กด "บันทึกข้อมูล" เพื่อยืนยัน`, 'error');
}

function cancelDeleteDraft(code) {
  _gmDeleteDraft = _gmDeleteDraft.filter(d => d.code !== code);
  _syncSaveBtn();
  renderGmMedList(document.getElementById('gm-search')?.value || '');
}

let _selectedMedFilter = '';

function renderMedFilterList(query) {
  const list = document.getElementById('medFilterList');
  if (!list) return;
  const q = (query || '').toLowerCase();
  const sorted = [...MED_OPTIONS].sort((a, b) => a.full.localeCompare(b.full));
  const filtered = q
    ? sorted.filter(m => m.full.toLowerCase().includes(q) || m.code.toLowerCase().includes(q))
    : sorted;

  if (!filtered.length) {
    list.innerHTML = '<div class="med-filter-empty">ไม่พบยาที่ค้นหา</div>';
    return;
  }

  const _CF3 = { ASP:'ASA', PAR:'PCM', PARA:'PCM', CET:'CTZ', DIC:'DCL', DICL:'DCL' };
  list.innerHTML = filtered.map(m => {
    const dcode = _CF3[m.code] || m.code;
    return `<div class="med-filter-item ${_selectedMedFilter === m.code || _selectedMedFilter === dcode ? 'selected' : ''}"
         onclick="selectMedFilter('${m.code}', '${m.full}')">
      <span>${dcode} (${m.full})</span>
    </div>`;
  }).join('') + `<div class="med-filter-clear" onclick="selectMedFilter('','')">ล้างการเลือก</div>`;
}

function filterMedOptions(val) {
  renderMedFilterList(val);
}

function toggleMedFilter() {
  const dd = document.getElementById('medFilterDd');
  const trigger = document.getElementById('medFilterTrigger');
  const isOpen = dd.classList.contains('show');
  if (isOpen) {
    dd.classList.remove('show');
    trigger.classList.remove('active');
  } else {
    dd.classList.add('show');
    trigger.classList.add('active');
    renderMedFilterList('');
    document.getElementById('medFilterSearch').value = '';
    setTimeout(() => document.getElementById('medFilterSearch').focus(), 50);
  }
}

function selectMedFilter(code, full) {
  _selectedMedFilter = code;
  const label = document.getElementById('medFilterLabel');
  label.textContent = code ? `${code} (${full})` : 'Select Medicine';
  label.style.color = code ? 'var(--text)' : '';
  document.getElementById('medFilterDd').classList.remove('show');
  document.getElementById('medFilterTrigger').classList.remove('active');
  // trigger filter
  if (typeof applyF === 'function') {
    // patch fMed-like behavior: we store in a hidden way
    // ส่ง full name ไปด้วยเพื่อ fuzzy match ใน applyF
    const _CF4 = { ASP:'ASA', PAR:'PCM', PARA:'PCM', CET:'CTZ', DIC:'DCL', DICL:'DCL', DCF:'DCL' };
    window._fMedVal = _CF4[code] || code;
    window._fMedFull = full; // ชื่อยาเต็ม เช่น "Cetirizine", "Diclofenac"
    applyF();
  }
}

// Close dropdown when clicking outside
document.addEventListener('click', function(e) {
  const wrap = document.getElementById('medFilterWrap');
  if (wrap && !wrap.contains(e.target)) {
    document.getElementById('medFilterDd').classList.remove('show');
    document.getElementById('medFilterTrigger').classList.remove('active');
  }
});

// ── init on load ──
window.addEventListener('DOMContentLoaded', async function() {
  // migrate ยาเก่าที่ไม่มี code field ให้อัตโนมัติ
  await fetch('/api/medications/migrate', { method: 'POST' }).catch(() => {});
  loadMedOptions();
});