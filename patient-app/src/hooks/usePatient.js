import { useState, useEffect, useCallback } from 'react';
import axios from 'axios';

const API_URL = 'https://coauthor-grudging-console.ngrok-free.dev/api';
const getToken = () => localStorage.getItem('mh_token');

export function usePatient(hn) {
  const [patient, setPatient] = useState(null);
  const [meds, setMeds]       = useState([]);
  const [scans, setScans]     = useState([]);
  const [loading, setLoading] = useState(false);

  const authHeaders = () => {
    const token = getToken();
    const base = { 'ngrok-skip-browser-warning': 'true' };
    return token ? { ...base, Authorization: `Bearer ${token}` } : base;
  };

  const refreshScans = useCallback(async () => {
    if (!hn) return;
    try {
      const sRes = await axios.get(
        `${API_URL}/scans?patientId=${encodeURIComponent(hn)}`,
        { headers: authHeaders() }
      );
      setScans(Array.isArray(sRes.data) ? sRes.data : sRes.data?.data || []);
    } catch (err) {
      console.error('refreshScans error:', err.message);
    }
  }, [hn]);

  useEffect(() => {
    if (!hn) {
      setPatient(null); setMeds([]); setScans([]); setLoading(false);
      return;
    }

    const controller = new AbortController();

    const fetchAll = async () => {
      setPatient(null); setMeds([]); setScans([]);
      setLoading(true);
      try {
        const headers = authHeaders();
        const sig = controller.signal;

        const pRes = await axios.get(
          `${API_URL}/patients/${encodeURIComponent(hn)}`,
          { headers, signal: sig }
        );
        setPatient(pRes.data);

        const mRes = await axios.get(
          `${API_URL}/medicines/${encodeURIComponent(hn)}`,
          { headers, signal: sig }
        );
        const activeMeds = (mRes.data || []).filter(m => (m.totalQuantity ?? 1) > 0);
        setMeds(activeMeds);

        const sRes = await axios.get(
          `${API_URL}/scans?patientId=${encodeURIComponent(hn)}`,
          { headers, signal: sig }
        );
        setScans(Array.isArray(sRes.data) ? sRes.data : sRes.data?.data || []);
      } catch (error) {
        if (axios.isCancel(error) || error.name === 'CanceledError') return;
        console.error('Error fetching data:', error.response?.status, error.response?.data || error.message);
        setPatient(null);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    fetchAll();
    return () => controller.abort();
  }, [hn]);

  const recordScan = async (med, isLate = false, slotKey = '') => {
    try {
      const medCode = med.medCode || med.medicineCode || med.code || 'UNKNOWN';
      const medFull = med.medicineName || med.medFull || medCode;
      const now = new Date();

      const payload = {
        patientId: hn,
        medCode,
        medFull,
        qty:       med.doseAmount || 1,
        dateKey:   now.toISOString().split('T')[0],
        isLate,
        scannedAt: now.toISOString(),
        slotKey,
      };

      console.log('📤 recordScan payload:', payload);
      const res = await axios.post(`${API_URL}/scans`, payload, { headers: authHeaders() });
      console.log('✅ recordScan response:', res.status, res.data);

      await refreshScans();
      return true;
    } catch (err) {
      console.error('❌ recordScan error:', err.response?.status, err.response?.data || err.message);
      return false;
    }
  };

  return { patient, meds, scans, loading, recordScan };
}