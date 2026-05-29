import React, { useState, useEffect, useRef, useCallback } from 'react';
import axios from 'axios';
import { usePatient } from './hooks/usePatient';
import { requestPermission, scheduleMedNotifications, cancelAllNotifications } from './hooks/useNotifications';
import {
  Home, MessageCircle, Bell, Pill, PillBottle, CalendarClock, Calendar, ClipboardList,
  ChevronLeft, QrCode, ScanLine, AlertCircle, CheckCircle2,
  LogOut, Eye, EyeOff, UserPlus, Lock, IdCard, Heart, User, ClipboardX, CalendarX
} from 'lucide-react';
import { BarcodeScanner } from '@capacitor-mlkit/barcode-scanning';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import Img from './asset/doctor.png';
import FollowImg from './asset/follow.webp';
import HistoryImg from './asset/history.webp';


const API = 'https://coauthor-grudging-console.ngrok-free.dev/api';
const getToken   = () => localStorage.getItem('mh_token');
const saveToken  = (t) => localStorage.setItem('mh_token', t);
const clearToken = () => localStorage.removeItem('mh_token');

const medicineImages = {
  'PCM': '/medicines/paracetamol.jpg',
  'OME': '/medicines/omeprazole.jpg',
  'IBU': '/medicines/ibuprofen.jpg',
  'ASA': '/medicines/aspirin.jpg',
  'LOR': '/medicines/loratadine.jpg',
  'MET': '/medicines/metformin.jpg',
  'AML': '/medicines/amlodipine.jpg',
};

// ── helpers สำหรับ slotKey ──
const slotKeyMap = [
  { key: 'ก่อนนอน', match: 'ก่อนนอน' },
  { key: 'เย็น',    match: 'เย็น' },
  { key: 'เที่ยง',  match: 'เที่ยง' },
  { key: 'เช้า',    match: 'เช้า' },
];
function detectSlotKey(routeLabel) {
  return slotKeyMap.find(s => (routeLabel || '').includes(s.match))?.key || '';
}

// ── ScanScreen: เปิดกล้องจริงด้วย @capacitor-mlkit/barcode-scanning ──
function ScanScreen({ scanIsLate, selectedMed, meds, scans, recordScan, stripDose, onBack, onDone, routeLabel }) {
  const [showSuccess, setShowSuccess] = useState(false);
  const [scannedMed, setScannedMed]   = useState(null);
  const [scannedTime, setScannedTime] = useState('');
  const [errMsg, setErrMsg]           = useState('');
  const [scanning, setScanning]       = useState(false);
  const [saving, setSaving]           = useState(false); // loading ระหว่างบันทึก
  const didScan = useRef(false); // กันยิงซ้ำ

  // ── เริ่มสแกนทันทีที่ component mount ──
  useEffect(() => {
    startScan();
    return () => {
      // cleanup: ถ้า component ถูก unmount ระหว่างสแกน ให้หยุดกล้อง
      BarcodeScanner.removeAllListeners().catch(() => {});
      BarcodeScanner.stopScan().catch(() => {});
      document.querySelector('body')?.classList.remove('barcode-scanner-active');
    };
  }, []);

  const startScan = async () => {
    try {
      setScanning(true);
      setErrMsg('');

      // 1) ขอ permission กล้อง
      const { camera } = await BarcodeScanner.requestPermissions();
      if (camera !== 'granted' && camera !== 'limited') {
        setErrMsg('ไม่ได้รับอนุญาตใช้กล้อง กรุณาเปิด Permission กล้องในการตั้งค่า');
        setScanning(false);
        return;
      }

      // 2) ซ่อน WebView background → ให้กล้องโชว์ผ่าน viewport
      document.querySelector('body').classList.add('barcode-scanner-active');

      // 3) เริ่มสแกน (รับ QR Code)
      await BarcodeScanner.addListener('barcodeScanned', async (event) => {
        if (didScan.current) return;
        didScan.current = true;

        // หยุดกล้อง
        await BarcodeScanner.removeAllListeners();
        await BarcodeScanner.stopScan();
        document.querySelector('body')?.classList.remove('barcode-scanner-active');
        setScanning(false);

        // rawValue จาก QR = medCode เช่น "AML", "OME", "PCM"
        const rawValue = (event?.barcode?.rawValue || '').trim().toUpperCase();

        // 4) จับคู่ยาจาก medCode ตรงๆ (Admin encode แค่ medCode ลงใน QR)
        const matchedMed = meds.find(m => {
          const code = (m.medCode || m.medicineCode || m.code || '').trim().toUpperCase();
          return code === rawValue;
        });

        if (!matchedMed) {
          setErrMsg(`ไม่พบยาที่ตรงกับ QR Code "${rawValue.replace(/\s*\d+.*$/, '')}" กรุณาสแกน QR ของยาตามใบสั่งแพทย์`);
          didScan.current = false;
          return;
        }

        // ถ้ามี selectedMed → ตรวจว่า QR ตรงกับยาของ slot นั้นหรือไม่
        if (selectedMed) {
          const selCode = (selectedMed.medCode || selectedMed.medicineCode || selectedMed.code || '').trim().toUpperCase();
          if (selCode && selCode !== rawValue) {
            const scannedName = matchedMed.medicineName || rawValue;
            const expectedName = selectedMed.medicineName || selCode;
            setErrMsg(`QR นี้คือยา "${scannedName.replace(/\s*\d+.*$/, '')}" แต่ต้องการยา "${expectedName.replace(/\s*\d+.*$/, '')}" กรุณาสแกน QR ให้ถูกต้อง`);
            didScan.current = false;
            return;
          }
        }

        const med = matchedMed;

        // ✅ ตรวจว่ายาที่สแกนได้อยู่ใน slot ปัจจุบันหรือไม่ (เฉพาะตอนกดปุ่ม QR ลอย)
        if (!selectedMed) {
          const now2 = new Date();
          const cur2 = now2.getHours()*60 + now2.getMinutes();
          const todayStr2 = now2.toISOString().split('T')[0];
          const checkSlots = [
            { id:'เช้า',     start:480,  expired:660  },
            { id:'เที่ยง',   start:720,  expired:900  },
            { id:'เย็น',     start:960,  expired:1140 },
            { id:'ก่อนนอน', start:1200, expired:1380 },
          ];

          // ✅ รองรับทั้ง med.route และ med.usageTime
          const routeStr = med.route || med.usageTime || '';
          const routes2 = routeStr.split(',').map(s => s.trim()).filter(Boolean);

          const hasSlot = routes2.some(seg => {
            const sl = checkSlots.find(s => seg.includes(s.id));
            if (!sl) return false;

            // ตรวจเวลา: ต้องอยู่ระหว่าง start ถึง expired
            if (cur2 < sl.start || cur2 > sl.expired) return false;

            // ✅ ตรวจว่าสแกนไปแล้วในวันนี้ slot นี้หรือยัง (ใช้ field จริงจาก scanlogs)
            const medCode2 = (med.medCode || med.medicineCode || med.code || '').toLowerCase();
            const medName2 = (med.medicineName || '').toLowerCase().trim();
            const alreadyDone = (scans || []).some(sc => {
              const sameDay = (sc.scannedAt || sc.dateKey || '').startsWith(todayStr2);
              const sameSlot = (sc.slotKey || '') === sl.id;
              const scanCode = (sc.medCode || '').toLowerCase();
              const scanFull = (sc.medFull || '').toLowerCase().trim();
              const sameCode = medCode2 && scanCode && scanCode === medCode2;
              const sameName = medName2 && (scanFull === medName2 || scanFull.includes(medName2) || medName2.includes(scanFull));
              return sameDay && sameSlot && (sameCode || sameName);
            });
            return !alreadyDone;
          });

          if (!hasSlot) {
            setErrMsg('ยาตัวนี้ไม่อยู่ในช่วงเวลากินยาตอนนี้ หรือกินไปแล้วในช่วงนี้');
            didScan.current = false;
            return;
          }
        }

        // ✅ ถ้ากดจากปุ่ม QR ลอย (routeLabel ว่าง) ให้ detect slotKey จากเวลาปัจจุบันแทน
        //    เพราะยา 1 ตัวอาจมีหลาย slot — ต้องรู้ว่าตอนนี้อยู่ slot ไหน
        let slotKey = detectSlotKey(routeLabel);
        if (!slotKey) {
          const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
          if      (nowMin >= 480  && nowMin < 660)  slotKey = 'เช้า';
          else if (nowMin >= 720  && nowMin < 900)  slotKey = 'เที่ยง';
          else if (nowMin >= 960  && nowMin < 1140) slotKey = 'เย็น';
          else if (nowMin >= 1200 && nowMin < 1380) slotKey = 'ก่อนนอน';
        }
        setSaving(true); // แสดง loading spinner
        try {
          await recordScan(med, scanIsLate, slotKey);
        } catch(e) {
          console.error('recordScan error:', e);
        }
        setScannedMed(med);
        setScannedTime(new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }));
        setSaving(false);
        setShowSuccess(true);
      });

      await BarcodeScanner.startScan();
    } catch (err) {
      console.error('BarcodeScanner error:', err);
      setErrMsg('เกิดข้อผิดพลาด: ' + (err?.message || 'ไม่สามารถเปิดกล้องได้'));
      setScanning(false);
      document.querySelector('body')?.classList.remove('barcode-scanner-active');
    }
  };

  const handleBack = async () => {
    await BarcodeScanner.removeAllListeners().catch(() => {});
    await BarcodeScanner.stopScan().catch(() => {});
    document.querySelector('body')?.classList.remove('barcode-scanner-active');
    onBack();
  };

  return (
    <>
      <style>{`
        .barcode-scanner-active,
        .barcode-scanner-active body,
        .barcode-scanner-active #root,
        .barcode-scanner-active .app-container,
        .barcode-scanner-active ion-app {
          background: transparent !important;
          background-color: transparent !important;
        }
        @keyframes scanBeam {
          0%   { top: 8%;  opacity: 0.6; }
          50%  { top: 90%; opacity: 1;   }
          100% { top: 8%;  opacity: 0.6; }
        }
        @keyframes popIn {
          from { opacity: 0; transform: scale(0.85); }
          to   { opacity: 1; transform: scale(1); }
        }
        @keyframes drawCircle {
          from { stroke-dashoffset: 226; }
          to   { stroke-dashoffset: 0; }
        }
        @keyframes drawX {
          from { stroke-dashoffset: 60; opacity: 0; }
          to   { stroke-dashoffset: 0; opacity: 1; }
        }
        @keyframes shakePop {
          0%   { transform: scale(0) rotate(-10deg); }
          60%  { transform: scale(1.15) rotate(4deg); }
          80%  { transform: scale(0.95) rotate(-2deg); }
          100% { transform: scale(1) rotate(0deg); }
        }
        @keyframes drawCheck {
          from { stroke-dashoffset: 80; opacity: 0; }
          to   { stroke-dashoffset: 0; opacity: 1; }
        }
        @keyframes bouncePop {
          0%   { transform: scale(0); }
          55%  { transform: scale(1.18); }
          75%  { transform: scale(0.94); }
          90%  { transform: scale(1.05); }
          100% { transform: scale(1); }
        }
        @keyframes fillCircle {
          from { stroke-dashoffset: 226; }
          to   { stroke-dashoffset: 0; }
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to   { transform: rotate(360deg); }
        }
      `}</style>

      {/* overlay UI ทับกล้อง — ต้องโปร่งแสงในส่วนกลาง */}
      <div style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        display: 'flex', flexDirection: 'column',
        pointerEvents: 'none',
      }}>
        {/* Header bar */}
        <div style={{
          display: 'flex', alignItems: 'center',
          padding: '48px 20px 14px',
          background: errMsg ? 'rgba(0,0,0,0.92)' : 'rgba(0,0,0,0.55)',
          pointerEvents: 'all',
          position: 'relative',
        }}>
          {/* ปุ่มย้อนกลับ — ขนาดเท่าหน้าอื่น */}
          <div
            onClick={(e) => { e.stopPropagation(); handleBack(); }}
            style={{ cursor:'pointer', padding: 4, marginRight: 8, display:'flex', alignItems:'center' }}
          >
            <ChevronLeft size={24} color="white"/>
          </div>
          {/* คำว่า "สแกน" ตรงกลาง */}
          <h2 style={{
            position: 'absolute', left: 0, right: 0,
            textAlign: 'center', fontSize: 24, margin: 0,
            color: 'white', fontWeight: 700, pointerEvents: 'none',
          }}>สแกน</h2>
        </div>

        {/* แถบแจ้งล่าช้า */}
        {scanIsLate && !showSuccess && !errMsg && (
          <div style={{
            margin: '12px 16px 0',
            background: '#FFF3CD',
            borderRadius: 10,
            padding: '10px 14px',
            display: 'flex', alignItems: 'center', gap: 8,
            pointerEvents: 'all',
          }}>
            <AlertCircle size={16} color="#92400E"/>
            <p style={{ color: '#1a1a1a', fontSize:14, fontWeight: 700, margin: 0 }}>สแกนล่าช้า — เกินเวลาที่กำหนด</p>
          </div>
        )}

        {/* พื้นที่กลาง = โปร่งแสง ให้กล้องโชว์ + ข้อความ "สแกน" ตรงกลาง */}
        <div style={{
          flex: 1, display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center',
          background: errMsg ? 'rgba(0,0,0,0.92)' : 'transparent',
          transition: 'background 0.2s',
        }}>
          {!errMsg && !showSuccess && (
            <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center' }}>
              {/* กรอบสแกน */}
              <div style={{ position:'relative', width:260, height:260 }}>
                {/* มุมกรอบ 4 มุม สีฟ้าสวย */}
                {[
                  { top:0, left:0, borderTop:'4px solid #1AABF0', borderLeft:'4px solid #1AABF0', borderRadius:'6px 0 0 0' },
                  { top:0, right:0, borderTop:'4px solid #1AABF0', borderRight:'4px solid #1AABF0', borderRadius:'0 6px 0 0' },
                  { bottom:0, left:0, borderBottom:'4px solid #1AABF0', borderLeft:'4px solid #1AABF0', borderRadius:'0 0 0 6px' },
                  { bottom:0, right:0, borderBottom:'4px solid #1AABF0', borderRight:'4px solid #1AABF0', borderRadius:'0 0 6px 0' },
                ].map((s, i) => (
                  <div key={i} style={{ position:'absolute', width:40, height:40, ...s }}/>
                ))}
                {/* เส้นสแกนวิ่ง */}
                <div style={{
                  position:'absolute', left:4, right:4, height:2,
                  background:'linear-gradient(90deg, transparent, #1AABF0, transparent)',
                  boxShadow:'0 0 8px #1AABF0, 0 0 16px rgba(26,171,240,0.4)',
                  animation:'scanBeam 2s ease-in-out infinite',
                  top:'50%',
                }}/>
              </div>
              {/* ข้อความย้ายไปอยู่แถบล่าง — ไม่แสดงตรงนี้แล้ว */}
            </div>
          )}

          {errMsg && (
            <div style={{
              background: 'white', borderRadius: 28, padding: '36px 28px 28px',
              textAlign: 'center', maxWidth: 320, margin: '0 24px',
              pointerEvents: 'all',
              boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
              animation: 'popIn 0.3s cubic-bezier(0.34,1.56,0.64,1) both',
            }}>
              {/* Animated X icon */}
              <div style={{ width: 90, height: 90, margin: '0 auto 20px', animation: 'shakePop 0.5s cubic-bezier(0.34,1.56,0.64,1) both 0.05s' }}>
                <svg viewBox="0 0 80 80" width="90" height="90">
                  <circle cx="40" cy="40" r="36"
                    fill="none" stroke="#FF3B30" strokeWidth="3.5"
                    strokeDasharray="226" strokeDashoffset="226"
                    style={{ animation: 'drawCircle 0.5s ease-out forwards 0.1s', transformOrigin:'center', transform:'rotate(-90deg) scaleX(-1)', transformBox:'fill-box' }}
                  />
                  <line x1="26" y1="26" x2="54" y2="54"
                    stroke="#FF3B30" strokeWidth="4" strokeLinecap="round"
                    strokeDasharray="60" strokeDashoffset="60"
                    style={{ animation: 'drawX 0.25s ease-out forwards 0.55s' }}
                  />
                  <line x1="54" y1="26" x2="26" y2="54"
                    stroke="#FF3B30" strokeWidth="4" strokeLinecap="round"
                    strokeDasharray="60" strokeDashoffset="60"
                    style={{ animation: 'drawX 0.25s ease-out forwards 0.75s' }}
                  />
                </svg>
              </div>
              <h2 style={{ fontSize: 22, fontWeight: 800, color: '#1F2937', marginBottom: 6 }}>สแกนไม่สำเร็จ!</h2>
              <p style={{ fontSize: 16, color: '#6B7280', marginBottom: 18 }}>ไม่สามารถบันทึกการทานยาได้</p>
              <div style={{ background: '#FEF2F2', borderRadius: 14, padding: '14px 18px', marginBottom: 20, textAlign: 'left' }}>
                <p style={{ fontSize:14, color: '#DC2626', fontWeight: 600, margin: 0, lineHeight: 1.7 }}>
                  {errMsg}
                </p>
              </div>
              <button
                onClick={(e) => { e.stopPropagation(); setErrMsg(''); didScan.current = false; startScan(); }}
                style={{ width: '100%', padding: '14px', background: 'linear-gradient(135deg,#1AABF0,#0A78B0)', color: 'white', border: 'none', borderRadius: 14, fontSize:16, fontWeight: 700, cursor: 'pointer', fontFamily: 'Sarabun,sans-serif', boxShadow: '0 4px 16px rgba(10,120,176,0.4)' }}
              >ลองใหม่</button>
            </div>
          )}
        </div>

        {/* Bottom bar + ข้อความ */}
        <div style={{
          height: 80, background: errMsg ? 'rgba(0,0,0,0.92)' : 'rgba(0,0,0,0.55)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          {!showSuccess && !errMsg && (
            <p style={{
              color: 'white', fontSize: 16, fontWeight: 600,
              letterSpacing: 1, margin: 0,
              textShadow: '0 1px 6px rgba(0,0,0,0.8)',
            }}>วาง QR Code ในกรอบ</p>
          )}
        </div>
      </div>

      {/* Saving / Loading overlay */}
      {saving && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.85)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:10001, flexDirection:'column', gap:16 }}>
          <div style={{ width:56, height:56, border:'4px solid rgba(255,255,255,0.2)', borderTopColor:'#1AABF0', borderRadius:'50%', animation:'spin 0.8s linear infinite' }}/>
          <p style={{ color:'white', fontSize:18, fontWeight:700, fontFamily:'Sarabun,sans-serif', margin:0 }}>กำลังบันทึก...</p>
        </div>
      )}

      {/* Popup สแกนสำเร็จ */}
      {showSuccess && (
        <div
          style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.92)', display:'flex', alignItems:'center', justifyContent:'center', padding:30, zIndex:10000 }}
          onClick={onDone}
        >
          <div style={{ background:'white', borderRadius:28, padding:'36px 28px 28px', width:'100%', maxWidth:360, textAlign:'center', boxShadow:'0 24px 64px rgba(0,0,0,0.45)', animation:'popIn 0.3s cubic-bezier(0.34,1.56,0.64,1) both' }}>
            <div style={{ width: 90, height: 90, margin: '0 auto 20px', animation: 'bouncePop 0.55s cubic-bezier(0.34,1.56,0.64,1) both' }}>
              <svg viewBox="0 0 80 80" width="90" height="90">
                <circle cx="40" cy="40" r="36"
                  fill="none" stroke="#34C759" strokeWidth="3.5"
                  strokeDasharray="226" strokeDashoffset="226"
                  style={{ animation: 'fillCircle 0.5s ease-out forwards 0.05s', transformOrigin:'center', transform:'rotate(-90deg)', transformBox:'fill-box' }}
                />
                <polyline points="24,42 35,53 56,30"
                  fill="none" stroke="#34C759" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"
                  strokeDasharray="80" strokeDashoffset="80"
                  style={{ animation: 'drawCheck 0.3s ease-out forwards 0.5s' }}
                />
              </svg>
            </div>
            <h2 style={{ fontSize:22, fontWeight:800, color:'#1F2937', marginBottom:6 }}>สแกนสำเร็จ!</h2>
            <p style={{ fontSize:14, color:'#6B7280', marginBottom:20 }}>บันทึกการทานยาเรียบร้อยแล้ว</p>
            <div style={{ background:'#F9FAFB', borderRadius:14, padding:'14px 18px', marginBottom:16, textAlign:'left' }}>
              <p style={{ fontSize:14, color:'#374151', margin:'0 0 6px' }}>ยา: <strong>{scannedMed ? stripDose(scannedMed.medicineName) : '-'}</strong></p>
              <p style={{ fontSize:14, color:'#374151', margin:0 }}>เวลา: <strong>{scannedTime} น.</strong></p>
            </div>
            {scanIsLate && (
              <div style={{ background:'#FFF3CD', borderRadius:12, padding:'10px 14px', marginBottom:16, display:'flex', alignItems:'center', gap:8 }}>
                <AlertCircle size={15} color="#92400E"/>
                <p style={{ color:'#1a1a1a', fontSize:14, fontWeight:700, margin:0 }}>สแกนล่าช้า — บันทึกแล้ว</p>
              </div>
            )}
            <p style={{ fontSize:18, color:'#9CA3AF', margin:0 }}>แตะที่ไหนก็ได้เพื่อกลับ</p>
          </div>
        </div>
      )}
    </>
  );
}

// ── useCountUp: count from 0 to target over duration ms ──
function useCountUp(target, duration = 900, trigger = true) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!trigger) { setValue(0); return; }
    if (target === 0) { setValue(0); return; }
    let start = null;
    const from = 0;
    const step = (ts) => {
      if (!start) start = ts;
      const progress = Math.min((ts - start) / duration, 1);
      // easeOutExpo
      const ease = progress === 1 ? 1 : 1 - Math.pow(2, -10 * progress);
      setValue(Math.round(from + (target - from) * ease));
      if (progress < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, [target, duration, trigger]);
  return value;
}

// ── AnimatedStatCard: clean white card ──
function AnimatedStatCard({ icon, target, label, iconBg, numColor, lineColor, borderColor, cardBg, delay = 0 }) {
  const [started, setStarted] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setStarted(true), delay);
    return () => clearTimeout(t);
  }, [delay]);
  const value = useCountUp(target, 800, started);
  return (
    <div style={{
      flex: 1,
      background: cardBg || 'white',
      borderRadius: 20,
      padding: '18px 6px 14px',
      textAlign: 'center',
      border: `1.5px solid ${borderColor || '#F0F4F8'}`,
      boxShadow: '0 2px 12px rgba(0,0,0,0.05)',
    }}>
      <div style={{
        width: 48, height: 48, borderRadius: '50%',
        background: iconBg, margin: '0 auto 10px',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        border: '2px solid white',
      }}>{icon}</div>
      <div style={{ fontSize:28, fontWeight:800, color:numColor, lineHeight:1, letterSpacing:'-0.5px' }}>{value}</div>
      <div style={{ width:28, height:1, borderRadius:99, background:lineColor, margin:'7px auto 7px' }}/>
      <div style={{ fontSize:14, fontWeight:600, color:'#1F2937', lineHeight:1.3 }}>{label}</div>
    </div>
  );
}

// ── AnimatedPct: animates percentage number ──
function AnimatedPct({ pct }) {
  const value = useCountUp(pct, 1000, true);
  return (
    <div style={{ display:'inline-flex', alignItems:'baseline', gap:2, lineHeight:1, justifyContent:'center' }}>
      <span style={{ fontSize:64, fontWeight:900, lineHeight:1, color:'#1A6FE0', fontFamily:'Sarabun,sans-serif' }}>{value}</span>
      <span style={{ fontSize:52, fontWeight:900, lineHeight:1, color:'#1A3FA0', fontFamily:'Sarabun,sans-serif' }}>%</span>
    </div>
  );
}

// ── PROFILE SCREEN (แยก component เพื่อใช้ useState ได้) ──
function ProfileScreen({ patient, meds = [], scans = [], setActiveTab, setShowLogoutConfirm, onEditModalChange, notifEnabled = true, onToggleNotif, onCallSheetChange, appProfilePhoto, setAppProfilePhoto }) {
  const [showPersonalInfo, setShowPersonalInfo] = useState(false);
  // ── ดึงรูปจาก server (patient.profilePhoto) เพื่อให้ sync ทุกอุปกรณ์ ──
  // ใช้ appProfilePhoto จาก App เพื่อ sync กับหน้า Home ด้วย
  const profilePhoto = appProfilePhoto;
  const setProfilePhoto = (val) => { setAppProfilePhoto?.(val); };
  const [showCallSheet, setShowCallSheet] = useState(false);
  const detailRef = useRef(null);

  // ── Edit modal state ──
  const [showEditModal, setShowEditModal] = useState(false);
  const [editAge,       setEditAge]       = useState('');
  const [editBirthDate, setEditBirthDate] = useState('');
  const [editGender,    setEditGender]    = useState('');
  const [editBlood,     setEditBlood]     = useState('');
  const [editRights,    setEditRights]    = useState('');
  const [editPhone,     setEditPhone]     = useState('');
  const [editSaving,    setEditSaving]    = useState(false);
  const [editErr,       setEditErr]       = useState('');
  const [editOk,        setEditOk]        = useState(false);

  const calcAgeFromBirth = (dateStr) => {
    if (!dateStr) return '';
    const birth = new Date(dateStr);
    if (isNaN(birth)) return '';
    const today = new Date();
    let age = today.getFullYear() - birth.getFullYear();
    const m = today.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
    return String(age);
  };

  const openEdit = () => {
    const bd = patient.birthDate || patient.birth_date || patient.dateOfBirth || patient.dob || '';
    setEditBirthDate(bd);
    // คำนวณอายุจากวันเกิดถ้ามี ไม่งั้นใช้ค่า age เดิม
    setEditAge(bd ? calcAgeFromBirth(bd) : (patient.age ? String(patient.age) : ''));
    setEditGender(patient.gender || '');
    setEditBlood(patient.blood || '');
    setEditRights(patient.rights || '');
    setEditPhone(patient.phone || patient.tel || '');
    setEditErr('');
    setEditOk(false);
    setShowEditModal(true); onEditModalChange?.(true);
  };

  const handleUpdate = async () => {
    setEditErr('');
    // validate phone: ถ้ากรอกมา ต้องเป็นเลข 10 หลักเท่านั้น
    if (editPhone && editPhone !== '-') {
      const digits = editPhone.replace(/\D/g, '');
      if (digits.length !== 10) {
        setEditErr('กรุณากรอกเบอร์โทรศัพท์ให้ครบ 10 หลัก หรือเว้นว่างไว้');
        return;
      }
    }
    setEditSaving(true);
    try {
      const token = localStorage.getItem('mh_token');
      const headers = { 'Content-Type':'application/json', 'ngrok-skip-browser-warning':'true' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const phoneVal = editPhone && editPhone.trim() !== '' ? editPhone : '-';
      const computedAge = editBirthDate ? calcAgeFromBirth(editBirthDate) : editAge;
      const payload = { age: computedAge, birthDate: editBirthDate, gender: editGender, blood: editBlood, rights: editRights, phone: phoneVal, tel: phoneVal, telephone: phoneVal };
      console.log('📤 UPDATE patient payload:', payload, 'HN:', patient.hn);
      const updateRes = await axios.put(
        `https://coauthor-grudging-console.ngrok-free.dev/api/patients/${encodeURIComponent(patient.hn)}`,
        payload,
        { headers }
      );
      console.log('✅ UPDATE response:', updateRes.status, updateRes.data);
      // อัปเดตข้อมูลใน patient object ตรงๆ เพื่อให้ UI สะท้อนทันที
      if (patient) {
        patient.age       = computedAge;
        patient.birthDate = editBirthDate;
        patient.gender    = editGender;
        patient.blood     = editBlood;
        patient.rights    = editRights;
        patient.phone     = phoneVal;
        patient.tel       = phoneVal;
      }
      setEditOk(true);
      setTimeout(() => { setShowEditModal(false); onEditModalChange?.(false); setActiveTab('profile'); }, 900);
    } catch(err) {
      setEditErr(err.response?.data?.error || 'อัปเดตข้อมูลไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setEditSaving(false);
    }
  };

  const compressDataUrl = (dataUrl) => new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const MAX = 400;
      let w = img.width, h = img.height;
      if (w > h) { if (w > MAX) { h = h * MAX / w; w = MAX; } }
      else { if (h > MAX) { w = w * MAX / h; h = MAX; } }
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL('image/jpeg', 0.7));
    };
    img.src = dataUrl;
  });

  const uploadPhoto = async (compressed) => {
    try {
      const token = localStorage.getItem('mh_token');
      const headers = { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      await axios.put(
        `https://coauthor-grudging-console.ngrok-free.dev/api/patients/${encodeURIComponent(patient.hn)}`,
        { profilePhoto: compressed },
        { headers }
      );
      if (patient) patient.profilePhoto = compressed;
      setProfilePhoto(compressed);
    } catch (err) {
      console.error('upload photo error:', err);
    }
  };

  const handleTakePhoto = async () => {
    const isNative = !!(window?.Capacitor?.isNativePlatform?.());
    if (!isNative) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.onchange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async (ev) => {
          const compressed = await compressDataUrl(ev.target.result);
          await uploadPhoto(compressed);
        };
        reader.readAsDataURL(file);
      };
      input.click();
      return;
    }
    try {
      const image = await Camera.getPhoto({
        quality: 90,
        allowEditing: true,
        resultType: CameraResultType.DataUrl,
        source: CameraSource.Prompt,
        promptLabelHeader: 'รูปโปรไฟล์',
        promptLabelPhoto: 'เลือกจากคลัง',
        promptLabelPicture: 'ถ่ายรูป',
        promptLabelCancel: 'ยกเลิก',
      });
      if (image?.dataUrl) {
        const compressed = await compressDataUrl(image.dataUrl);
        await uploadPhoto(compressed);
      }
    } catch (err) {
      console.log('Camera cancelled:', err);
    }
  };

  const menuItems = [
    {
      section: 'ข้อมูลผู้ใช้',
      items: [{
        icon: <div style={{ width:40, height:40, background:'linear-gradient(135deg,#1AABF0,#0A78B0)', borderRadius:12, display:'flex', alignItems:'center', justifyContent:'center', boxShadow:'0 3px 10px rgba(10,120,176,0.28)' }}><User size={18} color="white"/></div>,
        label: 'ข้อมูลส่วนตัว',
        isPersonal: true,
        detail: { age: patient.age, birthDate: patient.birthDate || patient.birth_date || patient.dateOfBirth || patient.dob || '', gender: patient.gender === 'F' || patient.gender === 'Female' ? 'Female' : (patient.gender || '-'), blood: patient.blood || '-', pid: patient.pid || patient.pid_no || '-', rights: patient.rights || '-', phone: patient.phone || patient.tel || '-' }
      }]
    },
    {
      section: 'การตั้งค่า',
      items: [{
        icon: <div style={{ width:40, height:40, background:'linear-gradient(135deg,#F59E0B,#D97706)', borderRadius:12, display:'flex', alignItems:'center', justifyContent:'center', boxShadow:'0 3px 10px rgba(217,119,6,0.28)' }}><Bell size={18} color="white"/></div>,
        label: 'การแจ้งเตือน', isNotif: true,
      }]
    },
    {
      section: 'อื่น ๆ',
      items: [
        { icon: <div style={{ width:40, height:40, background:'linear-gradient(135deg,#8B5CF6,#6D28D9)', borderRadius:12, display:'flex', alignItems:'center', justifyContent:'center', boxShadow:'0 3px 10px rgba(109,40,217,0.28)' }}><Lock size={18} color="white"/></div>, label: 'นโยบายความเป็นส่วนตัว', chevron: true },
        { icon: <div style={{ width:40, height:40, background:'linear-gradient(135deg,#34C759,#28A745)', borderRadius:12, display:'flex', alignItems:'center', justifyContent:'center', boxShadow:'0 3px 10px rgba(40,167,69,0.28)' }}><MessageCircle size={18} color="white"/></div>, label: 'ติดต่อเรา', chevron: true, isContact: true },
      ]
    },
  ];

  return (
    <div style={{ minHeight:'100%', background:'#F5F7FA' }}>
      <style>{`
        @keyframes profileDetailFadeIn {
          from { opacity: 0; transform: translateY(-6px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .profile-menu-row { transition: background 0.15s; }
        .profile-menu-row:active { background: #F0F9FF !important; }
        .profile-chevron {
          transition: transform 0.3s cubic-bezier(0.34,1.56,0.64,1);
          display: flex; align-items: center; justify-content: center;
        }
        .profile-detail-wrap {
          overflow: hidden;
          transition: max-height 0.38s cubic-bezier(0.4,0,0.2,1), opacity 0.28s ease;
        }
      `}</style>

      {/* ── Header: แถบสีฟ้า + avatar + ชื่อ + PID ── */}
      <div style={{ position:'relative' }}>
        <div style={{
          background:'linear-gradient(150deg,#1AABF0 0%,#0A78B0 100%)',
          paddingTop:28, paddingBottom:50,
          position:'relative', overflow:'hidden',
          display:'flex', flexDirection:'column', alignItems:'center',
        }}>
          {/* วงกลมประดับ */}
          <div style={{ position:'absolute', width:220, height:220, borderRadius:'50%', background:'rgba(255,255,255,0.07)', top:-90, right:-60, pointerEvents:'none' }}/>
          <div style={{ position:'absolute', width:130, height:130, borderRadius:'50%', background:'rgba(255,255,255,0.05)', bottom:-30, left:-20, pointerEvents:'none' }}/>

          {/* back + title */}
          <div style={{ display:'flex', alignItems:'center', width:'100%', padding:'0 20px', marginBottom:20, position:'relative', zIndex:1 }}>
            <ChevronLeft size={28} color="white" onClick={() => setActiveTab('home')} style={{ cursor:'pointer' }}/>
            <h2 style={{ flex:1, textAlign:'center', fontSize:21, fontWeight:800, color:'white', margin:0, letterSpacing:'-0.3px' }}>โปรไฟล์</h2>
            <div style={{ width:28 }}/>
          </div>

          {/* Avatar */}
          <div style={{ position:'relative', zIndex:1, cursor:'pointer' }} onClick={handleTakePhoto}>
            <div style={{ width:100, height:100, borderRadius:'50%', border:'4px solid white', overflow:'hidden', background:'#CBD5E1', boxShadow:'0 6px 20px rgba(0,50,130,0.28)' }}>
              {profilePhoto ? (
                <img src={profilePhoto} alt="profile" style={{ width:'100%', height:'100%', objectFit:'cover' }}/>
              ) : (
                <svg viewBox="0 0 100 100" width="100" height="100" xmlns="http://www.w3.org/2000/svg">
                  <circle cx="50" cy="50" r="50" fill="#CBD5E1"/>
                  <circle cx="50" cy="36" r="18" fill="#94A3B8"/>
                  <ellipse cx="50" cy="86" rx="28" ry="22" fill="#94A3B8"/>
                </svg>
              )}
            </div>
            {/* ไอคอนกล้อง */}
            <div style={{
              position:'absolute', bottom:4, right:4,
              width:28, height:28, borderRadius:'50%',
              background:'#1AABF0', border:'2px solid white',
              display:'flex', alignItems:'center', justifyContent:'center',
              boxShadow:'0 2px 8px rgba(0,0,0,0.25)',
            }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                <circle cx="12" cy="13" r="4"/>
              </svg>
            </div>
          </div>

          {/* ชื่อ บนพื้นสีฟ้า */}
          <div style={{ marginTop:12, textAlign:'center', zIndex:1, position:'relative' }}>
            <div style={{ fontSize:24, fontWeight:800, color:'white', letterSpacing:'0.2px', marginBottom:4 }}>
              {patient.name || ''}
            </div>
          </div>
        </div>

        {/* White card โค้งขึ้นมาทับ header */}
      </div>

      {/* Cards เมนู */}
      <div style={{ padding:'28px 16px 100px', background:'#F5F7FA', borderRadius:'28px 28px 0 0', marginTop:-36, position:'relative', zIndex:2 }}>
        {menuItems.map((section, si) => (
          <div key={si} style={{ marginBottom:18 }}>
            <div style={{ fontSize:18, fontWeight:700, color:'#9CA3AF', marginBottom:8, paddingLeft:16, letterSpacing:'0.7px', textTransform:'uppercase' }}>{section.section}</div>
            <div style={{ background:'white', borderRadius:20, overflow:'hidden', boxShadow:'0 3px 14px rgba(0,0,0,0.06)' }}>
              {section.items.map((item, ii) => (
                <div key={ii}>
                  {ii > 0 && <div style={{ height:1, background:'#F0F2F5', margin:'0 16px' }}/>}
                  <div
                    className="profile-menu-row"
                    style={{ padding:'16px', cursor: item.isPersonal ? 'pointer' : item.isNotif ? 'pointer' : item.isContact ? 'pointer' : 'default', background:'white' }}
                    onClick={() => {
                      if (item.isPersonal) setShowPersonalInfo(v => !v);
                      if (item.isNotif) onToggleNotif?.(!notifEnabled);
                      if (item.isContact) { setShowCallSheet(true); onCallSheetChange?.(true); }
                    }}
                  >
                    <div style={{ display:'flex', alignItems:'center', gap:12 }}>
                      {item.icon}
                      <div style={{ flex:1 }}>
                        <div style={{ fontSize:16, fontWeight:700, color:'#1F2937' }}>{item.label}</div>
                      </div>
                      {item.isPersonal && (
                        <div className="profile-chevron" style={{ transform: showPersonalInfo ? 'rotate(90deg)' : 'rotate(0deg)' }}>
                          <ChevronLeft size={18} color="#9CA3AF" style={{ transform:'rotate(180deg)' }}/>
                        </div>
                      )}
                      {item.isNotif && (
                        <div
                          onClick={e => { e.stopPropagation(); onToggleNotif?.(!notifEnabled); }}
                          style={{
                            width:50, height:28, borderRadius:14,
                            background: notifEnabled ? '#1AABF0' : '#D1D5DB',
                            position:'relative', cursor:'pointer',
                            transition:'background 0.25s',
                            flexShrink:0,
                            boxShadow: notifEnabled ? '0 2px 8px rgba(26,171,240,0.4)' : 'none',
                          }}
                        >
                          <div style={{
                            position:'absolute',
                            top:3, left: notifEnabled ? 25 : 3,
                            width:22, height:22, borderRadius:'50%',
                            background:'white',
                            boxShadow:'0 2px 6px rgba(0,0,0,0.18)',
                            transition:'left 0.25s cubic-bezier(0.34,1.56,0.64,1)',
                          }}/>
                        </div>
                      )}
                      {item.chevron && (
                        <ChevronLeft size={18} color="#D1D5DB" style={{ transform:'rotate(180deg)' }}/>
                      )}
                    </div>

                    {/* Expandable detail */}
                    {item.detail && (
                      <div
                        className="profile-detail-wrap"
                        ref={detailRef}
                        style={{ maxHeight: showPersonalInfo ? 600 : 0, opacity: showPersonalInfo ? 1 : 0 }}
                      >
                        <div style={{ marginTop:14, background:'#F8FAFC', borderRadius:14, padding:'14px 12px', display:'grid', gridTemplateColumns:'1fr 1fr', gap:'12px 14px', animation: showPersonalInfo ? 'profileDetailFadeIn 0.3s ease both 0.1s' : 'none' }}>
                          {[
                            ['ชื่อ', (patient.name || '-').split(' ')[0]],
                            ['นามสกุล', (patient.name || '-').split(' ').slice(1).join(' ') || '-'],
                            ['วันเกิด', item.detail.birthDate ? new Date(item.detail.birthDate).toLocaleDateString('th-TH', { year:'numeric', month:'long', day:'numeric' }) : '-'],
                            ['อายุ', item.detail.age ? `${item.detail.age} ปี` : '-'],
                            ['เพศ', item.detail.gender],
                            ['กรุ๊ปเลือด', item.detail.blood],
                            ['บัตรประชาชน', item.detail.pid],
                            ['สิทธิ์การรักษา', item.detail.rights],
                            ['โทรศัพท์', item.detail.phone],
                          ].map(([lbl, val], di) => (
                            <div key={di} style={{ padding:'9px 11px', background:'white', borderRadius:11, boxShadow:'0 1px 4px rgba(0,0,0,0.05)' }}>
                              <div style={{ fontSize:14, color:'#9CA3AF', fontWeight:600, marginBottom:3, letterSpacing:'0.3px' }}>{lbl}</div>
                              <div style={{ fontSize:14, fontWeight:700, color:'#1F2937' }}>{val || '-'}</div>
                            </div>
                          ))}
                        </div>
                        {/* ปุ่มแก้ไขข้อมูล */}
                        <button
                          onClick={(e) => { e.stopPropagation(); openEdit(); }}
                          style={{ marginTop:12, width:'100%', padding:'13px', background:'linear-gradient(135deg,#1AABF0,#0A78B0)', color:'white', border:'none', borderRadius:14, fontSize:14, fontWeight:700, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:8, fontFamily:'Sarabun,sans-serif', boxShadow:'0 4px 14px rgba(10,120,176,0.3)' }}
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                          แก้ไขข้อมูล
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}

        {/* ปุ่ม logout */}
        <button
          onClick={() => setShowLogoutConfirm(true)}
          style={{ width:'100%', padding:'16px', background:'linear-gradient(135deg,#EF4444,#DC2626)', color:'white', border:'none', borderRadius:18, fontSize:16, fontWeight:800, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', gap:10, fontFamily:'Sarabun,sans-serif', boxShadow:'0 5px 18px rgba(220,38,38,0.35)', transition:'transform 0.15s, box-shadow 0.15s' }}
          onTouchStart={e => { e.currentTarget.style.transform='scale(0.97)'; }}
          onTouchEnd={e => { e.currentTarget.style.transform='scale(1)'; }}
        >
          <LogOut size={18} color="white"/>
          ออกจากระบบ
        </button>
      </div>

      {/* ── Edit Modal ── */}
      {showEditModal && (
        <div style={{ position:'fixed', top:0, left:'50%', transform:'translateX(-50%)', width:'100%', maxWidth:414, height:'100vh', background:'rgba(0,0,0,0.55)', zIndex:10001, display:'flex', alignItems:'flex-end', justifyContent:'center', boxSizing:'border-box' }}>
          <div style={{ background:'white', borderRadius:'24px 24px 0 0', width:'100%', padding:'20px 20px 36px', boxShadow:'0 -8px 40px rgba(0,0,0,0.2)', animation:'slideUp .28s cubic-bezier(0.22,1,0.36,1) both' }}>
            <style>{`@keyframes slideUp{ from{opacity:0;transform:translateY(60px)} to{opacity:1;transform:translateY(0)} }`}</style>

            {/* header */}
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:20 }}>
              <h3 style={{ fontSize:20, fontWeight:800, color:'#1F2937', margin:0 }}>แก้ไขข้อมูลส่วนตัว</h3>
              <div onClick={() => { setShowEditModal(false); onEditModalChange?.(false); }} style={{ width:32, height:32, borderRadius:'50%', background:'#F3F4F6', display:'flex', alignItems:'center', justifyContent:'center', cursor:'pointer' }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </div>
            </div>

            {/* fields */}
            <div style={{ display:'flex', flexDirection:'column', gap:12, maxHeight:'60vh', overflowY:'auto' }}>
              {/* ชื่อ */}
              {[
                { label:'ชื่อ', value: (patient.name || '').split(' ')[0], type:'text', readonly: true },
                { label:'นามสกุล', value: (patient.name || '').split(' ').slice(1).join(' ') || '-', type:'text', readonly: true },
              ].map(({ label, value, type, readonly }) => (
                <div key={label}>
                  <div style={{ fontSize:14, fontWeight:700, color:'#9CA3AF', marginBottom:5, letterSpacing:'0.3px', display:'flex', alignItems:'center', gap:5 }}>
                    {label}
                    <span style={{ fontSize:14, background:'#F3F4F6', color:'#9CA3AF', borderRadius:6, padding:'1px 6px', fontWeight:600 }}>ดูได้อย่างเดียว</span>
                  </div>
                  <input type={type} value={value || ''} readOnly style={{ width:'100%', padding:'12px 14px', border:'1.5px solid #F0F0F0', borderRadius:12, fontSize:14, fontFamily:'Sarabun,sans-serif', color:'#9CA3AF', background:'#F5F5F5', outline:'none', boxSizing:'border-box', cursor:'default' }}/>
                </div>
              ))}

              {/* วันเกิด — แก้ได้ */}
              <div>
                <div style={{ fontSize:14, fontWeight:700, color:'#6B7280', marginBottom:5, letterSpacing:'0.3px' }}>วันเกิด</div>
                <input
                  type="date"
                  value={editBirthDate}
                  max={new Date().toISOString().split('T')[0]}
                  onChange={e => { setEditBirthDate(e.target.value); setEditAge(calcAgeFromBirth(e.target.value)); }}
                  style={{ width:'100%', padding:'12px 14px', border:'1.5px solid #E5E7EB', borderRadius:12, fontSize:14, fontFamily:'Sarabun,sans-serif', color:'#1F2937', background:'#F9FAFB', outline:'none', boxSizing:'border-box' }}
                  onFocus={e => { e.target.style.borderColor='#1AABF0'; e.target.style.background='white'; }}
                  onBlur={e => { e.target.style.borderColor='#E5E7EB'; e.target.style.background='#F9FAFB'; }}
                />
              </div>

              {/* อายุ — auto จากวันเกิด */}
              <div>
                <div style={{ fontSize:14, fontWeight:700, color:'#9CA3AF', marginBottom:5, letterSpacing:'0.3px', display:'flex', alignItems:'center', gap:5 }}>
                  อายุ
                  <span style={{ fontSize:14, background:'#F3F4F6', color:'#9CA3AF', borderRadius:6, padding:'1px 6px', fontWeight:600 }}>คำนวณจากวันเกิดอัตโนมัติ</span>
                </div>
                <input type="text" value={editAge ? `${editAge} ปี` : '-'} readOnly style={{ width:'100%', padding:'12px 14px', border:'1.5px solid #F0F0F0', borderRadius:12, fontSize:14, fontFamily:'Sarabun,sans-serif', color:'#9CA3AF', background:'#F5F5F5', outline:'none', boxSizing:'border-box', cursor:'default' }}/>
              </div>

              {/* เพศ — dropdown */}
              <div>
                <div style={{ fontSize:14, fontWeight:700, color:'#6B7280', marginBottom:5, letterSpacing:'0.3px' }}>เพศ</div>
                <div style={{ position:'relative' }}>
                  <select
                    value={editGender}
                    onChange={e => setEditGender(e.target.value)}
                    style={{ width:'100%', padding:'12px 40px 12px 14px', border:'1.5px solid #E5E7EB', borderRadius:12, fontSize:14, fontFamily:'Sarabun,sans-serif', color: editGender ? '#1F2937' : '#9CA3AF', background:'#F9FAFB', outline:'none', boxSizing:'border-box', appearance:'none', cursor:'pointer' }}
                    onFocus={e => { e.target.style.borderColor='#1AABF0'; e.target.style.background='white'; }}
                    onBlur={e => { e.target.style.borderColor='#E5E7EB'; e.target.style.background='#F9FAFB'; }}
                  >
                    
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                  <div style={{ position:'absolute', right:14, top:'50%', transform:'translateY(-50%)', pointerEvents:'none' }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9CA3AF" strokeWidth="2.5" strokeLinecap="round"><polyline points="6 9 12 15 18 9"/></svg>
                  </div>
                </div>
              </div>

              {/* กรุ๊ปเลือด — dropdown */}
              <div>
                <div style={{ fontSize:14, fontWeight:700, color:'#6B7280', marginBottom:5, letterSpacing:'0.3px' }}>กรุ๊ปเลือด</div>
                <div style={{ position:'relative' }}>
                  <select
                    value={editBlood}
                    onChange={e => setEditBlood(e.target.value)}
                    style={{ width:'100%', padding:'12px 40px 12px 14px', border:'1.5px solid #E5E7EB', borderRadius:12, fontSize:14, fontFamily:'Sarabun,sans-serif', color: editBlood ? '#1F2937' : '#9CA3AF', background:'#F9FAFB', outline:'none', boxSizing:'border-box', appearance:'none', cursor:'pointer' }}
                    onFocus={e => { e.target.style.borderColor='#1AABF0'; e.target.style.background='white'; }}
                    onBlur={e => { e.target.style.borderColor='#E5E7EB'; e.target.style.background='#F9FAFB'; }}
                  >
                    
                    <option value="A+">A+</option>
                    <option value="A-">A-</option>
                    <option value="B+">B+</option>
                    <option value="B-">B-</option>
                    <option value="AB+">AB+</option>
                    <option value="AB-">AB-</option>
                    <option value="O+">O+</option>
                    <option value="O-">O-</option>
                  </select>
                  <div style={{ position:'absolute', right:14, top:'50%', transform:'translateY(-50%)', pointerEvents:'none' }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9CA3AF" strokeWidth="2.5" strokeLinecap="round"><polyline points="6 9 12 15 18 9"/></svg>
                  </div>
                </div>
              </div>

              {/* บัตรประชาชน — ดูได้อย่างเดียว */}
              <div>
                <div style={{ fontSize:14, fontWeight:700, color:'#9CA3AF', marginBottom:5, letterSpacing:'0.3px', display:'flex', alignItems:'center', gap:5 }}>
                  บัตรประชาชน
                  <span style={{ fontSize:14, background:'#F3F4F6', color:'#9CA3AF', borderRadius:6, padding:'1px 6px', fontWeight:600 }}>ดูได้อย่างเดียว</span>
                </div>
                <input type="text" value={patient.pid || '-'} readOnly style={{ width:'100%', padding:'12px 14px', border:'1.5px solid #F0F0F0', borderRadius:12, fontSize:14, fontFamily:'Sarabun,sans-serif', color:'#9CA3AF', background:'#F5F5F5', outline:'none', boxSizing:'border-box', cursor:'default' }}/>
              </div>

              {/* สิทธิ์การรักษา — dropdown */}
              <div>
                <div style={{ fontSize:14, fontWeight:700, color:'#6B7280', marginBottom:5, letterSpacing:'0.3px' }}>สิทธิ์การรักษา</div>
                <div style={{ position:'relative' }}>
                  <select
                    value={editRights}
                    onChange={e => setEditRights(e.target.value)}
                    style={{ width:'100%', padding:'12px 40px 12px 14px', border:'1.5px solid #E5E7EB', borderRadius:12, fontSize:14, fontFamily:'Sarabun,sans-serif', color: editRights ? '#1F2937' : '#9CA3AF', background:'#F9FAFB', outline:'none', boxSizing:'border-box', appearance:'none', cursor:'pointer' }}
                    onFocus={e => { e.target.style.borderColor='#1AABF0'; e.target.style.background='white'; }}
                    onBlur={e => { e.target.style.borderColor='#E5E7EB'; e.target.style.background='#F9FAFB'; }}
                  >
                    
                    <option value="บัตรทอง">บัตรทอง</option>
                    <option value="ประกันสังคม">ประกันสังคม</option>
                    <option value="ข้าราชการ">ข้าราชการ</option>
                    <option value="ชำระเงินเอง">ชำระเงินเอง</option>
                  </select>
                  <div style={{ position:'absolute', right:14, top:'50%', transform:'translateY(-50%)', pointerEvents:'none' }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9CA3AF" strokeWidth="2.5" strokeLinecap="round"><polyline points="6 9 12 15 18 9"/></svg>
                  </div>
                </div>
              </div>

              {/* โทรศัพท์ — แก้ได้ */}
              <div>
                <div style={{ fontSize:14, fontWeight:700, color:'#6B7280', marginBottom:5, letterSpacing:'0.3px' }}>โทรศัพท์</div>
                <input
                  type="tel"
                  value={editPhone}
                  inputMode="numeric"
                  maxLength={10}
                  onChange={e => { const d = e.target.value.replace(/\D/g,''); if(d.length<=10) setEditPhone(d); }}
                  placeholder="เช่น 0812345678"
                  style={{ width:'100%', padding:'12px 14px', border:'1.5px solid #E5E7EB', borderRadius:12, fontSize:14, fontFamily:'Sarabun,sans-serif', color:'#1F2937', background:'#F9FAFB', outline:'none', boxSizing:'border-box' }}
                  onFocus={e => { e.target.style.borderColor='#1AABF0'; e.target.style.background='white'; }}
                  onBlur={e => { e.target.style.borderColor='#E5E7EB'; e.target.style.background='#F9FAFB'; }}
                />
              </div>
            </div>

            {/* error */}
            {editErr && (
              <div style={{ marginTop:10, padding:'10px 14px', background:'#FEE2E2', borderRadius:10, fontSize:14, color:'#DC2626', fontWeight:600 }}>{editErr}</div>
            )}

            {/* success */}
            {editOk && (
              <div style={{ marginTop:10, padding:'10px 14px', background:'#DCFCE7', borderRadius:10, fontSize:14, color:'#16A34A', fontWeight:600, display:'flex', alignItems:'center', gap:6 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#16A34A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                อัปเดตข้อมูลสำเร็จ!
              </div>
            )}

            {/* update button */}
            <button
              onClick={handleUpdate}
              disabled={editSaving || editOk}
              style={{ marginTop:16, width:'100%', padding:'15px', background: editOk ? '#34C759' : 'linear-gradient(135deg,#1AABF0,#0A78B0)', color:'white', border:'none', borderRadius:14, fontSize:16, fontWeight:800, cursor: editSaving||editOk ? 'default' : 'pointer', fontFamily:'Sarabun,sans-serif', boxShadow:'0 4px 14px rgba(10,120,176,0.35)', opacity: editSaving ? 0.7 : 1, transition:'all .2s' }}
            >
              {editSaving ? 'กำลังอัปเดต...' : editOk ? 'อัปเดตสำเร็จ' : 'อัปเดตข้อมูล'}
            </button>
          </div>
        </div>
      )}
      {/* ── Call Action Sheet ── */}
      {showCallSheet && (
        <>
          <style>{`
            @keyframes callSheetIn {
              from { opacity:0; transform:scale(0.85); }
              to   { opacity:1; transform:scale(1); }
            }
            @keyframes callOverlayIn {
              from { opacity:0; }
              to   { opacity:1; }
            }
            .call-btn-phone {
              transition: background 0.15s, transform 0.1s;
            }
            .call-btn-phone:active {
              background: #E8F5FF !important;
              transform: scale(0.97);
            }
            .call-btn-cancel {
              transition: background 0.15s, transform 0.1s;
            }
            .call-btn-cancel:active {
              background: #F3F4F6 !important;
              transform: scale(0.97);
            }
          `}</style>
          <div
            style={{ position:'fixed', top:0, left:'50%', transform:'translateX(-50%)', width:'100%', maxWidth:414, height:'100vh', background:'rgba(0,0,0,0.5)', zIndex:10002, display:'flex', alignItems:'center', justifyContent:'center', padding:'0 28px', boxSizing:'border-box', animation:'callOverlayIn 0.2s ease both' }}
            onClick={() => { setShowCallSheet(false); onCallSheetChange?.(false); }}
          >
            <div onClick={e => e.stopPropagation()} style={{ width:'100%', background:'white', borderRadius:24, overflow:'hidden', boxShadow:'0 24px 64px rgba(0,0,0,0.3)', animation:'callSheetIn 0.28s cubic-bezier(0.34,1.56,0.64,1) both' }}>
              {/* Header */}
              <div style={{ padding:'24px 24px 16px', textAlign:'center', borderBottom:'1px solid #F0F2F5' }}>
                <div style={{ width:52, height:52, background:'linear-gradient(135deg,#34C759,#28A745)', borderRadius:16, display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 14px', boxShadow:'0 6px 18px rgba(40,167,69,0.35)' }}>
                  <MessageCircle size={24} color="white"/>
                </div>
                <div style={{ fontSize:20, fontWeight:800, color:'#1F2937', fontFamily:'Sarabun,sans-serif' }}>ติดต่อเรา</div>
              </div>

              {/* Phone button */}
              <div style={{ padding:'16px 20px 8px' }}>
                <button
                  className="call-btn-phone"
                  onClick={() => { setShowCallSheet(false); onCallSheetChange?.(false); window.location.href = 'tel:0000000000'; }}
                  style={{ width:'100%', padding:'16px', background:'linear-gradient(135deg,#1AABF0,#0A78B0)', border:'none', borderRadius:16, color:'white', fontSize:18, fontWeight:800, cursor:'pointer', fontFamily:'Sarabun,sans-serif', display:'flex', alignItems:'center', justifyContent:'center', gap:10, boxShadow:'0 4px 16px rgba(10,120,176,0.4)' }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.61 3.41 2 2 0 0 1 3.6 1.22h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.78a16 16 0 0 0 6.29 6.29l1.06-1.06a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
                  6767676767
                </button>
              </div>

              {/* Cancel button */}
              <div style={{ padding:'8px 20px 20px' }}>
                <button
                  className="call-btn-cancel"
                  onClick={() => { setShowCallSheet(false); onCallSheetChange?.(false); }}
                  style={{ width:'100%', padding:'14px', background:'#F5F7FA', border:'none', borderRadius:16, color:'#6B7280', fontSize:16, fontWeight:700, cursor:'pointer', fontFamily:'Sarabun,sans-serif' }}
                >
                  ยกเลิก
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}


// ── HOME GREETING COMPONENT (typewriter left→right) ──
function HomeGreeting() {
  const getGreeting = () => {
    const h = new Date().getHours();
    if (h >= 5  && h < 12) return 'Good morning ☀️';
    if (h >= 12 && h < 16) return 'Good afternoon 🌤️';
    if (h >= 16)            return 'Good evening 🌙';
    return 'Hello'; // 00:00–04:59
  };

  const full = getGreeting();
  const [displayed, setDisplayed] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    setDisplayed('');
    setDone(false);
    let i = 0;
    const timer = setInterval(() => {
      i++;
      setDisplayed(full.slice(0, i));
      if (i >= full.length) { clearInterval(timer); setDone(true); }
    }, 55); // ความเร็วต่อตัวอักษร (ms)
    return () => clearInterval(timer);
  }, [full]);

  return (
    <div style={{ marginBottom: 4 }}>
      <span style={{
        fontSize: 32,
        fontWeight: 800,
        color: 'white',
        letterSpacing: '-0.5px',
        lineHeight: 1.2,
        display: 'inline-block',
        minWidth: 10,
      }}>
        {displayed}
        {!done && (
          <span style={{
            display: 'inline-block',
            width: 2,
            height: '1em',
            background: 'white',
            marginLeft: 2,
            verticalAlign: 'middle',
            animation: 'blink 0.7s step-start infinite',
          }}/>
        )}
      </span>
      <style>{`@keyframes blink { 0%,100%{opacity:1} 50%{opacity:0} }`}</style>
    </div>
  );
}

export default function App() {
  const [authMode, setAuthMode]       = useState('signin');
  const [loggedInHn, setLoggedInHn]   = useState(null);
  const [patientData, setPatientData] = useState(null);
  const [booting, setBooting]         = useState(true);

  const [siUser, setSiUser]       = useState('');
  const [siPass, setSiPass]       = useState('');
  const [siShowPw, setSiShowPw]   = useState(false);
  const [siErr, setSiErr]         = useState('');
  const [siLoading, setSiLoading] = useState(false);

  const [suHn, setSuHn]           = useState('');
  const [suPass, setSuPass]       = useState('');
  const [suPass2, setSuPass2]     = useState('');
  const [suShowPw, setSuShowPw]   = useState(false);
  const [suErr, setSuErr]         = useState('');
  const [suLoading, setSuLoading] = useState(false);

  const [activeTab, setActiveTab]     = useState('home');
  const [selectedMed, setSelectedMed] = useState(null);
  const [selectedRouteLabel, setSelectedRouteLabel] = useState(''); // ✅ เก็บ routeLabel ของ slot ที่กด
  const [scanIsLate, setScanIsLate]   = useState(false);
  
  const [alerts, setAlerts]           = useState([]);
  
  // State สำหรับควบคุมการสลับการแจ้งเตือน
  const [activeAlertIndex, setActiveAlertIndex] = useState(0);

  // ── การแจ้งเตือน: อ่านค่าจาก localStorage (default = เปิด) ──
  const [notifEnabled, setNotifEnabled] = useState(() => {
    const saved = localStorage.getItem('mh_notif_enabled');
    return saved === null ? true : saved === 'true';
  });

  // State สำหรับตัวกรองวันที่หน้ารายการยา
  const [selectedDateFilter, setSelectedDateFilter] = useState('');

  // State สำหรับตัวกรองสถานะหน้าติดตามยา
  const [trackFilter, setTrackFilter] = useState(''); // '' = ทั้งหมด
  const [showNoScanMsg, setShowNoScanMsg] = useState(false); // popup เมื่อไม่มียาให้สแกน

  // State สำหรับ custom calendar ในหน้า medList
  const _today = new Date();
  const [calYear, setCalYear]   = useState(_today.getFullYear());
  const [calMonth, setCalMonth] = useState(_today.getMonth());
  const [showCal, setShowCal]   = useState(false);

  const [selectedScan, setSelectedScan] = useState(null);

  // State สำหรับหน้าประวัติการทานยา
  const [hSelDate, setHSelDate]   = useState('');
  const [hShowCal, setHShowCal]   = useState(false);
  const [hCalYear, setHCalYear]   = useState(new Date().getFullYear());
  const [hCalMonth, setHCalMonth] = useState(new Date().getMonth());

  // State สำหรับหน้า scanDetail (ต้องอยู่ระดับ top-level ตาม Rules of Hooks)
  const [sdSymptom, setSdSymptom]     = useState('');
  const [sdSaving, setSdSaving]       = useState(false);
  const [sdSaved, setSdSaved]         = useState(false);
  const [sdSavedTime, setSdSavedTime] = useState('');

  // ── Hide-on-scroll nav (Webtoon style) ──
  const [navVisible, setNavVisible] = useState(true);
  const lastScrollY = useRef(0);
  const scrollThreshold = 8;
  const scrollUnsubRef = useRef(null);

  // callback ref — ทำงานทุกครั้งที่ div ถูก mount/unmount (รวมตอน key เปลี่ยน)
  const appScrollRef = useCallback((el) => {
    // ถอด listener เก่าออกก่อน
    if (scrollUnsubRef.current) {
      scrollUnsubRef.current();
      scrollUnsubRef.current = null;
    }
    if (!el) return;
    const onScroll = () => {
      const current = el.scrollTop;
      const delta = current - lastScrollY.current;
      const atBottom = current + el.clientHeight >= el.scrollHeight - 10;
      if (atBottom) {
        // ถึงล่างสุด → โผล่ nav เสมอ
        setNavVisible(true);
      } else if (Math.abs(delta) > scrollThreshold) {
        setNavVisible(delta < 0 || current < 40);
      }
      lastScrollY.current = current;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    scrollUnsubRef.current = () => el.removeEventListener('scroll', onScroll);
  }, []);

  // reset nav เมื่อเปลี่ยน tab
  useEffect(() => {
    setNavVisible(true);
    lastScrollY.current = 0;
  }, [activeTab]);

  const { patient, meds, scans, loading, recordScan } = usePatient(loggedInHn);

  // ── ดึง medications master (มี field description) ──
  const [medicationsMaster, setMedicationsMaster] = useState([]);
  useEffect(() => {
    const token = getToken();
    if (!token) return;
    axios.get(`${API}/medications`, {
      headers: { Authorization: `Bearer ${token}`, 'ngrok-skip-browser-warning': 'true' }
    })
      .then(res => setMedicationsMaster(Array.isArray(res.data) ? res.data : (res.data?.medications || [])))
      .catch(err => console.warn('medications master fetch failed:', err));
  }, [loggedInHn]);

  // helper: หา description จาก medications master โดยจับคู่ code
  // medications master มี field: code, name, description
  // MedicineDetail มี field: medicineCode, medicineName
  const getMedDescriptionFromMaster = (med) => {
    const DEFAULT_DESC = 'ยาตามใบสั่งแพทย์ กรุณาปฏิบัติตามคำแนะนำของแพทย์หรือเภสัชกรอย่างเคร่งครัด';
    if (!med || !medicationsMaster.length) return DEFAULT_DESC;
    const medCode = (med.medicineCode || med.medCode || med.code || '').trim().toUpperCase();
    const matched = medicationsMaster.find(m =>
      (m.code || '').trim().toUpperCase() === medCode
    );
    if (matched?.description) return matched.description;
    const medName = (med.medicineName || med.full || '').toLowerCase().trim();
    if (medName) {
      const byName = medicationsMaster.find(m =>
        (m.name || '').toLowerCase().trim() === medName ||
        medName.startsWith((m.name || '').toLowerCase().trim())
      );
      if (byName?.description) return byName.description;
    }
    return DEFAULT_DESC;
  };

  // helper: หารูปภาพยาจาก medications master (base64) จับคู่ด้วย code
  const getMedImage = (med) => {
    if (!med || !medicationsMaster.length) return null;
    const medCode = (med.medicineCode || med.medCode || med.code || '').trim().toUpperCase();
    const matched = medicationsMaster.find(m =>
      (m.code || '').trim().toUpperCase() === medCode
    );
    if (matched?.image) return matched.image;
    // fallback: match ด้วยชื่อ
    const medName = (med.medicineName || med.full || '').toLowerCase().trim();
    if (medName) {
      const byName = medicationsMaster.find(m =>
        (m.name || '').toLowerCase().trim() === medName
      );
      if (byName?.image) return byName.image;
    }
    return null;
  };

  // helper: หารูปจาก code string โดยตรง (ใช้ใน scan history / scanDetail)
  const getMedImageByCode = (code) => {
    if (!code || !medicationsMaster.length) return null;
    const c = code.trim().toUpperCase();
    const matched = medicationsMaster.find(m => (m.code || '').trim().toUpperCase() === c);
    return matched?.image || null;
  };

  // ── เปลี่ยนสี #root ตามหน้าที่ active ──
  useEffect(() => {
    const root = document.getElementById('root');
    if (!root) return;
    if (activeTab === 'scan') {
      root.style.backgroundColor = 'black';
    } else if (activeTab === 'profile') {
      root.style.backgroundColor = '#F5F7FA';
    } else {
      root.style.backgroundColor = '';
    }
    return () => { root.style.backgroundColor = ''; };
  }, [activeTab]);

  // ── Cache ยาของวันนี้ไว้ใน localStorage ผูกกับ HN + วันที่ ──
  const todayKey = new Date().toISOString().split('T')[0];
  const cacheKey = loggedInHn ? `mh_today_meds_${loggedInHn}` : null;

  const [cachedTodayMeds, setCachedTodayMeds] = useState([]);

  // เมื่อ meds โหลดจาก API ให้ replace cache ด้วยข้อมูลใหม่ทั้งหมด (ไม่ merge)
  useEffect(() => {
    if (!meds || meds.length === 0 || !cacheKey) return;
    setCachedTodayMeds(meds);
    localStorage.setItem(cacheKey, JSON.stringify({ date: todayKey, meds }));
  }, [meds, cacheKey]);

  // ยาที่ใช้แสดงในหน้า track = ข้อมูลจาก API เท่านั้น
  const displayMeds = meds && meds.length > 0 ? meds : cachedTodayMeds;

  useEffect(() => {
    const token = getToken();
    if (!token) { setBooting(false); return; }
    axios.get(`${API}/me`, { headers: { Authorization: `Bearer ${token}`, 'ngrok-skip-browser-warning': 'true' } })
      .then(res => {
        setPatientData(res.data.patient); setLoggedInHn(res.data.user.hn);
        // เปิดแอปใหม่ → ถ้ามี PIN ให้ verify
        if (getPin()) { setPinStep('verify'); resetPin(); }
      })
      .catch(() => clearToken())
      .finally(() => setBooting(false));
  }, []);

  // ── ตรวจสอบว่า HN ยังมีอยู่ใน server → logout ทันทีถ้าถูกลบ ──
  useEffect(() => {
    if (!loggedInHn) return;

    const checkAlive = async () => {
      try {
        const token = getToken();
        if (!token) { handleLogout(); return; }
        const res = await axios.get(`${API}/me`, {
          headers: { Authorization: `Bearer ${token}`, 'ngrok-skip-browser-warning': 'true' }
        });
        if (!res.data?.user?.hn || res.data.user.hn !== loggedInHn) {
          handleLogout();
        }
      } catch (err) {
        if (err.response?.status === 401 || err.response?.status === 404) {
          handleLogout();
        }
      }
    };

    // ① polling ทุก 10 วินาที
    const interval = setInterval(checkAlive, 10000);

    // ② ตรวจทันทีเมื่อ user กลับมาที่แอป (Android/iOS background → foreground)
    const onVisible = () => { if (document.visibilityState === 'visible') checkAlive(); };
    document.addEventListener('visibilitychange', onVisible);

    // ③ ตรวจทันทีเมื่อ window ได้ focus (เว็บ)
    window.addEventListener('focus', checkAlive);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', checkAlive);
    };
  }, [loggedInHn]);

  // ── LOGIC สำหรับ Push Notification ──
  useEffect(() => {
    if (!meds || meds.length === 0) return;
    if (!notifEnabled) return; // ถ้าปิดแจ้งเตือน ไม่ต้อง schedule
    requestPermission().then(granted => {
      if (granted) scheduleMedNotifications(meds);
    });
  }, [meds, notifEnabled]);

  // ── LOGIC สำหรับการแจ้งเตือนตามเวลา ──
  useEffect(() => {
    if (!meds || meds.length === 0) return;

    const checkAlerts = () => {
      const now = new Date();
      const currentMinutes = now.getHours() * 60 + now.getMinutes();
      const todayStr = now.toDateString();

      const slots = [
        { id: 'เช้า', name: 'ช่วงเช้า', pre: 450, start: 480, end: 600 },
        { id: 'เที่ยง', name: 'ช่วงเที่ยง', pre: 690, start: 720, end: 840 },
        { id: 'เย็น', name: 'ช่วงเย็น', pre: 930, start: 960, end: 1080 },
        { id: 'ก่อนนอน', name: 'ช่วงก่อนนอน', pre: 1170, start: 1200, end: 1320 }
      ];

      const alertMap = {};

      meds.forEach(med => {
        const routeStr = med.route || '';
        
        slots.forEach(slot => {
          if (routeStr.includes(slot.id)) {
            const hasTaken = scans.some(scan => {
              const medName = (med.medicineName || '').toLowerCase().trim();
              const scanFull = (scan.medFull || '').toLowerCase().trim();
              const scanCode = (scan.medCode || '').toLowerCase().trim();
              const medCode = (med.medCode || med.medicineCode || med.code || '').toLowerCase().trim();
              const matchName = scanFull === medName || scanFull.includes(medName) || medName.includes(scanFull);
              const matchCode = medCode && scanCode && medCode === scanCode;
              const scanDate = new Date(scan.scannedAt);
              const isToday = scanDate.toDateString() === todayStr;
              // ✅ ถ้า scan มี slotKey → match ตรงๆ ไม่ข้าม slot
              if (scan.slotKey) {
                return (matchName || matchCode) && isToday && scan.slotKey === slot.id;
              }
              // fallback: scan เก่าที่ไม่มี slotKey → ใช้ time window เดิม
              const scanMins = scanDate.getHours() * 60 + scanDate.getMinutes();
              const slots4 = [450, 690, 930, 1170, 1440];
              const slotIdx4 = slots4.indexOf(slot.pre);
              const windowStart = slot.pre - 30;
              const windowEnd = slotIdx4 >= 0 && slotIdx4 < slots4.length - 1 ? slots4[slotIdx4 + 1] - 1 : 1440;
              const matchesTime = scanMins >= windowStart && scanMins <= windowEnd;
              return (matchName || matchCode) && isToday && matchesTime;
            });

            if (!hasTaken) {
              let type = null;
              if (currentMinutes >= slot.pre && currentMinutes < slot.start) {
                type = 'pre';
              } else if (currentMinutes >= slot.start && currentMinutes <= slot.end) {
                type = 'active';
              } else if (currentMinutes > slot.end) {
                type = 'missed';
              }

              if (type) {
                const key = `${type}-${slot.name}`;
                if (!alertMap[key]) {
                  alertMap[key] = { type, slotName: slot.name, meds: [] };
                }
                alertMap[key].meds.push(med.medicineName);
              }
            }
          }
        });
      });

      setAlerts(Object.values(alertMap));
    };

    checkAlerts();
    const timer = setInterval(checkAlerts, 60000);
    return () => clearInterval(timer);
  }, [meds, scans]);

  // ── Effect สำหรับสลับหน้าจอแจ้งเตือนทุก 10 วินาที ──
  useEffect(() => {
    if (alerts.length <= 1) {
      setActiveAlertIndex(0);
      return;
    }

    const interval = setInterval(() => {
      setActiveAlertIndex((prevIndex) => (prevIndex + 1) % alerts.length);
    }, 10000);

    return () => clearInterval(interval);
  }, [alerts]);

  // ปิด calendar + reset วันที่ทุกครั้งที่เปลี่ยนหน้า
  useEffect(() => {
    setShowCal(false);
    setHShowCal(false);
    if (activeTab === 'medList') setSelectedDateFilter('');
    if (activeTab === 'history') setHSelDate('');
    if (activeTab === 'track') setTrackFilter('');
  }, [activeTab]);

  const handleSignIn = async () => {
    setSiErr('');
    if (!siUser.trim() || !siPass) { setSiErr('กรุณากรอกเลขบัตรประชาชนและรหัสผ่าน'); return; }
    if (siUser.trim().length !== 13) { setSiErr('เลขบัตรประชาชนต้องมี 13 หลัก'); return; }
    setSiLoading(true);
    // ── clear ข้อมูลเก่าก่อน login ใหม่ ──
    setPatientData(null); setLoggedInHn(null); setCachedTodayMeds([]); setAlerts([]); setActiveAlertIndex(0);
    try {
      const res = await axios.post(`${API}/login`, { pid: siUser.trim(), password: siPass }, { headers: { 'ngrok-skip-browser-warning': 'true' } });
      saveToken(res.data.token); setPatientData(res.data.patient); setLoggedInHn(res.data.user.hn); setActiveTab('home');
      afterLogin(false);
    } catch (err) { setSiErr(err.response?.data?.error || 'เข้าสู่ระบบไม่สำเร็จ'); }
    finally { setSiLoading(false); }
  };

  const handleSignUp = async () => {
    setSuErr('');
    if (!suHn.trim()) { setSuErr('กรุณากรอกเลขบัตรประชาชน'); return; }
    if (suHn.trim().length !== 13) { setSuErr('เลขบัตรประชาชนต้องมี 13 หลัก'); return; }
    if (!suPass || suPass.length < 4) { setSuErr('รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร'); return; }
    if (suPass !== suPass2) { setSuErr('รหัสผ่านไม่ตรงกัน'); return; }
    setSuLoading(true);
    try {
      const res = await axios.post(`${API}/register`, { pid: suHn.trim(), password: suPass }, { headers: { 'ngrok-skip-browser-warning': 'true' } });
      saveToken(res.data.token); setPatientData(res.data.patient); setLoggedInHn(res.data.user.hn); setActiveTab('home');
      afterLogin(true);
    } catch (err) { setSuErr(err.response?.data?.error || 'สมัครสมาชิกไม่สำเร็จ'); }
    finally { setSuLoading(false); }
  };

  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [callSheetOpen, setCallSheetOpen] = useState(false);

  // ── profilePhoto ระดับ App เพื่อ sync กับหน้า Home ──
  const [appProfilePhoto, setAppProfilePhoto] = useState(null);
  useEffect(() => { setAppProfilePhoto(patient?.profilePhoto || null); }, [patient?.hn, patient?.profilePhoto]);

  // ── PIN SYSTEM ──
  const PIN_KEY = 'mh_pin';
  const getPin = () => localStorage.getItem(PIN_KEY);
  const savePin = (p) => localStorage.setItem(PIN_KEY, p);
  const clearPin = () => localStorage.removeItem(PIN_KEY);

  // pinStep: 'ask' | 'set1' | 'set2' | 'verify' | null
  const [pinStep, setPinStep]         = useState(null);
  const [pinInput, setPinInput]       = useState('');
  const [pinFirst, setPinFirst]       = useState('');
  const [pinErr, setPinErr]           = useState('');
  const [isNewLogin, setIsNewLogin]   = useState(false);
  const [showForgotPin, setShowForgotPin] = useState(false);

  const resetPin = () => { setPinInput(''); setPinErr(''); };

  const handlePinPress = (val) => {
    if (pinInput.length >= 6) return;
    const next = pinInput + val;
    setPinInput(next);
    setPinErr('');

    if (next.length === 6) {
      setTimeout(() => {
        if (pinStep === 'set1') {
          setPinFirst(next);
          setPinInput('');
          setPinStep('set2');
        } else if (pinStep === 'set2') {
          if (next === pinFirst) {
            savePin(next);
            setPinStep(null);
            resetPin();
          } else {
            setPinErr('รหัส PIN ไม่ตรงกัน กรุณาลองใหม่');
            setPinInput('');
            setPinStep('set1');
            setPinFirst('');
          }
        } else if (pinStep === 'verify') {
          if (next === getPin()) {
            setPinStep(null);
            resetPin();
          } else {
            setPinErr('รหัส PIN ไม่ถูกต้อง กรุณาลองใหม่');
            setPinInput('');
          }
        }
      }, 200);
    }
  };

  // หลัง login/signup สำเร็จ → ถ้าเป็น login ใหม่ให้ถาม PIN
  const afterLogin = (isNew = false) => {
    setIsNewLogin(isNew);
    if (isNew) {
      setPinStep('ask');
    } else {
      // login ครั้งต่อไป → ถ้ามี PIN ให้ verify
      if (getPin()) {
        setPinStep('verify');
        resetPin();
      } else {
        setPinStep(null);
      }
    }
  };

  const handleLogout = () => {
    clearToken(); clearPin(); setLoggedInHn(null); setPatientData(null);
    setCachedTodayMeds([]); setAlerts([]); setActiveAlertIndex(0);
    setSiUser(''); setSiPass(''); setSiErr(''); setActiveTab('home');
    setSuHn(''); setSuPass(''); setSuPass2(''); setSuErr(''); setAuthMode('signin');
    setPinStep(null); resetPin();
  };

  if (booting) return (
    <div style={{ display:'flex',alignItems:'center',justifyContent:'center',height:'100vh',background:'linear-gradient(160deg,#1AABF0,#0A78B0)' }}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      <div style={{ textAlign:'center',color:'white' }}>
        <div style={{ width:52,height:52,border:'3px solid rgba(255,255,255,.25)',borderTopColor:'white',borderRadius:'50%',animation:'spin .75s linear infinite',margin:'0 auto 14px' }}/>
        <p style={{ fontSize:14,opacity:.8,fontFamily:'Sarabun,sans-serif' }}>กำลังโหลด...</p>
      </div>
    </div>
  );

  // ── PIN SCREENS ──
  if (pinStep === 'ask') return (
    <div style={{ display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',height:'100vh',background:'linear-gradient(160deg,#1AABF0,#0A78B0)',padding:'0 28px',position:'relative',overflow:'hidden' }}>
      <style>{`
        @keyframes pinAskIn {
          from { opacity:0; transform:translateY(32px) scale(0.96); }
          to   { opacity:1; transform:translateY(0) scale(1); }
        }
        @keyframes pinBgPulse {
          0%,100% { transform: scale(1); }
          50%      { transform: scale(1.06); }
        }
      `}</style>
      {/* Decorative blobs */}
      <div style={{ position:'absolute',width:320,height:320,borderRadius:'50%',background:'rgba(255,255,255,0.09)',top:-110,right:-90,pointerEvents:'none',animation:'pinBgPulse 8s ease-in-out infinite' }}/>
      <div style={{ position:'absolute',width:200,height:200,borderRadius:'50%',background:'rgba(255,255,255,0.06)',bottom:-70,left:-70,pointerEvents:'none',animation:'pinBgPulse 10s ease-in-out infinite reverse' }}/>
      <div style={{ position:'absolute',width:90,height:90,borderRadius:'50%',background:'rgba(255,255,255,0.07)',top:'40%',left:-30,pointerEvents:'none' }}/>

      {/* App logo above card */}
      <div style={{ marginBottom:24,textAlign:'center',position:'relative',zIndex:1,animation:'pinAskIn .5s cubic-bezier(.34,1.56,.64,1) both' }}>
        <div style={{ width:72,height:72,background:'white',borderRadius:'22px',margin:'0 auto 14px',display:'flex',alignItems:'center',justifyContent:'center',boxShadow:'0 12px 36px rgba(0,60,140,0.22)' }}>
          <Heart color="#1AABF0" size={36} fill="#1AABF0"/>
        </div>
        <h1 style={{ color:'white',fontSize:28,fontWeight:800,letterSpacing:'-0.5px',margin:0 }}>Myhealth</h1>
      </div>

      {/* White card */}
      <div style={{ background:'white',borderRadius:24,padding:'28px 24px',width:'100%',boxShadow:'0 20px 60px rgba(0,60,140,0.22)',position:'relative',zIndex:1,animation:'pinAskIn .55s cubic-bezier(.34,1.56,.64,1) .08s both' }}>
        <div style={{ textAlign:'center',marginBottom:22 }}>
          <div style={{ width:54,height:54,background:'#1AABF0',borderRadius:'16px',margin:'0 auto 14px',display:'flex',alignItems:'center',justifyContent:'center',boxShadow:'0 6px 16px rgba(26,171,240,0.38)' }}>
            <Lock color="white" size={26}/>
          </div>
          <h2 style={{ fontSize:20,fontWeight:800,color:'#1F2937',margin:'0 0 8px' }}>ตั้งรหัส PIN</h2>
          <p style={{ fontSize:14,color:'#6B7280',margin:0,lineHeight:1.6 }}>ต้องการตั้งรหัส PIN 6 หลัก<br/>เพื่อความปลอดภัยมั้ย?</p>
        </div>
        <button onClick={() => { setPinStep('set1'); resetPin(); }}
          style={{ width:'100%',padding:'15px',background:'#1AABF0',color:'white',border:'none',borderRadius:14,fontSize:18,fontWeight:800,cursor:'pointer',marginBottom:12,boxShadow:'0 6px 18px rgba(26,171,240,0.4)',fontFamily:'Sarabun,sans-serif',transition:'transform .1s,opacity .1s' }}
          onMouseDown={e=>e.currentTarget.style.transform='scale(0.97)'} onMouseUp={e=>e.currentTarget.style.transform='scale(1)'}>
          ตั้งรหัส PIN
        </button>
        <button onClick={() => { clearPin(); setPinStep(null); }}
          style={{ width:'100%',padding:'15px',background:'#F0F9FF',color:'#1AABF0',border:'none',borderRadius:14,fontSize:18,fontWeight:700,cursor:'pointer',fontFamily:'Sarabun,sans-serif',transition:'transform .1s' }}
          onMouseDown={e=>e.currentTarget.style.transform='scale(0.97)'} onMouseUp={e=>e.currentTarget.style.transform='scale(1)'}>
          ข้ามไปก่อน
        </button>
      </div>

      <p style={{ color:'rgba(255,255,255,0.55)',fontSize:14,marginTop:22,position:'relative',zIndex:1 }}>© 2025 Myhealth System</p>
    </div>
  );

  if (pinStep === 'set1' || pinStep === 'set2' || pinStep === 'verify') {
    const titles = {
      set1: 'ตั้งรหัส PIN ใหม่',
      set2: 'ยืนยันรหัส PIN',
      verify: 'กรอกรหัส PIN',
    };
    const subs = {
      set1: 'กรอกรหัส PIN 6 หลักที่ต้องการ',
      set2: 'กรอกรหัส PIN อีกครั้งเพื่อยืนยัน',
      verify: 'กรอกรหัส PIN เพื่อเข้าใช้งาน',
    };
    return (
      <div style={{ display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',height:'100vh',background:'linear-gradient(160deg,#1AABF0,#0A78B0)',padding:'0 28px',position:'relative',overflow:'hidden' }}>
        <style>{`
          @keyframes pinSlideUp {
            from { opacity:0; transform:translateY(28px); }
            to   { opacity:1; transform:translateY(0); }
          }
          @keyframes pinBlobDrift {
            0%,100% { transform:translate(0,0); }
            50%      { transform:translate(12px,-14px); }
          }
          @keyframes dotPop {
            0%   { transform:scale(1); }
            40%  { transform:scale(1.45); }
            100% { transform:scale(1); }
          }
          @keyframes pinShake {
            0%,100% { transform:translateX(0); }
            20%  { transform:translateX(-8px); }
            40%  { transform:translateX(8px); }
            60%  { transform:translateX(-5px); }
            80%  { transform:translateX(5px); }
          }
          .pin-key { transition:transform .08s,background .1s; }
          .pin-key:active { transform:scale(0.91) !important; }
        `}</style>

        {/* Blobs */}
        <div style={{ position:'absolute',width:320,height:320,borderRadius:'50%',background:'rgba(255,255,255,0.09)',top:-110,right:-90,pointerEvents:'none',animation:'pinBlobDrift 9s ease-in-out infinite' }}/>
        <div style={{ position:'absolute',width:200,height:200,borderRadius:'50%',background:'rgba(255,255,255,0.06)',bottom:-70,left:-70,pointerEvents:'none',animation:'pinBlobDrift 12s ease-in-out infinite reverse' }}/>
        <div style={{ position:'absolute',width:80,height:80,borderRadius:'50%',background:'rgba(255,255,255,0.07)',top:'36%',left:-24,pointerEvents:'none' }}/>

        {/* Logo */}
        <div style={{ marginBottom:20,textAlign:'center',position:'relative',zIndex:1,animation:'pinSlideUp .4s ease both' }}>
          <div style={{ width:66,height:66,background:'white',borderRadius:'20px',margin:'0 auto 12px',display:'flex',alignItems:'center',justifyContent:'center',boxShadow:'0 12px 34px rgba(0,60,140,0.22)' }}>
            <Lock color="#1a1a1a" size={30}/>
          </div>
          <h2 style={{ color:'white',fontSize:22,fontWeight:800,margin:'0 0 4px',letterSpacing:'-0.3px' }}>{titles[pinStep]}</h2>
          <p style={{ color:'rgba(255,255,255,0.75)',fontSize:14,margin:0 }}>{subs[pinStep]}</p>
        </div>

        {/* White card */}
        <div style={{ background:'white',borderRadius:24,padding:'26px 22px 22px',width:'100%',boxShadow:'0 20px 60px rgba(0,60,140,0.22)',position:'relative',zIndex:1,animation:'pinSlideUp .44s ease .06s both' }}>

          {/* PIN dots */}
          <div style={{ display:'flex',gap:14,justifyContent:'center',marginBottom:14 }}>
            {[0,1,2,3,4,5].map(i => (
              <div key={i} style={{
                width:16,height:16,borderRadius:'50%',
                background: i < pinInput.length ? '#1AABF0' : '#E5E7EB',
                boxShadow: i < pinInput.length ? '0 2px 8px rgba(26,171,240,0.45)' : 'none',
                transition:'background .15s,box-shadow .15s',
                animation: i === pinInput.length - 1 && pinInput.length > 0 ? 'dotPop .2s ease' : 'none',
              }}/>
            ))}
          </div>

          {/* Error */}
          <div style={{ minHeight:28,display:'flex',alignItems:'center',justifyContent:'center',marginBottom:10 }}>
            {pinErr
              ? <p style={{ color:'#EF4444',fontSize:14,fontWeight:700,margin:0,textAlign:'center',animation:'pinShake .35s ease' }}>{pinErr}</p>
              : null
            }
          </div>

          {/* Keypad */}
          <div style={{ display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:10 }}>
            {[1,2,3,4,5,6,7,8,9,'',0,'⌫'].map((val,i) => (
              <button key={i}
                className="pin-key"
                onClick={() => {
                  if (val === '⌫') { setPinInput(p => p.slice(0,-1)); setPinErr(''); }
                  else if (val !== '') handlePinPress(String(val));
                }}
                style={{
                  height:62,borderRadius:18,border:'none',
                  fontSize: val==='⌫' ? 20 : 22,fontWeight:700,
                  fontFamily:'Sarabun,sans-serif',
                  cursor: val==='' ? 'default' : 'pointer',
                  background: val==='' ? 'transparent' : val==='⌫' ? '#FEE2E2' : '#F0F9FF',
                  color: val==='⌫' ? '#DC2626' : val==='' ? 'transparent' : '#0E5A8A',
                  boxShadow: val==='' ? 'none' : '0 2px 6px rgba(0,0,0,0.07)',
                }}
              >{val}</button>
            ))}
          </div>

        </div>

        {/* ปุ่มลืม PIN อยู่ใต้ card - แสดงเฉพาะเมื่อใส่ผิด */}
        {pinStep === 'verify' && pinErr && (
          <button
            onClick={() => setShowForgotPin(true)}
            style={{ marginTop:14,background:'none',border:'none',fontSize:14,fontWeight:700,color:'rgba(255,255,255,0.85)',cursor:'pointer',fontFamily:'Sarabun,sans-serif',position:'relative',zIndex:1,animation:'pinSlideUp .3s ease both',textDecoration:'underline',textUnderlineOffset:3 }}>
            ลืมรหัส PIN ใช่ไหม?
          </button>
        )}

        <p style={{ color:'rgba(255,255,255,0.5)',fontSize:14,marginTop:pinErr?12:20,position:'relative',zIndex:1 }}>© 2025 Myhealth System</p>

        {/* Forgot PIN Modal — กลางจอ เหมือน logout modal */}
        {showForgotPin && (
          <div style={{ position:'absolute',inset:0,background:'rgba(0,0,0,0.5)',display:'flex',alignItems:'center',justifyContent:'center',padding:'0 28px',zIndex:9999,backdropFilter:'blur(3px)' }}>
            <div style={{ background:'white',borderRadius:24,padding:'28px 22px',width:'100%',textAlign:'center',boxShadow:'0 20px 60px rgba(0,0,0,0.3)',animation:'pinSlideUp .28s cubic-bezier(.22,1,.36,1) both' }}>
              <div style={{ width:56,height:56,background:'#FEF3C7',borderRadius:'50%',display:'flex',alignItems:'center',justifyContent:'center',margin:'0 auto 14px',boxShadow:'0 4px 14px rgba(251,191,36,0.25)' }}>
                <span style={{ fontSize:26 }}>🔑</span>
              </div>
              <h3 style={{ fontSize:20,fontWeight:800,color:'#1F2937',marginBottom:8 }}>รีเซ็ตรหัส PIN</h3>
              <p style={{ fontSize:14,color:'#6B7280',marginBottom:22,lineHeight:1.6 }}>คุณต้องการเปลี่ยนไปใช้รหัสใหม่ใช่ไหม?</p>
              <div style={{ display:'flex',gap:10 }}>
                <button
                  onClick={() => setShowForgotPin(false)}
                  style={{ flex:1,padding:'13px',background:'#F3F4F6',color:'#374151',border:'none',borderRadius:14,fontSize:16,fontWeight:700,cursor:'pointer',fontFamily:'Sarabun,sans-serif' }}>
                  ไว้ก่อน
                </button>
                <button
                  onClick={() => { setShowForgotPin(false); setPinErr(''); setPinInput(''); setPinFirst(''); setPinStep('set1'); }}
                  style={{ flex:1,padding:'13px',background:'linear-gradient(135deg,#F59E0B,#D97706)',color:'white',border:'none',borderRadius:14,fontSize:16,fontWeight:700,cursor:'pointer',fontFamily:'Sarabun,sans-serif',boxShadow:'0 4px 14px rgba(217,119,6,0.38)' }}>
                  ยืนยัน
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── ถ้า login แล้วแต่ patient ยังโหลดไม่เสร็จ → แสดง spinner แทนหน้าว่าง ──
  if (loggedInHn && !patient && loading) return (
    <div style={{ display:'flex',alignItems:'center',justifyContent:'center',height:'100vh',background:'linear-gradient(160deg,#1AABF0,#0A78B0)' }}>
      <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
      <div style={{ textAlign:'center',color:'white' }}>
        <div style={{ width:52,height:52,border:'3px solid rgba(255,255,255,.25)',borderTopColor:'white',borderRadius:'50%',animation:'spin .75s linear infinite',margin:'0 auto 14px' }}/>
        <p style={{ fontSize:14,opacity:.8,fontFamily:'Sarabun,sans-serif' }}>กำลังโหลดข้อมูล...</p>
      </div>
    </div>
  );

  if (!loggedInHn || !patient) return (
    <div className="login-screen">
      <div style={{ position:'absolute',width:280,height:280,borderRadius:'50%',background:'rgba(255,255,255,0.10)',top:-90,right:-70,pointerEvents:'none' }}/>
      <div style={{ position:'absolute',width:180,height:180,borderRadius:'50%',background:'rgba(255,255,255,0.07)',bottom:-50,left:-50,pointerEvents:'none' }}/>
      <div style={{ position:'absolute',width:100,height:100,borderRadius:'50%',background:'rgba(255,255,255,0.08)',top:'38%',left:-30,pointerEvents:'none' }}/>

      <div style={{ marginBottom:'24px',textAlign:'center',position:'relative',zIndex:1 }}>
        <div style={{ width:80,height:80,background:'white',borderRadius:'26px',margin:'0 auto 16px',display:'flex',alignItems:'center',justifyContent:'center',boxShadow:'0 10px 32px rgba(0,90,160,0.22)' }}>
          <Heart color="#1AABF0" size={42} fill="#1AABF0" />
        </div>
        <h1 style={{ fontSize:'34px',fontWeight:'800',letterSpacing:'-0.5px',textShadow:'0 2px 8px rgba(0,0,0,0.1)' }}>Myhealth</h1>
      </div>

      <div style={{ display:'flex',background:'rgba(255,255,255,0.18)',borderRadius:'14px',padding:'4px',marginBottom:'20px',width:'100%',gap:'4px',position:'relative',zIndex:1 }}>
        {[['signin','เข้าสู่ระบบ'],['signup','สมัครสมาชิก']].map(([mode, label]) => (
          <button key={mode} onClick={() => { setAuthMode(mode); setSiErr(''); setSuErr(''); }} style={{ flex:1,height:'40px',border:'none',borderRadius:'10px',fontFamily:'Sarabun,sans-serif',fontSize:'14px',fontWeight:'700',cursor:'pointer',transition:'all .2s',background:authMode===mode?'white':'transparent',color:authMode===mode?'#0E8AC5':'rgba(255,255,255,0.9)',boxShadow:authMode===mode?'0 2px 8px rgba(0,0,0,0.12)':'none' }}>{label}</button>
        ))}
      </div>

      {authMode === 'signin' && (
        <div className="login-card">
          <div style={{ marginBottom:'22px',textAlign:'center' }}>
            <div style={{ width:50,height:50,background:'#1AABF0',borderRadius:'14px',margin:'0 auto 16px',display:'flex',alignItems:'center',justifyContent:'center',boxShadow:'0 4px 12px rgba(26,171,240,0.4)' }}><Lock color="white" size={24}/></div>
            <h3 style={{ fontSize:'24px',fontWeight:'800',color:'#1F2937' }}>Log In</h3>
          </div>
          <div style={{ position:'relative',marginBottom:'12px',display:'flex',alignItems:'center' }}>
            <User size={16} style={{ position:'absolute',left:13,color:'#333',zIndex:1 }}/>
            <input className="input-field" style={{ paddingLeft:'40px',marginBottom:0,flex:1 }} placeholder="เลขบัตรประชาชน 13 หลัก" inputMode="numeric" maxLength={13} value={siUser} onChange={e => { setSiUser(e.target.value.replace(/\D/g,'')); setSiErr(''); }} onKeyDown={e => e.key==='Enter'&&handleSignIn()}/>
          </div>
          <div style={{ position:'relative',marginBottom:'8px',display:'flex',alignItems:'center' }}>
            <Lock size={16} style={{ position:'absolute',left:13,color:'#333',zIndex:1 }}/>
            <input className="input-field" style={{ paddingLeft:'40px',paddingRight:'44px',marginBottom:0,flex:1 }} type={siShowPw?'text':'password'} placeholder="รหัสผ่าน" value={siPass} onChange={e => { setSiPass(e.target.value); setSiErr(''); }} onKeyDown={e => e.key==='Enter'&&handleSignIn()}/>
            <button onClick={() => setSiShowPw(!siShowPw)} style={{ position:'absolute',right:12,background:'none',border:'none',cursor:'pointer',color:'#333',display:'flex',padding:'4px' }}>{siShowPw?<EyeOff size={16}/>:<Eye size={16}/>}</button>
          </div>
          {siErr && <div style={{ background:'#E0F5FD',border:'1px solid #1AABF0',borderRadius:'10px',padding:'9px 12px',fontSize:'13px',color:'#0E6A96',marginBottom:'10px',display:'flex',alignItems:'center',gap:'7px' }}><AlertCircle size={14}/>{siErr}</div>}
          <button className="btn-login" onClick={handleSignIn} disabled={siLoading} style={{ marginTop:'8px' }}>{siLoading?'กำลังเข้าสู่ระบบ...':'เข้าสู่ระบบ'}</button>
        </div>
      )}

      {authMode === 'signup' && (
        <div className="login-card">
          <div style={{ marginBottom:'22px',textAlign:'center' }}>
            <div style={{ width:50,height:50,background:'#1AABF0',borderRadius:'14px',margin:'0 auto 16px',display:'flex',alignItems:'center',justifyContent:'center',boxShadow:'0 4px 12px rgba(26,171,240,0.4)' }}><UserPlus color="white" size={24}/></div>
            <h3 style={{ fontSize:'24px',fontWeight:'800',color:'#1F2937' }}>Register</h3>
          </div>
          <div style={{ background:'#E0F5FD',border:'1px solid #1AABF0',borderRadius:'10px',padding:'10px 12px',fontSize:'12px',color:'#0E6A96',marginBottom:'16px',lineHeight:'1.6',display:'flex',gap:'8px' }}>
            <AlertCircle size={14} style={{ flexShrink:0,marginTop:'2px' }}/><span>ใช้เลขบัตรประชาชน 13 หลัก ที่ลงทะเบียนกับแพทย์ หากไม่ทราบกรุณาติดต่อเจ้าหน้าที่</span>
          </div>
          <div style={{ position:'relative',marginBottom:'12px',display:'flex',alignItems:'center' }}>
            <IdCard size={16} style={{ position:'absolute',left:13,color:'#333',zIndex:1 }}/>
            <input className="input-field" style={{ paddingLeft:'40px',marginBottom:0,flex:1 }} placeholder="เลขบัตรประชาชน 13 หลัก" inputMode="numeric" maxLength={13} value={suHn} onChange={e => { setSuHn(e.target.value.replace(/\D/g,'')); setSuErr(''); }}/>
          </div>
          <div style={{ position:'relative',marginBottom:'12px',display:'flex',alignItems:'center' }}>
            <Lock size={16} style={{ position:'absolute',left:13,color:'#333',zIndex:1 }}/>
            <input className="input-field" style={{ paddingLeft:'40px',paddingRight:'44px',marginBottom:0,flex:1 }} type={suShowPw?'text':'password'} placeholder="ตั้งรหัสผ่าน" value={suPass} onChange={e => { setSuPass(e.target.value); setSuErr(''); }}/>
            <button onClick={() => setSuShowPw(!siShowPw)} style={{ position:'absolute',right:12,background:'none',border:'none',cursor:'pointer',color:'#333',display:'flex',padding:'4px' }}>{suShowPw?<EyeOff size={16}/>:<Eye size={16}/>}</button>
          </div>
          <div style={{ position:'relative',marginBottom:'8px',display:'flex',alignItems:'center' }}>
            <Lock size={16} style={{ position:'absolute',left:13,color:'#333',zIndex:1 }}/>
            <input className="input-field" style={{ paddingLeft:'40px',marginBottom:0,flex:1 }} type={suShowPw?'text':'password'} placeholder="ยืนยันรหัสผ่าน" value={suPass2} onChange={e => { setSuPass2(e.target.value); setSuErr(''); }}/>
          </div>
          {suPass2 && suPass===suPass2 && <p style={{ fontSize:'11px',color:'#16A34A',marginBottom:'6px',fontWeight:'600' }}>✓ รหัสผ่านตรงกัน</p>}
          {suPass2 && suPass!==suPass2 && <p style={{ fontSize:'11px',color:'#EF4444',marginBottom:'6px' }}>⚠ รหัสผ่านไม่ตรงกัน</p>}
          {suErr && <div style={{ background:'#FEE2E2',border:'1px solid #FCA5A5',borderRadius:'10px',padding:'9px 12px',fontSize:'13px',color:'#991B1B',marginBottom:'10px',display:'flex',alignItems:'center',gap:'7px' }}><AlertCircle size={14}/>{suErr}</div>}
          <button className="btn-login" onClick={handleSignUp} disabled={suLoading} style={{ marginTop:'8px' }}>{suLoading?'กำลังสมัครสมาชิก...':'สมัครสมาชิก'}</button>
        </div>
      )}
      <p style={{ fontSize:'11px',opacity:0.65,marginTop:'20px',position:'relative',zIndex:1 }}>© 2025 Myhealth System</p>
    </div>
  );

  const renderContent = () => {
    const stripDose = (name) => name ? name.replace(/\s*\d+(\.\d+)?\s*(mg|mcg|g|ml|%)?$/i, '').trim() : '';
    switch (activeTab) {
      case 'home': return (
        <div style={{ margin:'-20px', padding:'0 20px 20px', minHeight:'100vh', background:'white' }}>
          <div style={{ background:'linear-gradient(135deg,#1AABF0 0%,#0A78B0 100%)',color:'white',padding:'24px 20px 28px',margin:'0 -20px 0',position:'relative',overflow:'hidden',borderRadius:'0 0 28px 28px' }}>
            <div style={{ position:'absolute',width:200,height:200,borderRadius:'50%',background:'rgba(255,255,255,0.08)',top:-70,right:-50,pointerEvents:'none' }}/>
            <div style={{ position:'absolute',width:120,height:120,borderRadius:'50%',background:'rgba(255,255,255,0.06)',bottom:-40,left:10,pointerEvents:'none' }}/>
            <div style={{ display:'flex',justifyContent:'space-between',alignItems:'flex-start',position:'relative',zIndex:1 }}>
              <div>
                <HomeGreeting />
                <div style={{ fontSize:26,fontWeight:600,letterSpacing:'-0.2px',lineHeight:1.3,color:'white',opacity:0.92 }}>คุณ {patient.name}</div>
              </div>
              <div style={{ width:60,height:60,borderRadius:'50%',flexShrink:0,overflow:'hidden',border:'3px solid white',background:'rgba(255,255,255,0.22)',display:'flex',alignItems:'center',justifyContent:'center',boxShadow:'0 2px 10px rgba(0,0,0,0.18)' }} onClick={() => setActiveTab('profile')} >
                {appProfilePhoto
                  ? <img src={appProfilePhoto} alt="profile" style={{ width:'100%',height:'100%',objectFit:'cover' }}/>
                  : <span style={{ color:'white',fontWeight:800,fontSize:17 }}>{patient.initials||patient.name?.[0]?.toUpperCase()}</span>
                }
              </div>
            </div>
            <div style={{ display:'flex',gap:7,marginTop:14,flexWrap:'wrap',position:'relative',zIndex:1 }}>
              {[
                patient.blood ? [<Heart key="h" size={10} fill="white" color="white"/>, patient.blood] : null,
                patient.age   ? [null, `อายุ ${patient.age} ปี`] : null,
                patient.rights && patient.rights !== '-' ? [null, patient.rights] : null,
              ].filter(Boolean).map(([icon,text],i) => (
                <div key={i} style={{ background:'rgba(255,255,255,0.18)',borderRadius:20,padding:'4px 10px',fontSize:14,display:'flex',alignItems:'center',gap:4 }}>
                  {icon}{text}
                </div>
              ))}
            </div>
          </div>

          <div style={{ padding:'14px 0 0' }}>
            {/* ── ส่วนแจ้งเตือนใหม่: แสดงสลับกันพร้อมลูกเล่น ── */}
            {alerts.length > 0 && (
              <div 
                key={activeAlertIndex} // Trigger animation
                style={{
                  background: alerts[activeAlertIndex].type === 'missed' ? 'linear-gradient(135deg,#FF5A5A,#FF3B30)' :
                              alerts[activeAlertIndex].type === 'active' ? 'linear-gradient(135deg,#34C759,#28A745)' :
                              'linear-gradient(135deg,#F59E0B,#D97706)',
                  color:'white',
                  padding:'10px 14px',
                  borderRadius:14,
                  display:'flex',
                  alignItems:'center',
                  gap:10,
                  boxShadow:'0 4px 12px rgba(0,0,0,0.10)',
                  marginBottom:10,
                  lineHeight:1.4,
                  position: 'relative',
                  overflow: 'hidden',
                  animation: 'slideInRight 0.4s ease-out'
                }}
              >
                <AlertCircle size={16} style={{ flexShrink: 0 }}/>
                <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 16, fontWeight: 700 }}>
                      {alerts[activeAlertIndex].type === 'missed' && `เกินเวลา — ยังไม่ทานยา${alerts[activeAlertIndex].slotName}`}
                      {alerts[activeAlertIndex].type === 'pre' && `เตรียมตัว — ทานยา${alerts[activeAlertIndex].slotName}`}
                      {alerts[activeAlertIndex].type === 'active' && `ถึงเวลา — ทานยา${alerts[activeAlertIndex].slotName}`}
                    </span>
                    {alerts.length > 1 && (
                      <span style={{ fontSize:14, opacity: 0.7, background: 'rgba(0,0,0,0.1)', padding: '2px 6px', borderRadius: 8 }}>
                        {activeAlertIndex + 1}/{alerts.length}
                      </span>
                    )}
                  </div>
                  <span style={{ fontSize:14, fontWeight: 400, opacity: 0.88, marginTop: 2 }}>
                    {alerts[activeAlertIndex].meds.map(n => stripDose(n)).join(', ')}
                  </span>
                </div>
                {/* Progress Bar ด้านล่าง */}
                {alerts.length > 1 && (
                  <div style={{ position: 'absolute', bottom: 0, left: 0, height: 2, background: 'rgba(255,255,255,0.3)', animation: 'progress 10s linear' }} />
                )}
              </div>
            )}

            {/* ── เมนูหลัก ── */}
            <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:10,marginTop:6 }}>
              <span style={{ fontSize:16,fontWeight:800,color:'#1F2937' }}>เมนูหลัก</span>
            </div>
           <div onClick={() => setActiveTab('medList')} style={{ background:'linear-gradient(135deg,#1AABF0,#0E8AC5)',borderRadius:18,padding:'16px 18px',cursor:'pointer',boxShadow:'0 4px 16px rgba(26,171,240,0.35)',marginBottom:10,display:'flex',alignItems:'center',gap:14,border:'none',position:'relative',overflow:'hidden' }}>
  
  {/* วงกลมตกแต่ง */}
  <div style={{ position:'absolute',width:120,height:120,background:'rgba(255,255,255,0.1)',borderRadius:'50%',top:-40,right:60,pointerEvents:'none' }}/>
  <div style={{ position:'absolute',width:80,height:80,background:'rgba(255,255,255,0.08)',borderRadius:'50%',bottom:-30,right:20,pointerEvents:'none' }}/>

  {/* รูปหมอ */}
  <img src={Img} alt="doctor" style={{ width:90,height:90,objectFit:'contain',flexShrink:0,marginBottom:-10,alignSelf:'flex-end' }}/>

  {/* ข้อความ — เปลี่ยนสีเป็นขาว */}
  <div style={{ flex:1 }}>
    <div style={{ fontSize:20,fontWeight:800,color:'white',marginBottom:4 }}>รายการยาที่ได้รับ</div>
    <div style={{ fontSize:16,color:'rgba(255, 255, 255, 0.94)',lineHeight:1.5 }}>แสดงยาทั้งหมดพร้อมรายละเอียด</div>
  </div>

  {/* ลูกศร */}
  <div style={{ width:32,height:32,background:'rgba(255,255,255,0.2)',borderRadius:'50%',display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0 }}>
  <ChevronLeft size={16} color="white" style={{ transform:'rotate(180deg)' }}/>
</div>
</div>

            <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr',gap:10 }}>
              <div onClick={() => setActiveTab('track')} style={{ background:'white',borderRadius:18,overflow:'hidden',cursor:'pointer',boxShadow:'0 4px 14px rgba(26,171,240,0.12)',border:'1px solid #EEF2F7', padding:0 }}>
  {/* ครึ่งบน — รูปภาพ */}
  <div style={{ width:'100%', height:90, overflow:'hidden' }}>
    <img src={FollowImg} alt="follow" style={{ width:'100%', height:'100%', objectFit:'cover' }}/>
  </div>
  {/* ครึ่งล่าง — ข้อความ */}
  <div style={{ padding:'10px 14px 12px', textAlign:'center' }}>
    <div style={{ fontSize:18,fontWeight:800,color:'#1F2937',marginBottom:4 }}>ติดตามการทานยา</div>
    <div style={{ fontSize:14,color:'#9CA3AF',lineHeight:1.4 }}>รายการยาในแต่ละวัน</div>
  </div>
</div>

              <div onClick={() => setActiveTab('history')} style={{ background:'white',borderRadius:18,overflow:'hidden',cursor:'pointer',boxShadow:'0 4px 14px rgba(0,0,0,0.06)',border:'1px solid #EEF2F7', padding:0 }}>
  {/* ครึ่งบน — รูปภาพ */}
  <div style={{ width:'100%', height:90, overflow:'hidden' }}>
    <img src={HistoryImg} alt="history" style={{ width:'100%', height:'100%', objectFit:'cover' }}/>
  </div>
  {/* ครึ่งล่าง — ข้อความ */}
  <div style={{ padding:'10px 14px 12px', textAlign:'center' }}>
    <div style={{ fontSize:18,fontWeight:800,color:'#1F2937',marginBottom:4 }}>ประวัติการทานยา</div>
    <div style={{ fontSize:14,color:'#9CA3AF',lineHeight:1.4 }}>บันทึกการกินยา</div>
  </div>
</div>

            </div>
            {/* ── ความคืบหน้าของวันนี้ — ล่างสุด ── */}
            {(() => {
              const now2 = new Date();
              const todayStr2 = now2.toDateString();
              const trackSlots2 = [
                { keywords: ['เช้า'],     pre: 450,  start: 480,  end: 600  },
                { keywords: ['เที่ยง'],   pre: 690,  start: 720,  end: 840  },
                { keywords: ['เย็น'],     pre: 930,  start: 960,  end: 1080 },
                { keywords: ['ก่อนนอน'], pre: 1170, start: 1200, end: 1320 },
              ];
              let totalDoses = 0, doneDoses = 0;
              displayMeds.forEach(med => {
                const segs = (med.route || '').split(',').map(s => s.trim()).filter(Boolean);
                segs.forEach(seg => {
                  const slot2 = trackSlots2.find(sl => sl.keywords.some(kw => seg.includes(kw)));
                  if (!slot2) return;
                  totalDoses++;
                  const taken = scans.some(scan => {
                    const medName = (med.medicineName || '').toLowerCase().trim();
                    const scanFull = (scan.medFull || '').toLowerCase().trim();
                    const medCode2 = (med.medCode || med.medicineCode || med.code || '').toLowerCase().trim();
                    const scanCode2 = (scan.medCode || '').toLowerCase().trim();
                    const matchName = scanFull === medName || scanFull.includes(medName) || medName.includes(scanFull);
                    const matchCode = medCode2 && scanCode2 && medCode2 === scanCode2;
                    const scanDate2 = new Date(scan.scannedAt);
                    const isToday2 = scanDate2.toDateString() === todayStr2;
                    if (scan.slotKey) return (matchName || matchCode) && isToday2 && scan.slotKey === slot2.keywords[0];
                    const slotWindows2 = { 0:[360,719], 1:[720,959], 2:[960,1199], 3:[1200,1440] };
                    const slotIdx2 = trackSlots2.indexOf(slot2);
                    const [ws, we] = slotWindows2[slotIdx2] || [0,1440];
                    const scanMins2 = scanDate2.getHours() * 60 + scanDate2.getMinutes();
                    return (matchName || matchCode) && isToday2 && scanMins2 >= ws && scanMins2 <= we;
                  });
                  if (taken) doneDoses++;
                });
              });
              if (totalDoses === 0) return null;
              const pct = Math.round((doneDoses / totalDoses) * 100);
              const allDone = doneDoses === totalDoses;
              const thaiDay = ['อาทิตย์','จันทร์','อังคาร','พุธ','พฤหัส','ศุกร์','เสาร์'][now2.getDay()];
              const thaiMonths2 = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
              const dateLabel = `วัน${thaiDay} ${now2.getDate()} ${thaiMonths2[now2.getMonth()]} ${now2.getFullYear()+543}`;
              const cardGrad = allDone ? 'linear-gradient(135deg,#34C759,#28A745)' : pct >= 50 ? 'linear-gradient(135deg,#4F46E5,#4338CA)' : 'linear-gradient(135deg,#F05560,#D93040)';
              const msgLine = allDone ? 'ยอดเยี่ยม! ทานยาครบทุกมื้อแล้ว' : pct >= 50 ? 'กำลังดี! เหลืออีกนิดเดียว' : 'อย่าลืมทานยาให้ครบนะ';
            return (
  <div style={{ marginTop:10 }}>
    <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:10 }}>

    </div>
    <HomeProgressCard
      pct={pct} allDone={allDone} cardGrad={cardGrad}
      dateLabel={dateLabel} msgLine={msgLine}
      doneDoses={doneDoses} totalDoses={totalDoses}
      onPress={() => setActiveTab('track')}
                  />
                </div>
              );
            })()}
          </div>
        </div>
      );

      // ── HomeProgressCard: card หน้าหลักที่มี count-up animation ──
function HomeProgressCard({ pct, allDone, cardGrad, dateLabel, msgLine, doneDoses, totalDoses, onPress }) {
  const animPct = useCountUp(pct, 1000, true);
  const circumference = 150.8;
  const shadow = allDone
    ? '0 6px 20px rgba(52,199,89,0.30)'
    : pct >= 50
      ? '0 6px 20px rgba(79,70,229,0.30)'
      : '0 6px 20px rgba(220,48,64,0.32)';
  return (
    <div onClick={onPress} style={{ background:cardGrad, borderRadius:18, padding:'14px 18px', marginBottom:12, cursor:'pointer', boxShadow:shadow, position:'relative', overflow:'hidden', color:'white' }}>
      {/* decorative circles */}
      <div style={{ position:'absolute', width:110, height:110, borderRadius:'50%', background:'rgba(255,255,255,0.09)', top:-35, right:-25, pointerEvents:'none' }}/>

      {/* header row — title left, circle right */}
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
        <div>
          <div style={{ fontSize:14, fontWeight:600, opacity:0.75, marginBottom:2 }}>{dateLabel}</div>
          <div style={{ fontSize:16, fontWeight:800, letterSpacing:'-0.2px' }}>ความคืบหน้าของวันนี้</div>
          <div style={{ fontSize:14, opacity:0.82, marginTop:4 }}>{msgLine}</div>
        </div>
        {/* circular progress */}
        <div style={{ position:'relative', width:54, height:54, flexShrink:0 }}>
          <svg width="54" height="54" viewBox="0 0 54 54">
            <circle cx="27" cy="27" r="22" fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="4.5"/>
            <circle cx="27" cy="27" r="22" fill="none" stroke="white" strokeWidth="4.5"
              strokeDasharray={`${(animPct/100)*138.2} 138.2`}
              strokeLinecap="round"
              transform="rotate(-90 27 27)"
            />
          </svg>
          <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center', fontSize:14, fontWeight:800 }}>{animPct}%</div>
        </div>
      </div>
    </div>
  );
}


      case 'medList': {
        const groupedMeds = meds.reduce((acc, med) => {
          const rawDate = med.createdAt || med.receivedDate || new Date().toISOString();
          const dateKey = rawDate.split('T')[0];
          if (!acc[dateKey]) acc[dateKey] = [];
          acc[dateKey].push(med);
          return acc;
        }, {});

        const displayDates = Object.keys(groupedMeds).filter(dateKey => {
          if (!selectedDateFilter) return true;
          return dateKey === selectedDateFilter;
        }).sort((a,b) => new Date(b) - new Date(a));

        const formatThaiDate = (dateString) => {
          const d = new Date(dateString + 'T00:00:00');
          const months = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
          return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear() + 543}`;
        };

        const today = new Date();
        const thMonths = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
        const thDays = ['อา','จ','อ','พ','พฤ','ศ','ส'];

        const firstDay = new Date(calYear, calMonth, 1).getDay();
        const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
        const daysInPrevMonth = new Date(calYear, calMonth, 0).getDate();

        const calCells = [];
        for (let i = firstDay - 1; i >= 0; i--) calCells.push({ day: daysInPrevMonth - i, type: 'prev' });
        for (let d = 1; d <= daysInMonth; d++) calCells.push({ day: d, type: 'cur' });
        const remaining = 42 - calCells.length;
        for (let d = 1; d <= remaining; d++) calCells.push({ day: d, type: 'next' });

        const handleCalSelect = (cell) => {
          if (cell.type !== 'cur') return;
          const mm = String(calMonth + 1).padStart(2,'0');
          const dd = String(cell.day).padStart(2,'0');
          setSelectedDateFilter(`${calYear}-${mm}-${dd}`);
          setShowCal(false);
        };

        const selectedDateObj = selectedDateFilter ? new Date(selectedDateFilter + 'T00:00:00') : null;

        const formatDisplayDate = (dateStr) => {
          if (!dateStr) return '';
          const d = new Date(dateStr + 'T00:00:00');
          return `${d.getDate()} ${thMonths[d.getMonth()]} ${d.getFullYear() + 543}`;
        };

        return (
          <div style={{ margin:'-20px', padding:'0 20px 20px', background:'#F8FAFC', minHeight:'100%', position:'relative' }}>
            {/* ── HEADER ── */}
            <div style={{ background:'white',padding:'28px 20px 20px',margin:'0 -20px 20px',position:'relative',borderRadius:'0 0 0 28px',overflow:'hidden',display:'flex',alignItems:'center',boxShadow:'0 4px 16px rgba(0,0,0,0.08)' }}>
              <div style={{ display:'flex',alignItems:'center',position:'relative',zIndex:1,width:'100%' }}>
                <ChevronLeft size={28} color="#1F2937" onClick={() => { setActiveTab('home'); setSelectedDateFilter(''); }} style={{ cursor:'pointer' }}/>
                <h2 style={{ fontSize:21,fontWeight:800,color:'#1F2937',letterSpacing:'-0.3px',flex:1,textAlign:'center',marginRight:28 }}>รายการยาที่ได้รับ</h2>
              </div>
            </div>

            {/* ── DATE PICKER TRIGGER ── */}
            <div className="cal-trigger-wrap" style={{ marginBottom: 20 }}>
              <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                <div
                  onClick={() => setShowCal(!showCal)}
                  style={{ display:'inline-flex',alignItems:'center',gap:8,background:'white',borderRadius:30,padding:'9px 18px',cursor:'pointer',boxShadow:'0 2px 8px rgba(0,0,0,0.10)', transition:'box-shadow .15s' }}
                >
                  <span style={{ fontSize:16,fontWeight:600,color:'#1F2937' }}>
                    {selectedDateFilter ? formatDisplayDate(selectedDateFilter) : 'เลือกวันที่'}
                  </span>
                  <ChevronLeft size={16} color="#6B7280" style={{ transform: showCal ? 'rotate(90deg)' : 'rotate(-90deg)', transition:'transform .2s' }}/>
                </div>
              </div>

              {showCal && (
                <div className="cal-dropdown">
                  {/* Month/Year nav */}
                  <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',padding:'16px 20px 12px' }}>
                    <button onClick={() => { if(calMonth===0){setCalMonth(11);setCalYear(y=>y-1);}else setCalMonth(m=>m-1); }} style={{ background:'none',border:'none',cursor:'pointer',color:'#1AABF0',padding:4,display:'flex',alignItems:'center' }}>
                      <ChevronLeft size={20}/>
                    </button>
                    <span style={{ fontSize:16,fontWeight:800,color:'#115B6A' }}>{thMonths[calMonth]} {calYear + 543}</span>
                    <button onClick={() => { if(calMonth===11){setCalMonth(0);setCalYear(y=>y+1);}else setCalMonth(m=>m+1); }} 
                    style={{ background:'none',border:'none',cursor:'pointer',color:'#1AABF0',padding:4,display:'flex',alignItems:'center' }}>
                      <ChevronLeft size={20} style={{ transform:'rotate(180deg)' }}/>
                    </button>
                  </div>

                  {/* Day headers */}
                  <div style={{ display:'grid',gridTemplateColumns:'repeat(7,1fr)',padding:'0 12px',marginBottom:4 }}>
                    {thDays.map(d => (
                      <div key={d} style={{ textAlign:'center',fontSize:14,fontWeight:700,color:'#9CA3AF',padding:'4px 0' }}>{d}</div>
                    ))}
                  </div>

                  {/* Calendar grid */}
                  <div style={{ display:'grid',gridTemplateColumns:'repeat(7,1fr)',padding:'0 12px 8px',gap:2 }}>
                    {calCells.map((cell, idx) => {
                      const mm = String(calMonth + 1).padStart(2,'0');
                      const dd = String(cell.day).padStart(2,'0');
                      const cellDateStr = `${calYear}-${mm}-${dd}`;
                      const isSelected = cell.type === 'cur' && selectedDateFilter === cellDateStr;
                      const isToday = cell.type === 'cur' && cellDateStr === today.toISOString().split('T')[0];
                      const cls = ['cal-day', isSelected ? 'selected' : '', isToday && !isSelected ? 'today' : '', cell.type !== 'cur' ? 'other-month' : ''].filter(Boolean).join(' ');
                      return (
                        <div key={idx} className={cls} onClick={() => handleCalSelect(cell)}
                          style={{ background: isSelected ? '#1AABF0' : 'transparent', color: isSelected ? 'white' : cell.type !== 'cur' ? '#D1D5DB' : isToday ? '#1AABF0' : '#374151', fontWeight: isSelected || isToday ? 800 : 400 }}>
                          {cell.day}
                        </div>
                      );
                    })}
                  </div>

                  {/* Clear button */}
                  <div style={{ borderTop:'1px solid #EEF2F7',padding:'12px 16px 14px' }}>
                    <button className="cal-clear-btn" onClick={() => { setSelectedDateFilter(''); setShowCal(false); }}>
                      ล้างการเลือก
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* ── MED LIST ── */}
            {displayDates.length === 0 ? (
              <div style={{ display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',paddingTop:40,textAlign:'center' }}>
                <div style={{ background:'white',borderRadius:28,padding:'36px 32px',width:'100%',boxShadow:'0 4px 24px rgba(0,0,0,0.08)',border:'1px solid #EEF2F7' }}>
                  <div style={{ width:80,height:80,background:'#EEF6FF',borderRadius:'50%',display:'flex',alignItems:'center',justifyContent:'center',margin:'0 auto 20px' }}>
                    <ClipboardX color="#1AABF0" size={40}/>
                  </div>
                  <p style={{ color:'#1F2937',fontSize:20,fontWeight:800,margin:'0 0 8px',letterSpacing:'-0.3px' }}>ไม่พบรายการยา</p>
                  <p style={{ color:'#6B7280',fontSize:14,margin:0,lineHeight:1.6 }}>ไม่พบรายการยาที่ได้รับ{'\n'}ในวันที่คุณเลือก</p>
                </div>
              </div>
            ) : (
              displayDates.map((dateKey) => (
                <div key={dateKey} style={{ marginBottom: 24 }}>
                  <h3 style={{ fontSize:16, color: '#1F2937', fontWeight: 800, marginBottom: 8, paddingLeft: 4 }}>{formatThaiDate(dateKey)}</h3>
                  <div style={{ height: 1.5, background: '#E5E7EB', borderRadius: 2, marginBottom: 16 }}></div>
                  {groupedMeds[dateKey].map((m, i) => (
                    <div key={i} onClick={() => { setSelectedMed(m); setActiveTab('medDetail'); }} style={{ background:'white',borderRadius:18,padding:'18px 18px',display:'flex',alignItems:'center',gap:16,marginBottom:14,boxShadow:'0 2px 10px rgba(0,0,0,0.07)',cursor:'pointer',transition:'transform 0.12s',borderLeft:'4px solid #1AABF0' }}>
                      <div style={{ width:52,height:52,background:'white',borderRadius:12,display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0,overflow:'hidden',border:'1px solid #E5E7EB',padding:4,boxSizing:'border-box' }}>
                        {(getMedImage(m) || medicineImages[m.medCode || m.medicineCode || m.code])
                          ? <img src={getMedImage(m) || medicineImages[m.medCode || m.medicineCode || m.code]} alt={m.medicineName} style={{ width:'100%',height:'100%',objectFit:'contain' }}/>
                          : <Pill color="#1AABF0" size={22}/>}
                      </div>
                      <div style={{ flex:1 }}>
                        <h4 style={{ fontSize:18,fontWeight:700,color:'#1F2937',marginBottom:3 }}>{stripDose(m.medicineName)}</h4>
                        <p style={{ fontSize:16,color:'#6B7280',margin:0 }}>{m.route || 'ตามแพทย์สั่ง'}</p>
                      </div>
                      <div style={{ width:30,height:30,borderRadius:'50%',background:'#EEF6FF',display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0 }}>
                        <ChevronLeft size={16} color="#1AABF0" style={{ transform:'rotate(180deg)' }}/>
                      </div>
                    </div>
                  ))}
                </div>
              ))
            )}
          </div>
        );
      }

      case 'medDetail': {
        return (
        <div className="with-bg-watermark" style={{ margin:'-20px', padding:'0 20px 20px', background:'transparent', minHeight:'100vh', position:'relative' }}><div className="blue-bg-fixed"/>
            <div style={{ position:'fixed', top:'58%', left:'50%', transform:'translate(-50%,-50%)', width:400, height:400, backgroundImage:"url('/medicines/BG.jpg')", backgroundSize:'contain', backgroundRepeat:'no-repeat', backgroundPosition:'center', opacity:0.35, pointerEvents:'none', zIndex:0 }}/>
          {/* gradient header */}
          <div style={{ background:'white',padding:'20px 20px 20px',margin:'0 -20px 20px',position:'relative',borderRadius:'0 0 0 28px',overflow:'hidden',display:'flex',alignItems:'center',boxShadow:'0 4px 16px rgba(0,0,0,0.08)' }}>
            <div style={{ display:'flex',alignItems:'center',gap:10,position:'relative',zIndex:1,width:'100%' }}>
              <ChevronLeft size={28} color="#1F2937" onClick={() => setActiveTab('medList')} style={{ cursor:'pointer' }}/>
              <h2 style={{ fontSize:21,fontWeight:800,color:'#1F2937',letterSpacing:'-0.3px' }}>รายละเอียดยา</h2>
            </div>
          </div>

          {/* hero card — icon + ชื่อยา + คำบรรยาย */}
          <div style={{ background:'white',borderRadius:22,padding:'24px 20px',marginBottom:16,boxShadow:'0 4px 16px rgba(0,0,0,0.06)',border:'1px solid #EEF2F7',textAlign:'center' }}>
            <div style={{ width:120,height:120,background:'white',borderRadius:24,display:'flex',alignItems:'center',justifyContent:'center',margin:'0 auto 14px',boxShadow:'0 4px 16px rgba(26,171,240,0.18)',overflow:'hidden',border:'1px solid #E5E7EB',padding:8,boxSizing:'border-box' }}>
              {(getMedImage(selectedMed) || medicineImages[selectedMed?.medCode || selectedMed?.medicineCode || selectedMed?.code])
                ? <img src={getMedImage(selectedMed) || medicineImages[selectedMed?.medCode || selectedMed?.medicineCode || selectedMed?.code]} alt={selectedMed?.medicineName} style={{ width:'100%',height:'100%',objectFit:'contain' }}/>
                : <Pill color="#1AABF0" size={56}/>}
            </div>
            <h3 style={{ fontSize:19,color:'#0A78B0',fontWeight:800,marginBottom:8,lineHeight:1.3 }}>{stripDose(selectedMed?.medicineName)}</h3>
            <p style={{ fontSize:14,color:'#6B7280',lineHeight:1.8,margin:0,paddingTop:8,borderTop:'1px solid #F3F4F6',wordBreak:'keep-all',overflowWrap:'anywhere',whiteSpace:'normal',textAlign:'center' }}>{getMedDescriptionFromMaster(selectedMed)}</p>
          </div>

          {/* วิธีการรับประทาน */}
          <div style={{ background:'white',borderRadius:20,padding:'18px 20px',boxShadow:'0 4px 16px rgba(0,0,0,0.06)',border:'1px solid #EEF2F7' }}>
            <h4 style={{ fontSize:16,color:'#1F2937',fontWeight:800,marginBottom:14 }}>วิธีการรับประทาน</h4>
            <div style={{ display:'flex',flexDirection:'column',gap:0 }}>
              <div style={{ paddingBottom:14,borderBottom:'1px solid #F3F4F6' }}>
                <p style={{ fontSize:18,color:'#9CA3AF',fontWeight:600,marginBottom:4 }}>ช่วงเวลาที่ต้องทาน</p>
                <p style={{ fontSize:14,fontWeight:700,color:'#1F2937',margin:0 }}>{selectedMed?.route||'ตามแพทย์สั่ง'}</p>
              </div>
              <div style={{ paddingTop:14,paddingBottom:14,borderBottom:'1px solid #F3F4F6' }}>
                <p style={{ fontSize:18,color:'#9CA3AF',fontWeight:600,marginBottom:4 }}>จำนวน/ครั้ง</p>
                <p style={{ fontSize:14,fontWeight:700,color:'#1F2937',margin:0 }}>{selectedMed?.doseAmount ? `${selectedMed.doseAmount} ${selectedMed.unit||'เม็ด'}` : (selectedMed?.unit||'ตามแพทย์สั่ง')}</p>
              </div>
              <div style={{ paddingTop:14 }}>
                <p style={{ fontSize:18,color:'#9CA3AF',fontWeight:600,marginBottom:4 }}>ไม่ควรทานติดต่อกัน</p>
                <p style={{ fontSize:14,fontWeight:700,color:'#1F2937',margin:0 }}>{(selectedMed?.timings||[]).join(', ')||'ตามแพทย์สั่ง'}</p>
              </div>
            </div>
          </div>
        </div>
        );
      }

      case 'track': {
        const now = new Date();
        const currentMinutes = now.getHours() * 60 + now.getMinutes();
        const todayStr = now.toDateString();

        // keywords แต่ละ slot → เวลา/window ที่ใช้
        const trackSlots = [
          { keywords: ['เช้า'],     time: '08:00', pre: 450,  start: 480,  end: 600  },
          { keywords: ['เที่ยง'],   time: '12:00', pre: 690,  start: 720,  end: 840  },
          { keywords: ['เย็น'],     time: '16:00', pre: 930,  start: 960,  end: 1080 },
          { keywords: ['ก่อนนอน'], time: '20:00', pre: 1170, start: 1200, end: 1320 },
        ];

        // helper: หา slot ที่ route segment นั้นตรงกับ
        const getSlotForRouteSegment = (seg) => {
          return trackSlots.find(sl => sl.keywords.some(kw => seg.includes(kw)));
        };

        // สร้าง card แยกตามยา × route segment จริง (ก่อนอาหารเช้า, หลังอาหารเที่ยง ฯลฯ)
        const trackCards = [];
        displayMeds.forEach(med => {
          const routeStr = med.route || '';
          // แยก route เป็น segment เช่น ["ก่อนอาหารเช้า", "หลังอาหารเที่ยง"]
          const routeSegments = routeStr.split(',').map(s => s.trim()).filter(Boolean);
          if (routeSegments.length === 0) return;

          routeSegments.forEach(seg => {
            const slot = getSlotForRouteSegment(seg);
            if (!slot) return; // segment ไม่ match slot ใดเลย ข้ามไป

            // window ของแต่ละ slot อิงจากเวลาจริง
            // เช้า 08:00 → 06:00-11:59, เที่ยง 12:00 → 12:00-15:59
            // เย็น 16:00 → 16:00-19:59, ก่อนนอน 20:00 → 20:00-23:59
            const slotWindows = { '08:00': [360,719], '12:00': [720,959], '16:00': [960,1199], '20:00': [1200,1440] };
            const [winStart, winEnd] = slotWindows[slot.time] || [0, 1440];
            // ✅ slotKey ของ card นี้ ใช้ match กับ scan.slotKey โดยตรง
            const cardSlotKey = slot.keywords[0];

            const hasTaken = scans.some(scan => {
              const medName = (med.medicineName || '').toLowerCase().trim();
              const scanFull = (scan.medFull || '').toLowerCase().trim();
              const scanCode = (scan.medCode || '').toLowerCase().trim();
              const medCode = (med.medCode || med.medicineCode || med.code || '').toLowerCase().trim();
              const matchName = scanFull === medName || scanFull.includes(medName) || medName.includes(scanFull);
              const matchCode = medCode && scanCode && medCode === scanCode;
              const scanDate = new Date(scan.scannedAt);
              const isToday = scanDate.toDateString() === todayStr;
              // ✅ ถ้า scan มี slotKey → match ตรงๆ (ไม่ข้าม slot)
              if (scan.slotKey) {
                return (matchName || matchCode) && isToday && scan.slotKey === cardSlotKey;
              }
              // fallback: scan เก่าที่ยังไม่มี slotKey → ใช้ time window เดิม
              const scanMins = scanDate.getHours() * 60 + scanDate.getMinutes();
              const matchesTime = scanMins >= winStart && scanMins <= winEnd;
              return (matchName || matchCode) && isToday && matchesTime;
            });

            let status = 'upcoming';
            if (hasTaken) {
              status = 'done';
            } else if (currentMinutes >= slot.pre && currentMinutes < slot.start) {
              status = 'pre'; // ใกล้ถึงเวลา 30 นาที ยังสแกนไม่ได้
            } else if (currentMinutes >= slot.start && currentMinutes <= slot.end) {
              status = 'active'; // ถึงเวลาแล้ว
            } else if (currentMinutes > slot.end) {
              // เกิน 3 ชั่วโมงจาก slot.end → หมดเวลา สแกนไม่ได้แล้ว
              status = (currentMinutes - slot.end) > 60 ? 'expired' : 'missed';
            }

            trackCards.push({ med, slot, status, routeLabel: seg, slotIndex: trackSlots.indexOf(slot) });
          });
        });
        // จัดกลุ่มตามสถานะ เรียง: active → missed → done → pre → upcoming
        const statusOrder = ['pre', 'active', 'missed', 'done', 'upcoming', 'expired'];
        const groupedCards = {};
        statusOrder.forEach(s => { groupedCards[s] = []; });
        trackCards.forEach(card => {
          if (groupedCards[card.status]) groupedCards[card.status].push(card);
          else groupedCards['upcoming'].push(card);
        });
        // เรียงภายในกลุ่มตาม slotIndex
        statusOrder.forEach(s => groupedCards[s].sort((a,b) => a.slotIndex - b.slotIndex));

        const statusConfig = {
          active:   { bg: 'linear-gradient(135deg,#FF5A5A,#FF3B30)', color: 'white', border: 'none', canScan: true  },
          missed:   { bg: 'linear-gradient(135deg,#FF9500,#FF6B00)', color: 'white', border: 'none', canScan: true  },
          expired:  { bg: '#E5E7EB', color: '#9CA3AF', border: 'none', canScan: false },
          done:     { bg: 'linear-gradient(135deg,#34C759,#28A745)', color: 'white', border: 'none', canScan: false },
          pre:      { bg: 'linear-gradient(135deg,#F59E0B,#D97706)', color: 'white', border: 'none', canScan: false },
          upcoming: { bg: '#F3F4F6', color: '#1F2937', border: '#E5E7EB', canScan: false },
        };

        const groupMeta = {
          active:   { label: 'ถึงเวลาแล้ว',       labelColor: '#FF3B30', dot: '#FF3B30' },
          missed:   { label: 'เกินเวลา',            labelColor: '#FF6B00', dot: '#FF9500' },
          expired:  { label: 'เลยเวลาแล้ว',        labelColor: '#6B7280', dot: '#9CA3AF' },
          done:     { label: 'ทานแล้ว',             labelColor: '#28A745', dot: '#34C759' },
          pre:      { label: 'ใกล้ถึงเวลา',         labelColor: '#D97706', dot: '#F59E0B' },
          upcoming: { label: 'ยังไม่ถึงเวลา',       labelColor: '#9CA3AF', dot: '#D1D5DB' },
        };

        const renderCard = ({ med, slot, status, routeLabel }, i) => {
          const cfg = statusConfig[status];
          return (
            <div key={i} style={{ background:'white',borderRadius:18,padding:'16px 18px',marginBottom:10,boxShadow:'0 2px 10px rgba(0,0,0,0.07)',borderLeft:'4px solid #1AABF0' }}>
              <div style={{ display:'flex',gap:14,alignItems:'center',marginBottom:12 }}>
                <div style={{ width:52,height:52,background:'white',borderRadius:12,display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0,overflow:'hidden',border:'1px solid #E5E7EB',padding:4,boxSizing:'border-box' }}>
                  {(getMedImage(med) || medicineImages[med.medCode || med.medicineCode || med.code])
                    ? <img src={getMedImage(med) || medicineImages[med.medCode || med.medicineCode || med.code]} alt={med.medicineName} style={{ width:'100%',height:'100%',objectFit:'contain' }}/>
                    : <Pill color="#1AABF0" size={22}/>}
                </div>
                <div style={{ flex:1 }}>
                  <h4 style={{ fontSize:18,fontWeight:700,color:'#1F2937',marginBottom:2 }}>{stripDose(med.medicineName)}</h4>
                  <p style={{ fontSize:16,color:'#6B7280',margin:0 }}>{routeLabel} · {slot.time} น.</p>
                </div>
              </div>
              <button
                disabled={!cfg.canScan}
                onClick={() => { if(cfg.canScan){ setSelectedMed(med); setSelectedRouteLabel(routeLabel); setScanIsLate(status === 'missed'); setActiveTab('scan'); } }}
                style={{ width:'100%',background:cfg.bg,color:cfg.color,border:cfg.border==='none'?'none':`1px solid ${cfg.border}`,padding:'12px',borderRadius:14,fontWeight:800,fontSize:16,display:'flex',justifyContent:'center',alignItems:'center',gap:8,cursor:cfg.canScan?'pointer':'default',boxShadow:cfg.canScan?'0 4px 12px rgba(0,0,0,0.15)':'none',fontFamily:'Sarabun,sans-serif',opacity:status==='upcoming'||status==='pre'?0.8:1,transition:'opacity .2s' }}>
                {status === 'active'   && <><Bell size={16}/> ถึงเวลาแล้ว — กดเพื่อสแกน</>}
                {status === 'missed'   && <>เกินเวลา — กดเพื่อสแกน</>}
                {status === 'done'     && <>ทานยาแล้ว</>}
                {status === 'pre'      && <>ใกล้ถึงเวลา — รอสักครู่</>}
                {status === 'upcoming' && <>ยังไม่ถึงเวลา</>}
                {status === 'expired'  && <>หมดเวลาสแกนแล้ว</>}
              </button>
            </div>
          );
        };

        const hasAnyCard = trackCards.length > 0;

        // นับสถิติ
        const totalCount   = trackCards.length;
        const doneCount    = trackCards.filter(c => c.status === 'done').length;
        const pendingCount = trackCards.filter(c => c.status !== 'done').length;

        const filterOptions = [
          { value: '',         label: 'ทั้งหมด' },
          { value: 'active',   label: 'ถึงเวลาแล้ว' },
          { value: 'missed',   label: 'เกินเวลา' },
          { value: 'done',     label: 'ทานแล้ว' },
          { value: 'upcoming', label: 'ยังไม่ถึงเวลา' },
          { value: 'expired',  label: 'เลยเวลาแล้ว' },
        ];

        // ฟังก์ชัน filter: 'upcoming' ครอบคลุมทั้ง upcoming และ pre (ใกล้ถึงเวลา)
        const matchesFilter = (card) => {
          if (!trackFilter) return true;
          if (trackFilter === 'upcoming') return card.status === 'upcoming' || card.status === 'pre';
          return card.status === trackFilter;
        };

        // filter ตามสถานะที่เลือก ('upcoming' รวม pre ด้วย)
        const filteredCards = trackCards.filter(matchesFilter);

        // จัดกลุ่มของ filtered
        const filteredGrouped = {};
        statusOrder.forEach(s => { filteredGrouped[s] = []; });
        filteredCards.forEach(card => {
          if (filteredGrouped[card.status]) filteredGrouped[card.status].push(card);
        });
        statusOrder.forEach(s => filteredGrouped[s].sort((a,b) => a.slotIndex - b.slotIndex));

        return (
          <div style={{ paddingBottom: 120, margin:'-20px', padding:'0 20px 20px', background:'#F8FAFC', minHeight:'100%', position:'relative' }}>
            <div style={{ background:'white',padding:'28px 20px 20px',margin:'0 -20px 20px',position:'relative',borderRadius:'0 0 0 28px',overflow:'hidden',display:'flex',alignItems:'center',boxShadow:'0 4px 16px rgba(0,0,0,0.08)' }}>
              <div style={{ display:'flex',alignItems:'center',position:'relative',zIndex:1,width:'100%' }}>
                <ChevronLeft size={28} color="#1F2937" onClick={() => setActiveTab('home')} style={{ cursor:'pointer' }}/>
                <h2 style={{ fontSize:21,fontWeight:800,color:'#1F2937',letterSpacing:'-0.3px',flex:1,textAlign:'center',marginRight:28 }}>ติดตามการทานยา</h2>
              </div>
            </div>

            {/* ── การ์ดสรุป ── */}
            {hasAnyCard && (
              <div style={{ background:'rgba(255,255,255,0.95)',borderRadius:20,padding:'18px 20px',marginBottom:18,boxShadow:'0 4px 16px rgba(0,0,0,0.10)' }}>
                <div style={{ display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:10 }}>
                  {[
                    { label:'ทั้งหมด',   value: totalCount,   color:'#1AABF0', bg:'#E0F5FD' },
                    { label:'ทานแล้ว',   value: doneCount,    color:'#22C55E', bg:'#DCFCE7' },
                    { label:'ยังไม่ทาน', value: pendingCount, color:'#F59E0B', bg:'#FEF3C7' },
                  ].map(s => (
                    <div key={s.label} style={{ background:s.bg, borderRadius:14, padding:'12px 8px', textAlign:'center' }}>
                      <div style={{ fontSize:26,fontWeight:800,color:s.color }}>{s.value}</div>
                      <div style={{ fontSize:18,fontWeight:600,color:'#505050',marginTop:3,opacity:0.85 }}>{s.label}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ── Filter สถานะ ── */}
            {hasAnyCard && (
              <div style={{ display:'flex',gap:8,marginBottom:18,overflowX:'auto',paddingBottom:4,WebkitOverflowScrolling:'touch',scrollbarWidth:'none' }}>
                {filterOptions.map(opt => (
                  <div
                    key={opt.value}
                    onClick={() => setTrackFilter(opt.value)}
                    style={{ display:'inline-flex',alignItems:'center',flexShrink:0,background: trackFilter===opt.value ? '#1AABF0' : 'white', borderRadius:30, padding:'8px 16px', cursor:'pointer', boxShadow: trackFilter===opt.value ? '0 2px 8px rgba(26,171,240,0.35)' : '0 1px 4px rgba(0,0,0,0.08)', border: trackFilter===opt.value ? 'none' : '1px solid #E5E7EB', transition:'all .15s' }}
                  >
                    <span style={{ fontSize:16,fontWeight:700, color: trackFilter===opt.value ? 'white' : '#6B7280', whiteSpace:'nowrap' }}>{opt.label}</span>
                  </div>
                ))}
              </div>
            )}

            {!hasAnyCard && (
              <div style={{ display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',minHeight:'50vh',textAlign:'center' }}>
                <Pill color="#1AABF0" size={56} style={{ marginBottom:16 }}/>
                <p style={{ color:'#1F2937',fontSize:18,fontWeight:700,margin:'0 0 4px' }}>ไม่มีรายการยาวันนี้</p>
                <p style={{ color:'#9CA3AF',fontSize:14,margin:0 }}>ไม่พบรายการยาที่ต้องทานในวันนี้</p>
              </div>
            )}

            {(() => {
              const visibleSections = statusOrder.filter(s => filteredGrouped[s]?.length > 0);
              if (hasAnyCard && trackFilter && visibleSections.length === 0) {
                return (
                  <div style={{ display:'flex',alignItems:'center',justifyContent:'center',minHeight:'40vh',padding:'0 8px' }}>
                    <div style={{ background:'white',borderRadius:24,padding:'40px 32px',textAlign:'center',width:'100%',boxShadow:'0 4px 16px rgba(0,0,0,0.08)',border:'1px solid #EEF2F7' }}>
                      <div style={{ width:72,height:72,borderRadius:20,background:'#EEF6FF',display:'flex',alignItems:'center',justifyContent:'center',margin:'0 auto 18px' }}>
                        <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="#1AABF0" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/>
                          <rect x="9" y="3" width="6" height="4" rx="1"/>
                          <line x1="9" y1="12" x2="15" y2="12"/>
                          <line x1="9" y1="16" x2="12" y2="16"/>
                          <line x1="4.5" y1="4.5" x2="19.5" y2="19.5" stroke="#9CA3AF" strokeWidth="1.7"/>
                        </svg>
                      </div>
                      <p style={{ color:'#1F2937',fontSize:20,fontWeight:800,margin:'0 0 8px',letterSpacing:'-0.3px' }}>ไม่มีข้อมูล</p>
                      <p style={{ color:'#9CA3AF',fontSize:14,margin:0,lineHeight:1.6 }}>ยังไม่มีข้อมูลที่จะแสดงในช่วงเวลานี้</p>
                    </div>
                  </div>
                );
              }
              return statusOrder.map(s => {
                const cards = filteredGrouped[s];
                if (!cards || cards.length === 0) return null;
                const meta = groupMeta[s];
                return (
                  <div key={s} style={{ marginBottom: 20 }}>
                    <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:10 }}>
                      <div style={{ width:10, height:10, borderRadius:'50%', background: meta.dot, flexShrink:0 }}/>
                      <span style={{ fontSize:14, fontWeight:800, color:'#374151', letterSpacing:'0.2px' }}>{meta.label}</span>
                      <div style={{ flex:1, height:1, background:'#E5E7EB', borderRadius:1 }}/>
                      <span style={{ fontSize:18, fontWeight:700, color:'#9CA3AF' }}>{cards.length} รายการ</span>
                    </div>
                    {cards.map((card, i) => renderCard(card, i))}
                  </div>
                );
              });
            })()}
          </div>
        );
      }

      case 'history': {
        const hThMonths = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
        const hThDays = ['อา','จ','อ','พ','พฤ','ศ','ส'];

        const hFirstDay = new Date(hCalYear, hCalMonth, 1).getDay();
        const hDaysInMonth = new Date(hCalYear, hCalMonth + 1, 0).getDate();
        const hDaysInPrev = new Date(hCalYear, hCalMonth, 0).getDate();
        const hCells = [];
        for (let i = hFirstDay - 1; i >= 0; i--) hCells.push({ day: hDaysInPrev - i, type: 'prev' });
        for (let d = 1; d <= hDaysInMonth; d++) hCells.push({ day: d, type: 'cur' });
        while (hCells.length < 42) hCells.push({ day: hCells.length - hFirstDay - hDaysInMonth + 1, type: 'next' });

        const hFormatDisplay = (dateStr) => {
          if (!dateStr) return '';
          const d = new Date(dateStr + 'T00:00:00');
          return d.getDate() + ' ' + hThMonths[d.getMonth()] + ' ' + (d.getFullYear() + 543);
        };

        // คืน route segment ที่ตรงกับ slot ที่สแกนจริง
        const getSlotLabel = (scannedAtStr, scan) => {
          // ✅ ใช้ slotKey ที่บันทึกไว้ตรงๆ ถ้ามี (scan ใหม่หลัง fix)
          let slotKey = scan.slotKey || '';

          // fallback: scan เก่าที่ยังไม่มี slotKey → ดึงจากเวลาสแกน
          if (!slotKey) {
            const mins = new Date(scannedAtStr).getHours() * 60 + new Date(scannedAtStr).getMinutes();
            if (mins >= 360 && mins < 720)       slotKey = 'เช้า';
            else if (mins >= 720 && mins < 960)  slotKey = 'เที่ยง';
            else if (mins >= 960 && mins < 1200) slotKey = 'เย็น';
            else                                 slotKey = 'ก่อนนอน';
          }

          // ลองหา segment จาก route ของยาที่ตรงกับ slotKey
          const detail = getMedDetail(scan);
          if (detail?.route && detail.route !== '-') {
            const segments = detail.route.split(',').map(s => s.trim()).filter(Boolean);
            const matched = segments.find(s => s.includes(slotKey));
            if (matched) return matched;
          }
          // fallback label
          if (slotKey === 'เช้า')     return 'ช่วงเช้า';
          if (slotKey === 'เที่ยง')   return 'ช่วงเที่ยง';
          if (slotKey === 'เย็น')     return 'ช่วงเย็น';
          if (slotKey === 'ก่อนนอน') return 'ก่อนนอน';
          return 'ช่วงกลางคืน';
        };

        const getMedDetail = (scan) => {
          const found = meds.find(m => {
            const mName = (m.medicineName || '').toLowerCase();
            const sName = (scan.medFull || '').toLowerCase();
            const mCode = (m.medCode || m.medicineCode || m.code || '').toLowerCase();
            const sCode = (scan.medCode || '').toLowerCase();
            return mName === sName || sName.includes(mName) || mName.includes(sName) || (mCode && mCode === sCode);
          });
          return found;
        };

        const filteredScans = hSelDate
          ? scans.filter(s => s.dateKey === hSelDate || new Date(s.scannedAt).toISOString().split('T')[0] === hSelDate)
          : scans;

        // helper: หา slot key จากเวลาสแกน
        // เช้า 06:00-11:59, เที่ยง 12:00-15:59, เย็น 16:00-19:59, ก่อนนอน 20:00+
        const getScanSlotKey = (scannedAtStr) => {
          const mins = new Date(scannedAtStr).getHours() * 60 + new Date(scannedAtStr).getMinutes();
          if (mins >= 360 && mins < 720)  return 'เช้า';
          if (mins >= 720 && mins < 960)  return 'เที่ยง';
          if (mins >= 960 && mins < 1200) return 'เย็น';
          return 'ก่อนนอน';
        };

        // dedup: เก็บแค่ scan ล่าสุดต่อ (dateKey + medCode/medFull + slotKey)
        const dedupedScans = (() => {
          const map = new Map();
          const sorted = [...filteredScans].sort((a, b) => new Date(a.scannedAt) - new Date(b.scannedAt));
          sorted.forEach(s => {
            const dk = s.dateKey || new Date(s.scannedAt).toISOString().split('T')[0];
            // ✅ ใช้ slotKey ที่บันทึกไว้โดยตรง ถ้าไม่มีค่อย fallback จากเวลา
            const slotKey = s.slotKey || getScanSlotKey(s.scannedAt);
            const key = dk + '__' + (s.medCode || s.medFull || '').toLowerCase() + '__' + slotKey;
            map.set(key, s);
          });
          return Array.from(map.values());
        })();

        // group by date
        const grouped = dedupedScans.reduce((acc, s) => {
          const dk = s.dateKey || new Date(s.scannedAt).toISOString().split('T')[0];
          if (!acc[dk]) acc[dk] = [];
          acc[dk].push(s);
          return acc;
        }, {});
        // เรียงรายการในแต่ละวันจากล่าสุดไปเก่าสุด
        Object.keys(grouped).forEach(dk => {
          grouped[dk].sort((a, b) => new Date(b.scannedAt) - new Date(a.scannedAt));
        });
        const groupedDates = Object.keys(grouped).sort((a,b) => new Date(b)-new Date(a));

        return (
          <div style={{ margin:'-20px', padding:'0 20px 100px', background:'#F8FAFC', minHeight:'100vh', position:'relative' }}>
            {/* HEADER */}
            <div style={{ background:'white',padding:'28px 20px 20px',margin:'0 -20px 20px',display:'flex',alignItems:'center',borderRadius:'0 0 0 28px',gap:10,boxShadow:'0 4px 16px rgba(0,0,0,0.08)' }}>
              <ChevronLeft size={28} color="#1F2937" onClick={() => setActiveTab('home')} style={{ cursor:'pointer' }}/>
              <h2 style={{ fontSize:21,fontWeight:800,color:'#1F2937',letterSpacing:'-0.3px',flex:1,textAlign:'center',marginRight:28 }}>ประวัติการทานยา</h2>
            </div>

            {/* DATE PICKER */}
            <div className="cal-trigger-wrap" style={{ marginBottom:20 }}>
              <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                <div onClick={() => setHShowCal(!hShowCal)} style={{ display:'inline-flex',alignItems:'center',gap:8,background:'white',borderRadius:30,padding:'9px 18px',cursor:'pointer',boxShadow:'0 2px 8px rgba(0,0,0,0.10)', transition:'box-shadow .15s' }}>
                  <span style={{ fontSize:16,fontWeight:600,color:'#1F2937' }}>
                    {hSelDate ? hFormatDisplay(hSelDate) : 'เลือกวันที่'}
                  </span>
                  <ChevronLeft size={16} color="#6B7280" style={{ transform: hShowCal ? 'rotate(90deg)' : 'rotate(-90deg)', transition:'transform .2s' }}/>
                </div>
              </div>

              {hShowCal && (
                <div className="cal-dropdown">
                  <div style={{ display:'flex',alignItems:'center',justifyContent:'space-between',padding:'16px 20px 12px' }}>
                    <button onClick={() => { if(hCalMonth===0){setHCalMonth(11);setHCalYear(y=>y-1);}else setHCalMonth(m=>m-1); }} style={{ background:'none',border:'none',cursor:'pointer',color:'#1AABF0',padding:4,display:'flex' }}><ChevronLeft size={20}/></button>
                    <span style={{ fontSize:16,fontWeight:800,color:'#115B6A' }}>{hThMonths[hCalMonth]} {hCalYear+543}</span>
                    <button onClick={() => { if(hCalMonth===11){setHCalMonth(0);setHCalYear(y=>y+1);}else setHCalMonth(m=>m+1); }} style={{ background:'none',border:'none',cursor:'pointer',color:'#1AABF0',padding:4,display:'flex' }}><ChevronLeft size={20} style={{ transform:'rotate(180deg)' }}/></button>
                  </div>
                  <div style={{ display:'grid',gridTemplateColumns:'repeat(7,1fr)',padding:'0 12px 4px',gap:2 }}>
                    {hThDays.map(d => <div key={d} style={{ textAlign:'center',fontSize:14,fontWeight:700,color:'#9CA3AF',padding:'4px 0' }}>{d}</div>)}
                    {hCells.map((cell,i) => {
                      const mm = String(hCalMonth+1).padStart(2,'0');
                      const dd = String(cell.day).padStart(2,'0');
                      const cellStr = hCalYear+'-'+mm+'-'+dd;
                      const isSel = cell.type==='cur' && hSelDate===cellStr;
                      const isToday2 = cell.type==='cur' && cellStr===new Date().toISOString().split('T')[0];
                      const cls = ['cal-day', isSel ? 'selected' : '', isToday2 && !isSel ? 'today' : '', cell.type!=='cur' ? 'other-month' : ''].filter(Boolean).join(' ');
                      return (
                        <div key={i} className={cls}
                          onClick={() => { if(cell.type!=='cur')return; setHSelDate(cellStr); setHShowCal(false); }}
                          style={{ background: isSel ? '#1AABF0' : 'transparent', color: isSel ? 'white' : cell.type!=='cur' ? '#CBD5E1' : isToday2 ? '#1AABF0' : '#1F2937', fontWeight: isSel ? 700 : 400 }}>
                          {cell.day}
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ padding:'10px 16px 14px', borderTop:'1px solid #EEF2F7' }}>
                    <button className="cal-clear-btn" onClick={() => { setHSelDate(''); setHShowCal(false); }}>ล้างการเลือก</button>
                  </div>
                </div>
              )}
            </div>

            {/* SCAN LIST */}
            {groupedDates.length === 0 ? (
              <div style={{ display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',paddingTop:40,textAlign:'center' }}>
                <div style={{ background:'white',borderRadius:28,padding:'36px 32px',width:'100%',boxShadow:'0 4px 24px rgba(0,0,0,0.08)',border:'1px solid #EEF2F7' }}>
                  <div style={{ width:80,height:80,background:'#EEF6FF',borderRadius:'50%',display:'flex',alignItems:'center',justifyContent:'center',margin:'0 auto 20px' }}>
                    <CalendarX color="#1AABF0" size={40}/>
                  </div>
                  <p style={{ color:'#1F2937',fontSize:20,fontWeight:800,margin:'0 0 8px',letterSpacing:'-0.3px' }}>ไม่มีประวัติการทานยา</p>
                  <p style={{ color:'#6B7280',fontSize:14,margin:0,lineHeight:1.6 }}>ไม่พบรายการการทานยา{'\n'}ในวันที่คุณเลือก</p>
                </div>
              </div>
            ) : groupedDates.map(dk => (
              <div key={dk} style={{ marginBottom:20 }}>
                {/* Date header */}
                <div style={{ marginBottom:12 }}>
                  <p style={{ fontSize:18,fontWeight:700,color:'#1F2937',margin:'0 0 6px' }}>{hFormatDisplay(dk)}</p>
                  <div style={{ height:1,background:'#E5E7EB' }}/>
                </div>

                {grouped[dk].map((s,i) => {
                  const detail = getMedDetail(s);
                  const slot = getSlotLabel(s.scannedAt, s);
                  const time = new Date(s.scannedAt).toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit'});
                  const qty = s.qty || detail?.doseAmount || 1;
                  const unit = detail?.unit || 'เม็ด';
                  return (
                    <div key={i} onClick={() => { setSelectedScan({ ...s, _slotLabel: slot }); setSdSymptom(''); setSdSaved(false); setSdSavedTime(''); setActiveTab('scanDetail'); }} style={{ background:'white',borderRadius:18,padding:'14px 16px',marginBottom:10,boxShadow:'0 2px 10px rgba(0,0,0,0.07)',display:'flex',gap:14,alignItems:'flex-start',cursor:'pointer',borderLeft:'4px solid #1AABF0' }}>
                      {/* Icon */}
                      <div style={{ width:52,height:52,background:'white',borderRadius:13,display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0,overflow:'hidden',border:'1px solid #E5E7EB',padding:4,boxSizing:'border-box' }}>
                        {(getMedImageByCode(s.medCode) || medicineImages[s.medCode])
                          ? <img src={getMedImageByCode(s.medCode) || medicineImages[s.medCode]} alt={s.medFull} style={{ width:'100%',height:'100%',objectFit:'contain' }}/>
                          : <Pill color="#1AABF0" size={20}/>}
                      </div>
                      {/* Info - แนวตั้ง */}
                      <div style={{ flex:1 }}>
                        <h4 style={{ fontSize:18,fontWeight:800,color:'#1F2937',margin:'0 0 6px' }}>{s.medFull ? s.medFull.replace(/\s*\d+(\.\d+)?\s*(mg|mcg|g|ml|%)?$/i,'').trim() : ''}</h4>
                        <p style={{ fontSize:16,color:'#6B7280',margin:'0 0 3px' }}><span style={{ color:'#9CA3AF',fontWeight:600 }}>เวลาที่สแกน</span>  {time} น.</p>
                        <p style={{ fontSize:16,color:'#6B7280',margin:'0 0 3px' }}><span style={{ color:'#9CA3AF',fontWeight:600 }}>จำนวน</span>  {qty} {unit}</p>
                        <p style={{ fontSize:16,color:'#6B7280',margin:0 }}>{slot}</p>
                      </div>
                      {/* Badge + สแกนล่าช้า */}
                      <div style={{ display:'flex',flexDirection:'column',alignItems:'flex-end',gap:5,flexShrink:0 }}>
                        <div style={{ background:'#E8F5E9',color:'#2E7D32',padding:'5px 10px',borderRadius:20,fontSize:14,fontWeight:700 }}>ทาน ✔</div>
                        {s.isLate && (
                          <span style={{ fontSize:14,fontWeight:700,color:'#E65100',background:'#FFF3E0',padding:'2px 8px',borderRadius:10 }}>สแกนล่าช้า</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        );
      }

      case 'scanDetail': {
        const sd = selectedScan;
        const getMedDesc = (name) => {
          if (!name) return 'ยาตามใบสั่งแพทย์ กรุณาปฏิบัติตามคำแนะนำของแพทย์หรือเภสัชกรอย่างเคร่งครัด';
          const n = name.toLowerCase();
          if (n.includes('paracetamol') || n.includes('พาราเซตามอล')) return 'ยาบรรเทาอาการปวดและลดไข้ ใช้สำหรับอาการปวดศีรษะ ปวดกล้ามเนื้อ ปวดฟัน และไข้ทั่วไป';
          if (n.includes('amlodipine') || n.includes('แอมโลดิพีน')) return 'ยาลดความดันโลหิตและบรรเทาอาการเจ็บหน้าอก ช่วยให้หลอดเลือดคลายตัวและการไหลเวียนเลือดดีขึ้น';
          if (n.includes('ibuprofen') || n.includes('ไอบูโพรเฟน')) return 'ยาต้านการอักเสบที่ไม่ใช่สเตียรอยด์ ลดอาการปวด บวม อักเสบ และไข้ ควรรับประทานพร้อมอาหาร';
          if (n.includes('aspirin') || n.includes('แอสไพริน')) return 'ยาบรรเทาอาการปวด ลดไข้ และต้านการอักเสบ นอกจากนี้ยังใช้ป้องกันการเกิดลิ่มเลือด';
          if (n.includes('loratadine') || n.includes('ลอราทาดีน')) return 'ยาแก้แพ้ชนิดไม่ง่วง บรรเทาอาการน้ำมูกไหล คันตา จาม และอาการแพ้ต่าง ๆ';
          if (n.includes('metformin') || n.includes('เมทฟอร์มิน')) return 'ยาควบคุมระดับน้ำตาลในเลือดสำหรับผู้ป่วยเบาหวานชนิดที่ 2 ควรรับประทานพร้อมอาหาร';
          if (n.includes('omeprazole') || n.includes('โอมีพราโซล')) return 'ยาลดกรดในกระเพาะอาหาร ใช้รักษาแผลในกระเพาะ กรดไหลย้อน และอาการแสบร้อนกลางอก';
          if (n.includes('simvastatin') || n.includes('ซิมวาสแตติน')) return 'ยาลดระดับไขมันในเลือด ช่วยลดความเสี่ยงของโรคหัวใจและหลอดเลือด ควรรับประทานตอนเย็น';
          return 'ยาตามใบสั่งแพทย์ กรุณาปฏิบัติตามคำแนะนำของแพทย์หรือเภสัชกรอย่างเคร่งครัด';
        };
        const getSlotLabel = (scannedAtStr) => {
          const mins = new Date(scannedAtStr).getHours() * 60 + new Date(scannedAtStr).getMinutes();
          let slotKey = '';
          if (mins >= 360 && mins < 720)  slotKey = 'เช้า';
          else if (mins >= 720 && mins < 960)  slotKey = 'เที่ยง';
          else if (mins >= 960 && mins < 1200) slotKey = 'เย็น';
          else slotKey = 'ก่อนนอน';

          const matchedMed = meds.find(m => {
            const mName = (m.medicineName || '').toLowerCase();
            const sName = (sd?.medFull || '').toLowerCase();
            const mCode = (m.medicineCode || m.medCode || m.code || '').toLowerCase();
            const sCode = (sd?.medCode || '').toLowerCase();
            return mName === sName || sName.includes(mName) || mName.includes(sName) || (mCode && mCode === sCode);
          });
          if (matchedMed?.route && matchedMed.route !== '-' && slotKey) {
            const segments = matchedMed.route.split(',').map(s => s.trim()).filter(Boolean);
            const matched = segments.find(s => s.includes(slotKey));
            if (matched) return matched;
          }
          if (slotKey === 'เช้า')      return 'ช่วงเช้า';
          if (slotKey === 'เที่ยง')    return 'ช่วงเที่ยง';
          if (slotKey === 'เย็น')      return 'ช่วงเย็น';
          if (slotKey === 'ก่อนนอน')  return 'ก่อนนอน';
          return 'ช่วงกลางคืน';
        };
        const sdTime = sd ? new Date(sd.scannedAt).toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit'}) : '';
        const sdDate = sd ? new Date(sd.scannedAt).toLocaleDateString('th-TH',{year:'numeric',month:'long',day:'numeric'}) : '';
        const sdSlot = sd?._slotLabel || (sd ? getSlotLabel(sd.scannedAt, sd) : '');
        const sdQty = sd?.qty || 1;
        const sdUnit = 'เม็ด';
        // หายาที่ match เพื่อดึง totalQuantity คงเหลือ
        const sdMedDetail = meds.find(m => {
          const mName = (m.medicineName || '').toLowerCase();
          const sName = (sd?.medFull || '').toLowerCase();
          const mCode = (m.medicineCode || m.medCode || m.code || '').toLowerCase();
          const sCode = (sd?.medCode || '').toLowerCase();
          return mName === sName || sName.includes(mName) || mName.includes(sName) || (mCode && mCode === sCode);
        });
        // ✅ ใช้ remainingAfterScan จาก scan record ก่อน (แม่นยำที่สุด)
        // ถ้าไม่มีค่อย fallback ไปใช้ totalQuantity ปัจจุบัน
        const sdRemaining = sd?.remainingAfterScan ?? (sdMedDetail ? sdMedDetail.totalQuantity : null);

        const handleSaveSymptom = async () => {
          if (!sdSymptom.trim()) return;
          setSdSaving(true);
          try {
            const now = new Date();
            const savedTimeStr = now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
            await axios.post('https://coauthor-grudging-console.ngrok-free.dev/api/symptoms', {
              patientId: sd.patientId,
              medCode:   sd.medCode,
              medFull:   sd.medFull,       // ✅ ชื่อยา
              desc:      sdSymptom.trim(),
              date:      sdDate,
              dateKey:   sd.dateKey,
              time:      sdTime,           // เวลาที่สแกนยา
              savedAt:   now.toISOString(), // ✅ เวลาที่กรอกผลข้างเคียง
              scannedAt: sd.scannedAt,
            }, { headers: { 'ngrok-skip-browser-warning': 'true' } });
            setSdSaved(true);
            setSdSavedTime(savedTimeStr);  // ✅ แสดงในหน้าจอ
            setSdSymptom('');
          } catch(e) {
            alert('บันทึกไม่สำเร็จ กรุณาลองใหม่');
          } finally {
            setSdSaving(false);
          }
        };

        return (
          <div className="with-bg-watermark" style={{ margin:'-20px', padding:'0 20px 40px', background:'transparent', minHeight:'100vh', position:'relative' }}>
            <div className="blue-bg-fixed"/>
            <div style={{ position:'fixed', top:'58%', left:'50%', transform:'translate(-50%,-50%)', width:400, height:400, backgroundImage:"url('/medicines/BG.jpg')", backgroundSize:'contain', backgroundRepeat:'no-repeat', backgroundPosition:'center', opacity:0.35, pointerEvents:'none', zIndex:0 }}/>
            {/* Header — เหมือน medDetail เป๊ะ */}
            <div style={{ background:'white', padding:'20px', margin:'0 -20px 20px', position:'relative', borderRadius:'0 0 0 28px', overflow:'hidden', display:'flex', alignItems:'center', boxShadow:'0 4px 16px rgba(0,0,0,0.08)' }}>
              <div style={{ display:'flex', alignItems:'center', gap:10, position:'relative', zIndex:1, width:'100%' }}>
                <ChevronLeft size={28} color="#1F2937" onClick={() => setActiveTab('history')} style={{ cursor:'pointer' }}/>
                <h2 style={{ fontSize:21, fontWeight:800, color:'#1F2937', letterSpacing:'-0.3px' }}>รายละเอียดการทานยา</h2>
              </div>
            </div>

            {/* Hero card — icon + ชื่อยา + badge สแกนล่าช้า */}
            <div style={{ background:'white', borderRadius:22, padding:'24px 20px', marginBottom:16, boxShadow:'0 4px 16px rgba(0,0,0,0.06)', border:'1px solid #EEF2F7', textAlign:'center' }}>
              <div style={{ width:120, height:120, background:'white', borderRadius:24, display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 14px', boxShadow:'0 4px 16px rgba(26,171,240,0.18)', overflow:'hidden', border:'1px solid #E5E7EB', padding:8, boxSizing:'border-box' }}>
                {(getMedImageByCode(sd?.medCode) || medicineImages[sd?.medCode])
                  ? <img src={getMedImageByCode(sd?.medCode) || medicineImages[sd?.medCode]} alt={sd?.medFull} style={{ width:'100%',height:'100%',objectFit:'contain' }}/>
                  : <Pill color="#1AABF0" size={56}/>}
              </div>
              <h3 style={{ fontSize:19, color:'#0A78B0', fontWeight:800, marginBottom:8, lineHeight:1.3 }}>{sd?.medFull ? sd.medFull.replace(/\s*\d+(\.\d+)?\s*(mg|mcg|g|ml|%)?$/i,'').trim() : ''}</h3>
              <p style={{ fontSize:14, color:'#6B7280', lineHeight:1.8, margin:0, paddingTop:8, borderTop:'1px solid #F3F4F6', textAlign:'center' }}>{getMedDesc(sd?.medFull)}</p>
              {sd?.isLate && (
                <div style={{ display:'inline-flex', alignItems:'center', background:'#FFF3E0', border:'1px solid #FFCC80', borderRadius:20, padding:'4px 14px', marginTop:4 }}>
                  <span style={{ fontSize:18, color:'#E65100', fontWeight:700 }}>สแกนล่าช้า</span>
                </div>
              )}
            </div>

            {/* ข้อมูลการทาน — layout เหมือน "วิธีการรับประทาน" ใน medDetail */}
            <div style={{ background:'white', borderRadius:20, padding:'18px 20px', marginBottom:16, boxShadow:'0 4px 16px rgba(0,0,0,0.06)', border:'1px solid #EEF2F7' }}>
              <h4 style={{ fontSize:16, color:'#1F2937', fontWeight:800, marginBottom:20 }}>ข้อมูลการทาน</h4>
              <div style={{ display:'flex', flexDirection:'column', gap:0 }}>
                {[
                  { label:'วันที่', value: sdDate },
                  { label:'เวลาที่สแกน', value: `${sdTime} น.` },
                  { label:'จำนวน/ครั้ง', value: `${sdQty} ${sdUnit}` },
                  { label:'ช่วงเวลา', value: sdSlot },
                  { label:'ขนาดโดส', value: (() => {
                    if (!sd?.medFull) return '-';
                    const m = sd.medFull.match(/(\d+(\.\d+)?)\s*(mg|mcg|g|ml|%)?\s*$/i);
                    if (!m) return '-';
                    return m[3] ? `${m[1]} ${m[3]}` : `${m[1]} mg`;
                  })() },
                  { label:'ยาคงเหลือ', value: sdRemaining !== null ? `${sdRemaining} เม็ด` : '-', last: true },
                ].map(({ label, value, last }) => (
                  <div key={label} style={{ paddingTop: label==='วันที่' ? 0 : 14, paddingBottom: last ? 0 : 14, borderBottom: last ? 'none' : '1px solid #F3F4F6', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                    <p style={{ fontSize:18, color:'#9CA3AF', fontWeight:600, margin:0 }}>{label}</p>
                    <p style={{ fontSize:16, fontWeight:700, color:'#1F2937', margin:0, textAlign:'right' }}>{value}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* ผลข้างเคียง */}
            <div style={{ background:'white', borderRadius:20, padding:'18px 20px', boxShadow:'0 4px 16px rgba(0,0,0,0.06)', border:'1px solid #EEF2F7' }}>
              <h4 style={{ fontSize:16, color:'#1F2937', fontWeight:800, marginBottom:8 }}>ผลข้างเคียง</h4>
              <p style={{ fontSize:18, color:'#9CA3AF', marginBottom:16 }}>บันทึกอาการผิดปกติหลังทานยา (ถ้ามี)</p>
              {sdSaved && (
                <div style={{ background:'#E8F5E9', borderRadius:12, padding:'12px 14px', marginBottom:12 }}>
                  <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:4 }}>
                    <CheckCircle2 size={16} color="#2E7D32"/>
                    <span style={{ fontSize:14, color:'#2E7D32', fontWeight:700 }}>บันทึกผลข้างเคียงแล้ว</span>
                  </div>
                  <p style={{ fontSize:18, color:'#388E3C', margin:'0 0 0 24px' }}>เวลาที่บันทึก: <strong>{sdSavedTime} น.</strong></p>
                </div>
              )}
              <textarea
                value={sdSymptom}
                onChange={e => { setSdSymptom(e.target.value); }}
                placeholder="เช่น คลื่นไส้ วิงเวียน ผื่นคัน..."
                rows={3}
                style={{ width:'100%', padding:'12px 14px', border:'1.5px solid #E5E7EB', borderRadius:12, fontSize:14, fontFamily:'Sarabun, sans-serif', color:'#1F2937', background:'#F9FAFB', outline:'none', resize:'none', marginBottom:12, boxSizing:'border-box' }}
              />
              <button
                onClick={handleSaveSymptom}
                disabled={sdSaving || !sdSymptom.trim()}
                style={{ width:'100%', padding:'14px', background: sdSymptom.trim() ? 'linear-gradient(135deg,#1AABF0,#0A78B0)' : '#E5E7EB', color: sdSymptom.trim() ? 'white' : '#9CA3AF', border:'none', borderRadius:14, fontSize:16, fontWeight:700, cursor: sdSymptom.trim() ? 'pointer' : 'default', transition:'all .2s', boxShadow: sdSymptom.trim() ? '0 4px 14px rgba(10,120,176,0.35)' : 'none', fontFamily:'Sarabun, sans-serif' }}>
                {sdSaving ? 'กำลังบันทึก...' : 'บันทึกผลข้างเคียง'}
              </button>
            </div>
          </div>
        );
      }

      case 'scan': return (
        <ScanScreen
          scanIsLate={scanIsLate}
          selectedMed={selectedMed}
          meds={meds}
          scans={scans}
          recordScan={recordScan}
          stripDose={stripDose}
          routeLabel={selectedRouteLabel}
          onBack={() => setActiveTab('track')}
          onDone={() => { setScanIsLate(false); setSelectedRouteLabel(''); setActiveTab('track'); }}
        />
      );

      case 'success': return (
        <div style={{ display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',height:'70vh' }}>
          <CheckCircle2 color="#34C759" size={80} style={{ marginBottom:20 }}/>
          <h2 style={{ fontSize:20,color:'#333',marginBottom:10, fontWeight:800 }}>บันทึกสำเร็จ!</h2>
          <div style={{ background:'white',padding:20,borderRadius:16,width:'100%',border:'1px solid #ddd',textAlign:'center',marginBottom:12 }}>
            <p style={{ fontSize:14 }}>ยา: <strong>{stripDose(selectedMed?.medicineName)}</strong></p>
            <p style={{ fontSize:14,marginTop:6 }}>เวลา: <strong>{new Date().toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit'})} น.</strong></p>
          </div>
          {scanIsLate && (
            <div style={{ background:'#FFF3E0',border:'1px solid #FF9500',borderRadius:12,padding:'10px 16px',marginBottom:12,width:'100%',display:'flex',alignItems:'center',gap:8 }}>
              <AlertCircle size={16} color="#FF9500"/>
              <p style={{ color:'#E65100',fontSize:14,fontWeight:700,margin:0 }}>สแกนล่าช้า — บันทึกเรียบร้อยแล้ว</p>
            </div>
          )}
          <button onClick={() => { setScanIsLate(false); setActiveTab('track'); }} style={{ width:'100%',padding:15,background:'#1AABF0',color:'white',borderRadius:14,border:'none',fontSize:18,fontWeight:'bold',cursor:'pointer' }}> กลับสู่หน้าติดตามยา </button>
        </div>
      );

      case 'profile': {
        const handleToggleNotif = async (val) => {
          setNotifEnabled(val);
          localStorage.setItem('mh_notif_enabled', String(val));
          if (val) {
            // เปิด → ขอ permission แล้ว schedule ใหม่
            const granted = await requestPermission();
            if (granted && meds && meds.length > 0) {
              scheduleMedNotifications(meds);
            }
          } else {
            // ปิด → cancel ทั้งหมด
            cancelAllNotifications();
          }
        };
        return <ProfileScreen patient={patient} meds={displayMeds} scans={scans} setActiveTab={setActiveTab} setShowLogoutConfirm={setShowLogoutConfirm} onEditModalChange={setProfileEditOpen} notifEnabled={notifEnabled} onToggleNotif={handleToggleNotif} onCallSheetChange={setCallSheetOpen} appProfilePhoto={appProfilePhoto} setAppProfilePhoto={setAppProfilePhoto}/>;
      }

      default: return null;
    }
  };

  return (
    <>
      {/* เพิ่ม CSS Animation ในตัว */}
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(-5px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @keyframes slideInRight {
          from { opacity: 0; transform: translateX(20px); }
          to { opacity: 1; transform: translateX(0); }
        }
        @keyframes slideInUp {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes progress {
          from { width: 0%; }
          to { width: 100%; }
        }
        @keyframes calDropIn {
          from { opacity: 0; transform: translateY(-10px) scale(0.97); }
          to   { opacity: 1; transform: translateY(0)     scale(1); }
        }
        .page-transition {
          animation: slideInUp 0.28s cubic-bezier(0.22,1,0.36,1) both;
        }
        .with-bg-watermark > div[style*="BG.jpg"] { position: fixed !important; z-index: 0 !important; }
        .with-bg-watermark > *:not([style*="BG.jpg"]) { position: relative; z-index: 1; }
        .cal-dropdown {
          position: absolute; top: calc(100% + 8px); left: 0; right: 0;
          background: white; border-radius: 20px;
          box-shadow: 0 8px 30px rgba(0,0,0,0.15);
          z-index: 9999; overflow: hidden;
          animation: calDropIn 0.22s cubic-bezier(0.34,1.56,0.64,1) both;
          transform-origin: top left;
        }
        .cal-trigger-wrap { position: relative; z-index: 9999 !important; }
        .cal-day {
          text-align: center; padding: 7px 2px; border-radius: 10px;
          font-size: 13px; cursor: pointer;
          transition: background 0.12s, transform 0.1s;
        }
        .cal-day:active { transform: scale(0.88); }
        .cal-day.selected { background: #1AABF0 !important; color: white !important; font-weight: 800; }
        .cal-day.today { color: #1AABF0; font-weight: 800; }
        .cal-day.other-month { color: #D1D5DB; cursor: default; }
        .cal-day.other-month:active { transform: none; }
        .cal-clear-btn {
          width: 100%; padding: 10px; background: #F5F7FA; border: none;
          border-radius: 12px; color: #555; font-size: 14px; font-weight: 700;
          cursor: pointer; font-family: Sarabun, sans-serif;
          transition: background 0.15s, transform 0.1s;
        }
        .cal-clear-btn:hover { background: #EAECF0; }
        .cal-clear-btn:active { transform: scale(0.97); }
      `}</style>
      <div ref={appScrollRef} key={activeTab} className={`app-container${activeTab==='home' ? ' home-bg' : ''}${activeTab==='scan' ? ' scan-bg' : ''}${activeTab==='profile' ? ' profile-bg' : ''}${activeTab==='track'||activeTab==='medList'||activeTab==='history' ? ' blue-bg' : ''} page-transition`} style={activeTab==='scan' ? {background:'black'} : activeTab==='profile' ? {} : { paddingBottom: 100 }}>{renderContent()}</div>
      {activeTab!=='scan'&&activeTab!=='success'&&activeTab!=='scanDetail'&&activeTab!=='profile'&&(
        <div style={{ position:'absolute',bottom:95,right:20,width:60,height:60,background:'linear-gradient(135deg,#1AABF0,#0A78B0)',color:'white',borderRadius:'50%',display:'flex',alignItems:'center',justifyContent:'center',boxShadow:'0 8px 20px rgba(10,120,176,0.4)',cursor:'pointer',zIndex:90 }} onClick={() => {
          // ── detect scanIsLate จาก slot ปัจจุบัน (เหมือน logic หน้า track) ──
          const _slots = [
            { keywords: ['เช้า'],     start: 480,  end: 600  },
            { keywords: ['เที่ยง'],   start: 720,  end: 840  },
            { keywords: ['เย็น'],     start: 960,  end: 1080 },
            { keywords: ['ก่อนนอน'], start: 1200, end: 1320 },
          ];
          const _now = new Date();
          const _cur = _now.getHours() * 60 + _now.getMinutes();
          // ถ้า currentMinutes > slot.end แต่ยังไม่เกิน 60 นาที → missed (สแกนล่าช้า)
          // ถ้าอยู่ใน start-end → active (ปกติ)
          const _isLate = _slots.some(sl => _cur > sl.end && (_cur - sl.end) <= 60);
          setScanIsLate(_isLate);
          setSelectedMed(null);
          setSelectedRouteLabel('');
          setActiveTab('scan');
        }}>
          <QrCode size={28}/>
        </div>
      )}

      {activeTab!=='scan'&&activeTab!=='success'&&!profileEditOpen&&(
        (() => {
          const navTabs = [
            { icon: <Home size={22}/>, label:'หน้าหลัก', tab:'home' },
            { icon: <Bell size={22}/>, label:'ติดตามยา', tab:'track' },
            { icon: <CalendarClock size={22}/>, label:'ประวัติ', tab:'history' },
            { icon: <User size={22}/>, label:'โปรไฟล์', tab:'profile' },
          ];
          const isBlue = activeTab === 'home' || activeTab === 'profile';
          const activeIdx = navTabs.findIndex(n => n.tab === activeTab);
          const activeColor = isBlue ? 'white' : '#1AABF0';
          const inactiveColor = isBlue ? 'rgba(255,255,255,0.6)' : '#B0BEC5';
          return (
            <div
              style={{
                position: 'absolute', bottom: 14, left: 14, right: 14,
                height: 64,
                background: isBlue ? '#1AABF0' : 'white',
                borderRadius: 20,
                boxShadow: '0 6px 24px rgba(26,171,240,0.45)',
                display: 'flex', alignItems: 'center',
                transform: (callSheetOpen || !navVisible) ? 'translateY(120px)' : 'translateY(0)',
                transition: 'transform 0.35s cubic-bezier(0.4,0,0.2,1)',
                zIndex: 100,
                overflow: 'hidden',
              }}
            >
              {/* sliding pill */}
              <div style={{
                position: 'absolute',
                top: '50%',
                left: `calc(${activeIdx} * 25% + 4%)`,
                transform: 'translateY(-50%)',
                width: '17%',
                height: 46,
                background: isBlue ? 'rgba(255,255,255,0.22)' : 'rgba(26,171,240,0.13)',
                borderRadius: 14,
                transition: 'left 0.38s cubic-bezier(0.34,1.25,0.64,1)',
                pointerEvents: 'none',
                zIndex: 0,
              }}/>
              {navTabs.map(({ icon, label, tab }) => {
                const isActive = activeTab === tab;
                return (
                  <div
                    key={tab}
                    onClick={() => setActiveTab(tab)}
                    style={{
                      flex: 1,
                      display: 'flex', flexDirection: 'column',
                      alignItems: 'center', justifyContent: 'center',
                      gap: 3, cursor: 'pointer',
                      color: isActive ? activeColor : inactiveColor,
                      position: 'relative', zIndex: 1,
                      transition: 'color 0.25s ease, transform 0.25s cubic-bezier(0.34,1.56,0.64,1)',
                      transform: isActive ? 'scale(1.1) translateY(-1px)' : 'scale(1) translateY(0)',
                    }}
                  >
                    {icon}
                    <span style={{ fontSize:14, fontWeight: isActive ? 700 : 400, fontFamily:'Sarabun,sans-serif' }}>{label}</span>
                  </div>
                );
              })}
            </div>
          );
        })()
      )}
      {/* Logout Confirm Modal */}
      {showLogoutConfirm && (
        <div style={{ position:'fixed', top:0, left:'50%', transform:'translateX(-50%)', width:'100%', maxWidth:414, height:'100vh', background:'rgba(0,0,0,0.45)', zIndex:9999, display:'flex', alignItems:'center', justifyContent:'center', padding:'0 32px', boxSizing:'border-box' }}>
          <div style={{ background:'white',borderRadius:24,padding:'28px 24px',width:'100%',textAlign:'center',boxShadow:'0 20px 60px rgba(0,0,0,0.25)',animation:'fadeIn .2s ease-out' }}>
            <div style={{ width:56,height:56,background:'#FEE2E2',borderRadius:'50%',display:'flex',alignItems:'center',justifyContent:'center',margin:'0 auto 16px' }}>
              <LogOut size={26} color="#DC2626"/>
            </div>
            <h3 style={{ fontSize:20,fontWeight:800,color:'#1F2937',marginBottom:8 }}>ออกจากระบบ</h3>
            <p style={{ fontSize:14,color:'#6B7280',marginBottom:24,lineHeight:1.6 }}>ยืนยันที่จะออกจากระบบหรือไม่?</p>
            <div style={{ display:'flex',gap:12 }}>
              <button
                onClick={() => setShowLogoutConfirm(false)}
                style={{ flex:1,padding:'13px',background:'#F3F4F6',color:'#374151',border:'none',borderRadius:14,fontSize:16,fontWeight:700,cursor:'pointer',fontFamily:'Sarabun,sans-serif' }}>
                ยกเลิก
              </button>
              <button
                onClick={() => { setShowLogoutConfirm(false); handleLogout(); }}
                style={{ flex:1,padding:'13px',background:'linear-gradient(135deg,#EF4444,#DC2626)',color:'white',border:'none',borderRadius:14,fontSize:16,fontWeight:700,cursor:'pointer',fontFamily:'Sarabun,sans-serif',boxShadow:'0 4px 14px rgba(220,38,38,0.35)' }}>
                ออกจากระบบ
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}